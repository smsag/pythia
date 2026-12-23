// @vitest-environment happy-dom
//
// ADR-265, through the view: what the provider reports is stored on the answer,
// and an invented note citation never reaches the stored text.
import { describe, it, expect, beforeEach } from "vitest";
import { Notice } from "obsidian";
import { makePlugin, mountView, seedConversation } from "./helpers/viewHarness";
import { ToolCallController, type ToolCallDeps } from "../ui/ToolCallController";
import { noteWriteResult } from "../services/noteWrites";
import type { Conversation, ToolCall } from "../models/types";
import type { ComposerField } from "../ui/ComposerField";
import en from "../locales/en";

const shown = (): string[] => (Notice as unknown as { shown: string[] }).shown;
const notice = en.noteCitationsDropped.replace("{{count}}", "1");

describe("note citations at commit (ADR-265)", () => {
	beforeEach(() => { document.body.innerHTML = ""; shown().length = 0; });

	async function send(reply: string, sent: string[] | null): Promise<Conversation> {
		const plugin = await makePlugin();
		(plugin as unknown as { llmRouter: { streamMessage: unknown } }).llmRouter.streamMessage = async (
			_c: unknown, _t: unknown, _n: unknown, onToken: (t: string) => void,
			onComplete: (t: string) => Promise<void>, _e: unknown, _tool: unknown, onNotesSent?: (p: string[]) => void,
		) => {
			if (sent) onNotesSent?.(sent);
			onToken(reply);
			await onComplete(reply);
		};
		const conv = await seedConversation(plugin, { name: "Chat", messages: [], contextNotes: [] } as Partial<Conversation>);
		const { view } = await mountView(plugin);
		const v = view as unknown as { composer: ComposerField; sendMessage(): Promise<void> };
		v.composer.value = "Frage";
		await v.sendMessage();
		return conv;
	}

	it("stores the record and the checked text, and says once what it removed", async () => {
		const conv = await send("A⟦cite:note:Scout⟧ B⟦cite:note:Made up.md⟧.", ["HR/Scout.md"]);
		const msg = conv.messages[1];
		expect(msg.content).toBe("A⟦cite:note:HR/Scout.md⟧ B.");
		expect(msg.sentNotes).toEqual(["HR/Scout.md"]);
		expect(msg.sources?.map((s) => s.ref)).toEqual(["HR/Scout.md"]);
		expect(shown().filter((n) => n === notice)).toHaveLength(1);
	});

	it("checks nothing when no provider reported what it sent", async () => {
		const conv = await send("A⟦cite:note:Scout.md⟧", null);
		expect(conv.messages[1].content).toBe("A⟦cite:note:Scout.md⟧");
		expect("sentNotes" in conv.messages[1]).toBe(false);
	});

	it("checks the content of a note the model writes", async () => {
		const messages = document.createElement("div");
		const written: unknown[] = [];
		const app = { vault: { getName: () => "V", getAbstractFileByPath: () => null } };
		const calls = new ToolCallController({
			app: app as unknown as ToolCallDeps["app"],
			plugin: {
				app, settings: { debugMode: false },
				toolHandler: { execute: async (c: ToolCall) => { written.push(c.input["content"]); return noteWriteResult("created", "Out.md"); } },
				noteAnchors: { fallbackLanguage: () => "en", recordFromPath: async () => {} },
			} as unknown as ToolCallDeps["plugin"],
			messagesEl: () => messages,
			registerDomEvent: (el, type, cb) => el.addEventListener(type, cb),
			reveal: () => {},
		});
		calls.begin(() => {});
		calls.notesSent(["Scout.md"]);
		const pending = calls.handler({ contextNotes: [], writeMode: "all", messages: [] } as unknown as Conversation, false)(
			{ id: "t", name: "create_note", input: { path: "Out.md", content: "A⟦cite:note:Scout.md⟧ B⟦cite:note:No.md⟧" } });
		await Promise.resolve();
		messages.querySelector<HTMLButtonElement>(".pythia-tool-call-btn--action")!.click();
		await pending;
		expect(written).toEqual(["A⟦cite:note:Scout.md⟧ B"]);
		expect(shown()).toEqual([notice]);
	});
});
