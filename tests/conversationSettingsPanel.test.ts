// @vitest-environment happy-dom
//
// Conversation settings are drawn inside the panel and slide down to close (ADR-262):
// a dialog would open in Obsidian's main window, under Obsidian's own buttons.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

// A Setting that really builds its control, so the panel can be used as a reader uses it.
vi.mock("obsidian", async (original) => {
	const real = await original<Record<string, unknown>>();
	class Text {
		constructor(readonly inputEl: HTMLInputElement) {}
		get sliderEl() { return this.inputEl; }
		setPlaceholder(v: string) { this.inputEl.placeholder = v; return this; }
		setValue(v: string | number) { this.inputEl.value = String(v); return this; }
		getValue() { return Number(this.inputEl.value); }
		setLimits() { return this; }
		setDynamicTooltip() { return this; }
		setDisabled(v: boolean) { this.inputEl.disabled = v; return this; }
		onChange(cb: (v: never) => void) {
			this.inputEl.addEventListener("input", () => cb((this.inputEl.type === "range" ? Number(this.inputEl.value) : this.inputEl.value) as never));
			return this;
		}
	}
	class Dropdown {
		constructor(readonly selectEl: HTMLSelectElement) {}
		addOption(value: string, label: string) { this.selectEl.createEl("option", { text: label, value }); return this; }
		setValue(v: string) { this.selectEl.value = v; return this; }
		onChange(cb: (v: string) => void) { this.selectEl.addEventListener("change", () => cb(this.selectEl.value)); return this; }
	}
	class Setting {
		readonly controlEl: HTMLElement;
		private readonly nameEl: HTMLElement;
		constructor(parent: HTMLElement) {
			const row = parent.createDiv({ cls: "setting-item" });
			this.nameEl = row.createDiv({ cls: "setting-item-name" });
			this.controlEl = row.createDiv({ cls: "setting-item-control" });
		}
		setName(v: string) { this.nameEl.textContent = v; return this; }
		setDesc() { return this; }
		setDisabled() { return this; }
		addText(cb: (c: Text) => void) { cb(new Text(this.controlEl.createEl("input", { type: "text" }))); return this; }
		addSlider(cb: (c: Text) => void) { const el = this.controlEl.createEl("input", { type: "range" }); el.step = "0.05"; el.max = "1"; cb(new Text(el)); return this; }
		addDropdown(cb: (c: Dropdown) => void) { cb(new Dropdown(this.controlEl.createEl("select"))); return this; }
	}
	return { ...real, Setting };
});

import { makePlugin, mountView, seedConversation, userMsg } from "./helpers/viewHarness";
import type PythiaPlugin from "../main";
import type { PythiaSidebarView } from "../sidebar";
import type { Conversation } from "../models/types";
import { t } from "../i18n";
import { Notice } from "obsidian";
import { LEAVE_MS } from "../ui/ConversationSettingsPanel";

type Header = { openConversationSettings(): void };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("conversation settings inside the panel (ADR-262)", () => {
	let plugin: InstanceType<typeof PythiaPlugin>;
	let view: PythiaSidebarView;
	let pane: () => Element;
	let conv: Conversation;

	const panel = () => pane().querySelector<HTMLElement>(".p-conv-settings");
	const chevron = () => panel()!.querySelector<HTMLButtonElement>(".p-conv-settings-close")!;
	const save = () => panel()!.querySelector<HTMLButtonElement>(".p-conv-settings-save")!;
	const row = (name: string) =>
		Array.from(panel()!.querySelectorAll<HTMLElement>(".setting-item")).find((r) => r.querySelector(".setting-item-name")?.textContent === name)!;
	const open = () => (view as unknown as { headerController: Header }).headerController.openConversationSettings();
	const setTheme = (v: string) => {
		const el = row(t("convThemeLabel")).querySelector("input")!;
		el.value = v;
		el.dispatchEvent(new Event("input"));
	};

	/** Without motion the panel closes at once, so a test need not wait. */
	const motion = (on: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: !on, addEventListener() {}, removeEventListener() {} }));
	const pointer = (type: string, y: number, at: number, pointerType = "touch") => {
		const e = new Event(type, { bubbles: true });
		for (const [k, v] of Object.entries({ clientY: y, pointerId: 1, pointerType, timeStamp: at })) Object.defineProperty(e, k, { value: v });
		panel()!.querySelector(".p-conv-settings-title")!.dispatchEvent(e);
	};
	const slide = (px: number, ms = 1000, end = "pointerup", type = "touch") => {
		pointer("pointerdown", 100, 0, type);
		pointer("pointermove", 100 + px, ms, type);
		pointer(end, 100 + px, ms, type);
	};
	afterEach(() => vi.unstubAllGlobals());

	beforeEach(async () => {
		motion(false);
		(Notice as unknown as { shown: string[] }).shown.length = 0;
		document.body.innerHTML = "";
		plugin = await makePlugin();
		conv = await seedConversation(plugin, { name: "EZB", messages: [userMsg("m1", "hi")] } as Partial<Conversation>);
		({ view, pane } = await mountView(plugin));
	});

	it("covers the panel, with the chevron at the top and Save beside the title", () => {
		open();
		expect(panel()!.parentElement).toBe(pane());
		const head = panel()!.querySelector(".p-conv-settings-head")!;
		expect(head.firstElementChild).toBe(chevron());
		expect(head.lastElementChild!.lastElementChild).toBe(save());
		expect(head.querySelectorAll("button")).toHaveLength(2);
		expect(chevron().getAttribute("aria-label")).toBe(t("convSettingsClose"));
		expect(document.activeElement).toBe(panel());
	});

	it("the chevron goes back to the chat without saving", () => {
		open();
		setTheme("Zinsen");
		chevron().click();
		expect(panel()).toBeNull();
		expect(conv.theme).toBeUndefined();
		expect(document.activeElement).toBe(pane().querySelector(".p-hdr-menu"));
	});

	it("a tap on the chevron ends with the tap, so it cannot fall through onto the chat (ADR-258)", () => {
		open();
		chevron().dispatchEvent(new Event("touchstart"));
		const end = new Event("touchend", { cancelable: true });
		chevron().dispatchEvent(end);
		expect(end.defaultPrevented).toBe(true);
		expect(panel()).toBeNull();
	});

	const escape = (at: EventTarget) => {
		const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
		at.dispatchEvent(e);
		return e;
	};

	it("Escape inside it closes", async () => {
		open();
		await tick();
		escape(panel()!);
		expect(panel()).toBeNull();
	});

	it("Escape anywhere else is not its business: a draft survives work in a note", async () => {
		open();
		setTheme("Zinsen");
		await tick();
		const note = document.body.createEl("textarea");
		expect(escape(note).defaultPrevented).toBe(false);
		expect(panel()).not.toBeNull();
	});

	const pick = (name: string, value: string) => {
		const el = row(name).querySelector("select")!;
		el.value = value;
		el.dispatchEvent(new Event("change"));
	};

	it("Save leaves alone what changed elsewhere while it was open", async () => {
		open();
		setTheme("Zinsen");
		const fresh = { ...conv, provider: "openai", model: "gpt-6.2-sol", effort: "high", outputLanguage: "it" } as Conversation;
		(view as unknown as { activeConversation: Conversation }).activeConversation = fresh;
		save().click();
		await tick();
		expect(fresh).toMatchObject({ theme: "Zinsen", provider: "openai", model: "gpt-6.2-sol", effort: "high", outputLanguage: "it" });
	});

	it("a model is stored with its provider, never onto one a sync brought", async () => {
		conv.provider = "anthropic"; conv.model = "claude-opus-5-5";
		open();
		pick(t("modelLabel"), "claude-sonnet-5-6");
		const fresh = { ...conv, provider: "openai", model: "gpt-6.2-sol" } as Conversation;
		(view as unknown as { activeConversation: Conversation }).activeConversation = fresh;
		save().click();
		await tick();
		expect(fresh).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-6" });
	});

	it("Save with nothing changed writes nothing", async () => {
		const spy = vi.spyOn(plugin.conversationStore, "save");
		open();
		save().click();
		await tick();
		expect(panel()).toBeNull();
		expect(spy).not.toHaveBeenCalled();
	});

	it("another provider starts on the user's default model there; back again is no change", () => {
		conv.provider = "anthropic"; conv.model = "claude-opus-5";
		plugin.settings.defaultOpenAIModel = "gpt-5.6-luna";
		open();
		const model = () => row(t("modelLabel")).querySelector("select")!.value;
		pick(t("providerLabel"), "openai");
		expect(model()).toBe("gpt-5.6-luna");
		pick(t("providerLabel"), "anthropic");
		expect(model()).toBe("claude-opus-5");
		slide(200);
		expect(panel()).toBeNull();
	});

	it("gives way to anything that acts on the chat, unless it holds a draft", () => {
		const composer = () => pane().querySelector(".p-composer");
		open();
		view.scrollToMessage("m1");
		expect(panel()).toBeNull();
		open();
		view.focusComposer();
		expect(panel()).toBeNull();
		open();
		setTheme("Zinsen");
		view.focusComposer();
		expect(panel()).not.toBeNull();
		expect(document.activeElement).not.toBe(composer());
		expect((Notice as unknown as { shown: string[] }).shown).toEqual([t("convSettingsUnsaved")]);
	});

	it("Save stores the change, keeps what is inherited inherited, and closes", async () => {
		open();
		setTheme("Zinsen");
		save().click();
		await tick();
		expect(panel()).toBeNull();
		expect(conv.theme).toBe("Zinsen");
		expect(conv.temperature).toBeUndefined();
		expect(conv.maxTokens).toBeUndefined();
		expect(conv.effort).toBeUndefined();
		expect(conv.outputLanguage).toBeUndefined();
	});

	it("Save writes to the conversation as it is now, not to a copy a sync replaced", async () => {
		open();
		setTheme("Zinsen");
		const fresh = { ...conv };
		(view as unknown as { activeConversation: Conversation }).activeConversation = fresh;
		save().click();
		await tick();
		expect(fresh.theme).toBe("Zinsen");
		expect(conv.theme).toBeUndefined();
	});

	it("a failed save puts the values back and stays open to retry", async () => {
		plugin.conversationStore.save = () => Promise.reject(new Error("disk"));
		open();
		setTheme("Zinsen");
		save().click();
		await tick();
		expect(conv.theme).toBeUndefined();
		expect(panel()).not.toBeNull();
		expect(save().disabled).toBe(false);
	});

	it("closes when the view shows another conversation, and survives a repaint of the same one", async () => {
		open();
		(view as unknown as { headerController: { renderHeader(): void } }).headerController.renderHeader();
		expect(panel()).not.toBeNull();
		const other = await seedConversation(plugin, { name: "Other" });
		await view.setActiveConversation(other);
		expect(panel()).toBeNull();
	});

	it("sliding the top down closes it", () => {
		open();
		slide(120);
		expect(panel()).toBeNull();
	});

	it("a flick closes, a short slow drag or a cancelled one springs back", () => {
		open();
		slide(50, 1000);
		expect(panel()!.style.transform).toBe("");
		slide(200, 1000, "pointercancel");
		expect(panel()!.style.transform).toBe("");
		slide(40, 40);
		expect(panel()).toBeNull();
	});

	it("a slide with unsaved changes springs back and says so; the chevron discards", () => {
		open();
		setTheme("Zinsen");
		slide(200);
		expect(panel()!.style.transform).toBe("");
		expect((Notice as unknown as { shown: string[] }).shown).toEqual([t("convSettingsUnsaved")]);
		setTheme("");
		slide(200);
		expect(panel()).toBeNull();
		open();
		setTheme("Zinsen");
		chevron().click();
		expect(panel()).toBeNull();
		expect(conv.theme).toBeUndefined();
	});

	it("a mouse does not drag it, and Obsidian leaves the top's swipes alone", () => {
		open();
		slide(200, 1000, "pointerup", "mouse");
		expect(panel()).not.toBeNull();
		expect(panel()!.querySelector<HTMLElement>(".p-conv-settings-head")!.dataset.ignoreSwipe).toBe("true");
	});

	it("slides out, and one opened during that is not closed by it", () => {
		motion(true);
		vi.useFakeTimers();
		try {
			open();
			chevron().click();
			expect(panel()!.classList.contains("is-leaving")).toBe(true);
			open();
			vi.advanceTimersByTime(LEAVE_MS * 2);
			expect(panel()).not.toBeNull();
			chevron().click();
			vi.advanceTimersByTime(LEAVE_MS);
			expect(panel()).toBeNull();
		} finally { vi.useRealTimers(); }
	});

	it("opening twice leaves one panel", () => {
		open(); open();
		expect(pane().querySelectorAll(".p-conv-settings")).toHaveLength(1);
	});

	it("is not a dialog", () => {
		const src = readFileSync(resolve(process.cwd(), "ui/ConversationSettingsPanel.ts"), "utf8");
		expect(src).not.toMatch(/extends Modal/);
		expect(existsSync(resolve(process.cwd(), "suggest/ConversationSettingsModal.ts"))).toBe(false);
	});
});
