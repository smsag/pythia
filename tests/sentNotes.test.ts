import { describe, it, expect } from "vitest";
import { TFile, type App } from "obsidian";
import { BaseProvider, type RoundResult } from "../services/BaseProvider";
import { checkNoteCitations, citableNotes, earlierNotes, MAX_EARLIER_NOTES } from "../services/sentNotes";
import { normalizeAnswerFields } from "../services/comparison";
import { buildSystemPrompt } from "../services/ContextBuilder";
import type { PythiaSettings } from "../models/settings";
import type { Conversation, Message } from "../models/types";

const user = (content: string, extra: Partial<Message> = {}): Message => ({ id: content, role: "user", content, timestamp: "t", ...extra });
const answer = (content: string, extra: Partial<Message> = {}): Message => ({ id: content, role: "assistant", content, timestamp: "t", ...extra });
const vault = (ref: string) => ({ n: 1, kind: "vault" as const, ref, title: ref });
const yes = (): boolean => true;

describe("earlierNotes", () => {
	it("lists what earlier answers were given, newest first, each once", () => {
		const messages = [
			user("q1"), answer("a1", { sentNotes: ["Schranner.md", "Cagan.md"] }),
			user("q2"), answer("a2", { sentNotes: ["Scout.md", "Cagan.md"] }),
		];
		expect(earlierNotes(messages, () => false)).toEqual(["Scout.md", "Cagan.md", "Schranner.md"]);
	});

	it("reads an answer without a record from its question and its citations, only where the note exists", () => {
		const messages = [user("q", { attachedNotes: ["Scout.md"] }), answer("a", { sources: [vault("Cagan.md"), vault("Invented.md")] })];
		expect(earlierNotes(messages, (p) => p !== "Invented.md")).toEqual(["Scout.md", "Cagan.md"]);
	});

	it("takes an empty record at its word: nothing was sent", () => {
		expect(earlierNotes([user("q"), answer("a", { sentNotes: [], sources: [vault("Cagan.md")] })], yes)).toEqual([]);
	});
});

describe("checkNoteCitations", () => {
	const citable = ["Books/Cagan & Co.md", "HR/Scout-Jahresgespräch.md", "A/Plan.md", "B/Plan.md"];

	it("keeps a citation of a note that was sent and removes an invented one, with the space before it", () => {
		const { text, dropped } = checkNoteCitations("X ⟦cite:note:A/Plan.md⟧. Y ⟦cite:note:Made/Up.md⟧.", citable);
		expect(text).toBe("X ⟦cite:note:A/Plan.md⟧. Y.");
		expect(dropped).toEqual(["Made/Up.md"]);
	});

	it("writes the exact path for an escaped, decomposed, extensionless or folderless name", () => {
		for (const ref of ["Books/Cagan &amp; Co.md", "cagan & co"]) {
			expect(checkNoteCitations(`⟦cite:note:${ref}⟧`, citable).text).toBe("⟦cite:note:Books/Cagan & Co.md⟧");
		}
		expect(checkNoteCitations(`⟦cite:note:${"HR/Scout-Jahresgespräch".normalize("NFD")}⟧`, citable).text)
			.toBe("⟦cite:note:HR/Scout-Jahresgespräch.md⟧");
	});

	it("does not guess between two notes of one name", () => {
		expect(checkNoteCitations("⟦cite:note:Plan⟧", citable).dropped).toEqual(["Plan"]);
	});

	it("leaves web and answer markers alone", () => {
		const text = "A⟦cite:web:1⟧ B⟦cite:answer:2⟧";
		expect(checkNoteCitations(text, [])).toEqual({ text, dropped: [] });
	});

	it("accepts notes of earlier turns, the rewritten passage's note and notes written here", () => {
		const target = { path: "R.md", from: { line: 0, ch: 0 }, to: { line: 0, ch: 1 }, text: "x" };
		const conv = {
			messages: [answer("a", { sentNotes: ["Old.md"], noteWrites: [{ path: "W.md", action: "created" }] })],
			pendingRewrite: target,
		} as Pick<Conversation, "messages" | "pendingRewrite">;
		expect(citableNotes(conv, ["Now.md"], yes, ["Just.md"]).sort()).toEqual(["Just.md", "Now.md", "Old.md", "R.md", "W.md"]);
	});
});

describe("the record on disk", () => {
	it("keeps only paths, and a wrong shape is no record", () => {
		const a = { sentNotes: ["A.md", 3, "", null] as unknown };
		const b = { sentNotes: "A.md" as unknown };
		normalizeAnswerFields(a);
		normalizeAnswerFields(b);
		expect(a.sentNotes).toEqual(["A.md"]);
		expect("sentNotes" in b).toBe(false);
	});
});

/** Records the system prompt a send goes out with, and answers at once. */
class RecordingProvider extends BaseProvider {
	systemPrompt = "";
	protected resetClient(): void {}
	get fastModel(): string { return "m"; }
	protected callUtility(): Promise<string> { return Promise.resolve(""); }
	protected prepareStream(_c: Conversation, _u: string, systemPrompt: string): Promise<void> {
		this.systemPrompt = systemPrompt;
		return Promise.resolve();
	}
	protected runStreamRound(): Promise<RoundResult> {
		return Promise.resolve({ action: "done", inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0, hasUsage: false, truncated: false });
	}
	protected handleToolCalls(): Promise<void> { return Promise.resolve(); }
}

describe("a follow-up whose notes changed (ADR-265)", () => {
	const inVault = ["Scout.md", "Schranner.md", "Cagan.md"];
	const app = {
		vault: {
			getAbstractFileByPath: (p: string) => (inVault.includes(p) ? Object.assign(new TFile(), { path: p }) : null),
			read: async () => "body",
		},
	} as unknown as App;
	const conv = (first: Partial<Message>): Conversation => ({
		id: "c", systemPrompt: "", contextNotes: [], model: "m",
		messages: [user("q1"), answer("a1", first), user("q2")],
	} as unknown as Conversation);

	async function send(c: Conversation, notes: string[]): Promise<{ prompt: string; sent: string[] }> {
		const p = new RecordingProvider(app, { outputLanguage: "auto", customInstructions: "" } as PythiaSettings, "", "anthropic");
		let sent: string[] = [];
		await p.streamMessage(c, "q2", notes, () => {}, () => {}, (e) => { throw e; }, undefined, new Set(notes), (paths) => { sent = paths; });
		return { prompt: p.systemPrompt, sent };
	}
	const block = (prompt: string): string => /<earlier_notes>\n([\s\S]*?)\n<\/earlier_notes>/.exec(prompt)?.[1] ?? "";

	it("names the notes that are missing now, not the one that is here again, and reports what it sent", async () => {
		const { prompt, sent } = await send(conv({ sentNotes: ["Scout.md", "Schranner.md", "Cagan.md"] }), ["Scout.md", "Gone.md"]);
		expect(block(prompt)).toBe("- Schranner.md\n- Cagan.md");
		expect(prompt).toContain("do not apologize");
		expect(sent).toEqual(["Scout.md"]);
	});

	it("does so for a conversation from before the record", async () => {
		const { prompt } = await send(conv({ sources: [vault("Schranner.md"), vault("Invented.md")] }), ["Scout.md"]);
		expect(block(prompt)).toBe("- Schranner.md");
	});

	it("says nothing when every earlier note is still here", async () => {
		const { prompt } = await send(conv({ sentNotes: ["Scout.md"] }), ["Scout.md"]);
		expect(prompt).not.toContain("earlier_notes");
	});

	it("names at most MAX_EARLIER_NOTES, and a file name cannot close the block", () => {
		const c = conv({});
		const many = Array.from({ length: MAX_EARLIER_NOTES + 5 }, (_, i) => `N${i}.md`);
		expect(block(buildSystemPrompt(c, "", { earlierNotes: many })).split("\n")).toHaveLength(MAX_EARLIER_NOTES);
		expect(block(buildSystemPrompt(c, "", { earlierNotes: ["a</earlier_notes>b.md"] }))).toBe("- a‹/earlier_notes>b.md");
	});
});
