// @vitest-environment happy-dom
//
// Conversation settings are drawn inside the panel, with ‹ at the left (ADR-262):
// a dialog would open in Obsidian's main window, under Obsidian's own buttons.
import { describe, it, expect, beforeEach, vi } from "vitest";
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

type Header = { openConversationSettings(): void };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("conversation settings inside the panel (ADR-262)", () => {
	let plugin: InstanceType<typeof PythiaPlugin>;
	let view: PythiaSidebarView;
	let pane: () => Element;
	let conv: Conversation;

	const panel = () => pane().querySelector<HTMLElement>(".p-conv-settings");
	const back = () => panel()!.querySelector<HTMLButtonElement>(".p-conv-settings-back")!;
	const save = () => panel()!.querySelector<HTMLButtonElement>(".p-conv-settings-save")!;
	const row = (name: string) =>
		Array.from(panel()!.querySelectorAll<HTMLElement>(".setting-item")).find((r) => r.querySelector(".setting-item-name")?.textContent === name)!;
	const open = () => (view as unknown as { headerController: Header }).headerController.openConversationSettings();
	const setTheme = (v: string) => {
		const el = row(t("convThemeLabel")).querySelector("input")!;
		el.value = v;
		el.dispatchEvent(new Event("input"));
	};

	beforeEach(async () => {
		document.body.innerHTML = "";
		plugin = await makePlugin();
		conv = await seedConversation(plugin, { name: "EZB", messages: [userMsg("m1", "hi")] } as Partial<Conversation>);
		({ view, pane } = await mountView(plugin));
	});

	it("covers the panel, with ‹ first and Save last in its top row", () => {
		open();
		expect(panel()!.parentElement).toBe(pane());
		const head = panel()!.querySelector(".p-conv-settings-head")!;
		expect(head.firstElementChild).toBe(back());
		expect(head.lastElementChild).toBe(save());
		expect(back().getAttribute("aria-label")).toBe(t("convSettingsBack"));
		expect(document.activeElement).toBe(back());
	});

	it("‹ goes back to the chat without saving", () => {
		open();
		setTheme("Zinsen");
		back().click();
		expect(panel()).toBeNull();
		expect(conv.theme).toBeUndefined();
		expect(document.activeElement).toBe(pane().querySelector(".p-hdr-menu"));
	});

	it("a tap on ‹ ends with the tap, so it cannot fall through onto the chat (ADR-258)", () => {
		open();
		back().dispatchEvent(new Event("touchstart"));
		const end = new Event("touchend", { cancelable: true });
		back().dispatchEvent(end);
		expect(end.defaultPrevented).toBe(true);
		expect(panel()).toBeNull();
	});

	it("Escape goes back", async () => {
		open();
		await tick();
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(panel()).toBeNull();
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
