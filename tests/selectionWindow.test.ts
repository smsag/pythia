// @vitest-environment happy-dom
//
// The selection toolbar follows the panel into the window it is really in
// (ADR-260). Since Obsidian 1.16 a phone's sidebar has a document of its own;
// the toolbar listened on the main one and never appeared.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import "./helpers/viewHarness";
import { SelectionController, type SelectionDeps } from "../ui/SelectionController";
import { elementAt } from "../ui/ownerWindow";

type Listener = (ev: Event) => void;

/** Put `el` in another document, which answers with its own selection. */
function otherDocument(el: HTMLElement): { doc: Document; select: (node: Node | null) => void } {
	const doc = document.implementation.createHTMLDocument("sidebar");
	let picked: Node | null = null;
	Object.defineProperty(doc, "getSelection", {
		configurable: true, writable: true,
		value: () => {
			const range = document.createRange();
			if (picked) range.selectNodeContents(picked);
			return {
				rangeCount: picked ? 1 : 0, isCollapsed: !picked, anchorNode: picked, focusNode: picked,
				toString: () => picked?.textContent ?? "", getRangeAt: () => range, removeAllRanges: () => { picked = null; }, addRange: () => {},
			};
		},
	});
	for (const n of [el, ...Array.from(el.querySelectorAll("*"))]) Object.defineProperty(n, "ownerDocument", { value: doc, configurable: true });
	return { doc, select: (node) => { picked = node; doc.dispatchEvent(new Event("selectionchange")); vi.advanceTimersByTime(200); } };
}

function mount(): { chat: HTMLElement; toolbar: () => HTMLElement; registered: Array<EventTarget> } {
	document.body.innerHTML = `<div id="panel"><div id="chat"><div class="p-msg-ai" data-msg-id="a1"><div class="p-ai-body"><p id="t">Der Aufbau dauert</p></div></div></div></div>`;
	const chat = document.querySelector<HTMLElement>("#chat")!;
	const registered: EventTarget[] = [];
	const deps = {
		getMessagesEl: () => chat,
		getConversation: () => null,
		registerDomEvent: (el: EventTarget, type: string, cb: Listener) => { if (type === "selectionchange") registered.push(el); el.addEventListener(type, cb); },
	} as unknown as SelectionDeps;
	new SelectionController(deps).mount(document.querySelector<HTMLElement>("#panel")!);
	return { chat, toolbar: () => document.querySelector<HTMLElement>(".pythia-sel-toolbar")!, registered };
}

describe("the selection toolbar in another window", () => {
	beforeEach(() => { vi.useFakeTimers(); });
	afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

	it("appears for a selection in the window the panel was moved to, and goes with it", () => {
		const { chat, toolbar } = mount();
		const side = otherDocument(chat);
		chat.dispatchEvent(new Event("test:migrated"));

		side.select(document.querySelector("#t")!.firstChild);
		expect(toolbar().style.display).toBe("flex");
		side.select(null);
		expect(toolbar().style.display).toBe("none");
	});

	it("catches up on a touch when no migration was announced", () => {
		const { chat, toolbar } = mount();
		const side = otherDocument(chat);
		chat.dispatchEvent(new Event("touchstart"));
		side.select(document.querySelector("#t")!.firstChild);
		expect(toolbar().style.display).toBe("flex");
	});

	it("ignores the window it left, and listens once per window", () => {
		const { chat, toolbar, registered } = mount();
		const side = otherDocument(chat);
		for (let i = 0; i < 3; i++) chat.dispatchEvent(new Event("test:migrated"));
		expect(registered).toEqual([document, side.doc]);

		side.select(document.querySelector("#t")!.firstChild);
		// The main window's selection clears: not about this panel any more.
		toolbar().style.display = "flex";
		const read = vi.spyOn(side.doc, "getSelection");
		document.dispatchEvent(new Event("selectionchange"));
		vi.advanceTimersByTime(200);
		expect(read).not.toHaveBeenCalled();
	});
});

describe("Obsidian's sidebar swipe while text is selected", () => {
	afterEach(() => { document.body.innerHTML = ""; });

	/** What Obsidian's swipe sees: a bubbling listener above the panel that walks up from the target. */
	function swipeHeld(from: Element): boolean {
		let held = false;
		const onTouch = (e: Event): void => { held = (e.target as Element).closest("[data-ignore-swipe]") !== null; };
		document.body.addEventListener("touchstart", onTouch);
		from.dispatchEvent(new Event("touchstart", { bubbles: true }));
		document.body.removeEventListener("touchstart", onTouch);
		return held;
	}

	it("is held for the very touch that drags the selection, and free again without one", () => {
		const { chat } = mount();
		const text = document.querySelector("#t")!;
		const range = document.createRange();
		let on = false;
		vi.spyOn(chat.ownerDocument, "getSelection").mockImplementation(() => ({
			rangeCount: 1, isCollapsed: !on, anchorNode: text.firstChild, focusNode: text.firstChild,
			toString: () => "", getRangeAt: () => range,
		}) as unknown as Selection);

		expect(swipeHeld(text)).toBe(false);
		on = true;
		expect(swipeHeld(text)).toBe(true);
		on = false;
		expect(swipeHeld(text)).toBe(false);
		vi.restoreAllMocks();
	});

	it("stays free when the selected text is somewhere else", () => {
		mount();
		const note = document.body.appendChild(document.createElement("p"));
		note.textContent = "a note";
		vi.spyOn(document, "getSelection").mockReturnValue({
			rangeCount: 1, isCollapsed: false, anchorNode: note.firstChild, focusNode: note.firstChild, toString: () => "a note",
		} as unknown as Selection);
		expect(swipeHeld(document.querySelector("#t")!)).toBe(false);
		vi.restoreAllMocks();
	});
});

describe("ui/ownerWindow", () => {
	it("reads an element by nodeType, so a node of another window counts", () => {
		const foreign = { nodeType: 1 } as unknown as Element;
		expect(elementAt(foreign)).toBe(foreign);
		expect(elementAt({ nodeType: 3, parentElement: foreign } as unknown as Text)).toBe(foreign);
		expect(elementAt(null)).toBeNull();
	});

	it("is the only way ui/ reads the DOM selection", () => {
		const bare = /\b(window|document|activeWindow|activeDocument)\.getSelection\(/;
		const hits = readdirSync("ui", { recursive: true, encoding: "utf8" })
			.filter((f) => f.endsWith(".ts") && bare.test(readFileSync(`ui/${f}`, "utf8")));
		expect(hits).toEqual([]);
	});
});
