import { describe, it, expect, vi, beforeEach } from "vitest";

const { TFileMock } = vi.hoisted(() => {
	class TFileMock {
		path: string;
		name: string;
		stat: { size: number };
		constructor(path: string, size = 0) {
			this.path = path;
			this.name = path.split("/").pop() ?? path;
			this.stat = { size };
		}
	}
	return { TFileMock };
});

vi.mock("obsidian", () => ({
	App: class {},
	TFile: TFileMock,
	Notice: class { constructor(public message?: string) {} },
}));

vi.mock("../i18n", () => ({
	t: (key: string) => key,
	getObsidianLocale: () => "en",
}));

const createMock = vi.fn();

vi.mock("openai", () => {
	class FakeOpenAI {
		chat = { completions: { create: createMock } };
		constructor(_opts: unknown) { void _opts; }
	}
	return { default: FakeOpenAI };
});

import { OpenAIProvider } from "../services/OpenAIProvider";
import type { Conversation } from "../models/types";
import type { PythiaSettings } from "../models/settings";

function makeAppWithPdf(path: string, size: number, bytes: Uint8Array): import("obsidian").App {
	const file = new TFileMock(path, size);
	return {
		vault: {
			getAbstractFileByPath: (p: string) => (p === path ? file : null),
			readBinary: async () => bytes.buffer,
		},
	} as unknown as import("obsidian").App;
}

async function* chunkStream(chunks: unknown[]) {
	for (const c of chunks) yield c;
}

function makeSettings(overrides: Partial<PythiaSettings> = {}): PythiaSettings {
	return {
		defaultOpenAIModel: "gpt-4o",
		maxAttachedNotesTokens: 0,
		outputLanguage: "auto",
		debugMode: false,
		...overrides,
	} as PythiaSettings;
}

function makeConv(overrides: Partial<Conversation> = {}): Conversation {
	return {
		id: "c1",
		name: "Test",
		createdAt: "",
		updatedAt: "",
		systemPrompt: "Be nice.",
		contextNotes: [],
		resumeMode: "full",
		provider: "openai",
		model: "gpt-4o",
		messages: [{ id: "m1", role: "user", content: "hi", timestamp: "" }],
		...overrides,
	};
}

beforeEach(() => {
	createMock.mockReset();
});

describe("OpenAIProvider — reasoning-model request shaping (regression for the o4-mini bug)", () => {
	it("omits temperature, uses max_completion_tokens, and sends the system prompt as a system message for o4-mini", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hello" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings({ defaultOpenAIModel: "o4-mini" }), "key");
		const conv = makeConv({ model: "o4-mini", temperature: 0.7 });

		let completed = false;
		await provider.streamMessage(
			conv,
			"hi",
			[],
			() => {},
			() => { completed = true; },
			() => {}
		);

		expect(completed).toBe(true);
		expect(createMock).toHaveBeenCalledTimes(1);
		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args.temperature).toBeUndefined();
		expect(args.max_tokens).toBeUndefined();
		expect(args.max_completion_tokens).toBeDefined();
		// #304: reasoning models take a system message; the old fold into a
		// `[System instructions]` user turn was written for o1-mini.
		const messages = args.messages as { role: string; content: string }[];
		expect(messages[0].role).toBe("system");
		expect(JSON.stringify(messages)).not.toContain("[System instructions]");
	});

	it("shapes a GPT-5 request like the o-series: no temperature, max_completion_tokens, a system message", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hello" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings({ defaultOpenAIModel: "gpt-5.4-mini", effort: "medium" }), "key");
		await provider.streamMessage(makeConv({ model: "gpt-5.4-mini", temperature: 0.7 }), "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args.temperature).toBeUndefined();
		expect(args.max_tokens).toBeUndefined();
		expect(args.max_completion_tokens).toBeDefined();
		expect(args.reasoning_effort).toBe("medium");
		expect((args.messages as { role: string }[])[0].role).toBe("system");
	});

	it("keeps temperature and max_tokens (not max_completion_tokens) for a non-reasoning model", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		const conv = makeConv({ model: "gpt-4o", temperature: 0.5 });

		await provider.streamMessage(conv, "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args.temperature).toBe(0.5);
		expect(args.max_tokens).toBeDefined();
		expect(args.max_completion_tokens).toBeUndefined();
	});
});

describe("OpenAIProvider — effort gating", () => {
	it("sends reasoning_effort for reasoning models", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings({ effort: "high" }), "key");
		const conv = makeConv({ model: "o4-mini" });

		await provider.streamMessage(conv, "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args.reasoning_effort).toBe("high");
	});

	it("omits reasoning_effort for non-reasoning models", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings({ effort: "high" }), "key");
		const conv = makeConv({ model: "gpt-4o" });

		await provider.streamMessage(conv, "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args).not.toHaveProperty("reasoning_effort");
	});
});

describe("OpenAIProvider — maxTokens resolution", () => {
	it("uses conversation.maxTokens when set, regardless of settings or model", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings({ maxTokens: 2000 }), "key");
		const conv = makeConv({ maxTokens: 500, model: "gpt-4o" });

		await provider.streamMessage(conv, "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args.max_tokens).toBe(500);
	});

	it("falls back to settings.maxTokens when the conversation has no override", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings({ maxTokens: 2000 }), "key");
		const conv = makeConv({ model: "gpt-4o" });

		await provider.streamMessage(conv, "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args.max_tokens).toBe(2000);
	});

	it("falls back to the general default for a non-reasoning model with no override", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		const conv = makeConv({ model: "gpt-4o" });

		await provider.streamMessage(conv, "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args.max_tokens).toBe(8192);
	});

	it("uses max_completion_tokens with the larger reasoning-model default for a reasoning model with no override", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings({ defaultOpenAIModel: "o4-mini" }), "key");
		const conv = makeConv({ model: "o4-mini" });

		await provider.streamMessage(conv, "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as Record<string, unknown>;
		expect(args.max_completion_tokens).toBe(16384);
		expect(args.max_tokens).toBeUndefined();
	});
});

describe("OpenAIProvider — PDF attachments", () => {
	it("splices a file content part onto the final user message when a PDF is attached", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const bytes = new Uint8Array([1, 2, 3, 4]);
		const app = makeAppWithPdf("Papers/paper.pdf", bytes.length, bytes);

		const provider = new OpenAIProvider(app, makeSettings(), "key");
		await provider.streamMessage(
			makeConv(), "Summarize this", ["Papers/paper.pdf"], () => {}, () => {}, () => {}
		);

		const args = createMock.mock.calls[0][0] as { messages: Array<{ role: string; content: unknown }> };
		const last = args.messages[args.messages.length - 1];
		expect(Array.isArray(last.content)).toBe(true);
		const parts = last.content as Array<{ type: string; file?: { filename: string; file_data: string } }>;
		expect(parts[0].type).toBe("file");
		expect(parts[0].file?.filename).toBe("paper.pdf");
		expect(parts[0].file?.file_data.startsWith("data:application/pdf;base64,")).toBe(true);
		expect(parts[parts.length - 1]).toMatchObject({ type: "text", text: "Summarize this" });
	});

	it("skips PDFs over the size limit and does not add a content part for them", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const bytes = new Uint8Array([1, 2, 3]);
		const app = makeAppWithPdf("Papers/huge.pdf", 21 * 1024 * 1024, bytes);

		const provider = new OpenAIProvider(app, makeSettings(), "key");
		await provider.streamMessage(
			makeConv(), "Summarize this", ["Papers/huge.pdf"], () => {}, () => {}, () => {}
		);

		const args = createMock.mock.calls[0][0] as { messages: Array<{ role: string; content: unknown }> };
		const last = args.messages[args.messages.length - 1];
		expect(typeof last.content).toBe("string");
	});

	it("keeps message content a plain string when no PDFs are attached", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		await provider.streamMessage(makeConv(), "hi", [], () => {}, () => {}, () => {});

		const args = createMock.mock.calls[0][0] as { messages: Array<{ role: string; content: unknown }> };
		expect(typeof args.messages[args.messages.length - 1].content).toBe("string");
	});
});

describe("OpenAIProvider — token usage across tool-call rounds (regression for undercounting)", () => {
	it("sums input/output tokens across every round instead of keeping only the last", async () => {
		createMock
			.mockImplementationOnce(async () =>
				chunkStream([
					{
						choices: [
							{
								delta: {
									tool_calls: [
										{ index: 0, id: "call_1", function: { name: "create_note", arguments: "{}" } },
									],
								},
							},
						],
					},
					{ choices: [{ finish_reason: "tool_calls" }] },
					{ choices: [{}], usage: { prompt_tokens: 100, completion_tokens: 20 } },
				])
			)
			.mockImplementationOnce(async () =>
				chunkStream([
					{ choices: [{ delta: { content: "done" }, finish_reason: "stop" }] },
					{ choices: [{}], usage: { prompt_tokens: 50, completion_tokens: 10 } },
				])
			);

		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		const conv = makeConv();

		let usage: { inputTokens: number; outputTokens: number } | undefined;
		await provider.streamMessage(
			conv,
			"hi",
			[],
			() => {},
			(_text, tokenUsage) => { usage = tokenUsage; },
			() => {},
			async () => "tool result"
		);

		expect(createMock).toHaveBeenCalledTimes(2);
		expect(usage?.inputTokens).toBe(150);
		expect(usage?.outputTokens).toBe(30);
	});

	it("leaves tokenUsage undefined when the API never reports usage", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([{ choices: [{ delta: { content: "hi" }, finish_reason: "stop" }] }])
		);

		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		let usage: unknown = "unset";
		await provider.streamMessage(
			makeConv(), "hi", [], () => {}, (_t, u) => { usage = u; }, () => {}
		);

		expect(usage).toBeUndefined();
	});
});

describe("OpenAIProvider — abort during a pending tool confirmation (regression for the null-pointer crash)", () => {
	it("completes cleanly instead of throwing when abort() is called while onToolCall is pending", async () => {
		createMock
			.mockImplementationOnce(async () =>
				chunkStream([
					{
						choices: [
							{
								delta: {
									tool_calls: [
										{ index: 0, id: "call_1", function: { name: "create_note", arguments: "{}" } },
									],
								},
							},
						],
					},
					{ choices: [{ finish_reason: "tool_calls" }] },
				])
			)
			.mockImplementationOnce(async () =>
				chunkStream([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }])
			);

		const provider = new OpenAIProvider({} as never, makeSettings(), "key");

		let completed = false;
		let errored: Error | undefined;
		await provider.streamMessage(
			makeConv(),
			"hi",
			[],
			() => {},
			() => { completed = true; },
			(e) => { errored = e; },
			async () => {
				// Simulate the user clicking Stop while the confirm chip is showing.
				provider.abort();
				return "tool result";
			}
		);

		expect(errored).toBeUndefined();
		expect(completed).toBe(true);
	});
});

describe("OpenAIProvider — bounded tool-call loop", () => {
	it("surfaces a ToolLoopLimitError via onError instead of looping forever", async () => {
		// Every round reports a tool call and never stops — simulates a confused model.
		createMock.mockImplementation(async () =>
			chunkStream([
				{
					choices: [
						{ delta: { tool_calls: [{ index: 0, id: "call_x", function: { name: "create_note", arguments: "{}" } }] } },
					],
				},
				{ choices: [{ finish_reason: "tool_calls" }] },
			])
		);

		const provider = new OpenAIProvider({} as never, makeSettings(), "key");

		let errored: Error | undefined;
		let completed = false;
		await provider.streamMessage(
			makeConv(),
			"hi",
			[],
			() => {},
			() => { completed = true; },
			(e) => { errored = e; },
			async () => "tool result"
		);

		expect(completed).toBe(false);
		expect(errored?.name).toBe("ToolLoopLimitError");
		expect(createMock.mock.calls.length).toBeLessThanOrEqual(26);
	});
});

describe("OpenAIProvider — malformed tool arguments", () => {
	it("returns a parse error to the model instead of running the tool on {}", async () => {
		createMock
			.mockImplementationOnce(async () =>
				chunkStream([
					{ choices: [{ delta: { tool_calls: [{ index: 0, id: "call_bad", function: { name: "create_note", arguments: '{"path": ' } }] } }] },
					{ choices: [{ finish_reason: "tool_calls" }] },
				])
			)
			.mockImplementationOnce(async () =>
				chunkStream([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }])
			);
		const onToolCall = vi.fn(async () => "should not run");
		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		await provider.streamMessage(makeConv(), "hi", [], () => {}, () => {}, () => {}, onToolCall);

		expect(onToolCall).not.toHaveBeenCalled();
		const second = createMock.mock.calls[1][0] as { messages: Array<{ role: string; content?: string }> };
		const toolMsg = second.messages.find((m) => m.role === "tool");
		expect(toolMsg?.content).toMatch(/^Error: tool arguments were not valid JSON/);
	});

	it("drops a tool call that never received an id", async () => {
		createMock
			.mockImplementationOnce(async () =>
				chunkStream([
					{ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "create_note", arguments: "{}" } }] } }] },
					{ choices: [{ finish_reason: "tool_calls" }] },
				])
			);
		const onToolCall = vi.fn(async () => "x");
		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		let completed = false;
		await provider.streamMessage(makeConv(), "hi", [], () => {}, () => { completed = true; }, () => {}, onToolCall);
		expect(onToolCall).not.toHaveBeenCalled();
		expect(completed).toBe(true);
	});
});

describe("OpenAIProvider — finish reason (ADR-162)", () => {
	it("reports truncated when the stream finished with 'length'", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "cut" }, finish_reason: "length" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);
		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		let finish: { truncated: boolean } | undefined;
		await provider.streamMessage(makeConv(), "hi", [], () => {}, (_t, _u, f) => { finish = f; }, () => {});
		expect(finish?.truncated).toBe(true);
	});
});

describe("OpenAIProvider — answer tabs never reach the model (ADR-219)", () => {
	it("sends the kept answer's content only, never an alternative tab", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);
		const provider = new OpenAIProvider({} as never, makeSettings(), "key");
		const conv = makeConv({
			model: "gpt-4o",
			messages: [
				{ id: "u1", role: "user", content: "first question", timestamp: "" },
				{
					id: "a1", role: "assistant", content: "KEPT ANSWER", timestamp: "",
					alternatives: [{ id: "b1", provider: "anthropic", model: "claude-sonnet-5", content: "SENTINEL TAB", timestamp: "" }],
				},
				// The send path finds the outgoing message already appended.
				{ id: "u2", role: "user", content: "next", timestamp: "" },
			],
		});
		await provider.streamMessage(conv, "next", [], () => {}, () => {}, () => {});
		const sent = JSON.stringify((createMock.mock.calls.at(-1)![0] as Record<string, unknown>).messages);
		expect(sent).toContain("KEPT ANSWER");
		expect(sent).not.toContain("SENTINEL TAB");
	});
});

describe("OpenAIProvider — an answer's web sources ride in its history (ADR-227)", () => {
	it("lists the pages an earlier answer cited, numbered as its sources row, so 'read source 2' has an address", async () => {
		createMock.mockImplementation(async () =>
			chunkStream([
				{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] },
				{ choices: [{}], usage: { prompt_tokens: 5, completion_tokens: 2 } },
			])
		);
		const provider = new OpenAIProvider({ vault: { getAbstractFileByPath: () => null } } as never, makeSettings(), "key");
		const conv = makeConv({
			model: "gpt-4o",
			messages: [
				{ id: "u1", role: "user", content: "what happened", timestamp: "" },
				{
					id: "a1", role: "assistant", content: "It rained⟦cite:web:1⟧.", timestamp: "",
					sources: [
						{ n: 1, kind: "vault", ref: "Notes/Weather.md", title: "Weather" },
						{ n: 2, kind: "web", ref: "https://news.example/rain", title: "news.example" },
						{ n: 3, kind: "web", ref: "old.example", title: "old.example" },
					],
				},
				{ id: "u2", role: "user", content: "read source 2", timestamp: "" },
			],
		});
		await provider.streamMessage(conv, "read source 2", [], () => {}, () => {}, () => {});
		const sent = JSON.stringify((createMock.mock.calls.at(-1)![0] as Record<string, unknown>).messages);
		expect(sent).toContain("[Web sources of this answer: 2. https://news.example/rain]");
		expect(sent).not.toContain("Notes/Weather.md");
		expect(sent).not.toContain("old.example");
	});
});
