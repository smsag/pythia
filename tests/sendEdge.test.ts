// @vitest-environment happy-dom
//
// Send as the right end of the input (ADR-261): a glyph with a spoken label, and
// the pocket around Obsidian's floating ✕ only where that ✕ is drawn.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { makePlugin, mountView, seedConversation, userMsg } from "./helpers/viewHarness";
import { updateViewportInsets } from "../ui/keyboardInset";
import { t } from "../i18n";

const css = readFileSync(resolve(process.cwd(), "styles.css"), "utf8");

async function mountSend() {
	const plugin = await makePlugin();
	await seedConversation(plugin, { name: "C", messages: [userMsg("m1", "hi")] });
	const { view, pane } = await mountView(plugin);
	const v = view as unknown as { setStreamingState(s: boolean): void; updateSendBtnLabel(): void };
	return { v, btn: pane().querySelector(".p-send") as HTMLButtonElement, pane };
}

describe("Send at the edge of the input (ADR-261)", () => {
	beforeEach(() => { document.body.innerHTML = ""; });

	it("shows a glyph, no caption, and says what it does", async () => {
		const { btn } = await mountSend();
		expect(btn.textContent).toBe("");
		expect(btn.getAttribute("aria-label")).toBe(t("sendBtn"));
		expect(btn.getAttribute("data-icon")).toBe("arrow-right");
	});

	it("follows the composer in the input area: the empty look is a sibling rule", async () => {
		const { pane } = await mountSend();
		expect(pane().querySelector(".p-input-area > .p-composer.is-empty ~ .p-send-wrap > .p-send")).not.toBeNull();
	});

	it("becomes Stop while an answer runs, survives a repaint, and turns back", async () => {
		const { v, btn } = await mountSend();
		v.setStreamingState(true);
		v.updateSendBtnLabel();
		expect(btn.classList.contains("stop")).toBe(true);
		expect(btn.getAttribute("aria-label")).toBe(t("stopBtn"));
		v.setStreamingState(false);
		expect(btn.classList.contains("stop")).toBe(false);
		expect(btn.getAttribute("aria-label")).toBe(t("sendBtn"));
	});

	it("says the optimizer is running while it is disabled", async () => {
		const { v, btn } = await mountSend();
		btn.disabled = true;
		v.updateSendBtnLabel();
		expect(btn.getAttribute("aria-label")).toBe(t("optimizingIndicator"));
		btn.disabled = false;
		v.updateSendBtnLabel();
		expect(btn.classList.contains("is-busy")).toBe(false);
	});

	it("marks the panel only while the keyboard covers it", () => {
		const el = document.body.appendChild(document.createElement("div"));
		el.getBoundingClientRect = () => ({ bottom: window.innerHeight }) as DOMRect;
		document.documentElement.style.setProperty("--keyboard-height", "300px");
		updateViewportInsets(el);
		expect(el.classList.contains("is-keyboard-open")).toBe(true);
		document.documentElement.style.removeProperty("--keyboard-height");
		updateViewportInsets(el);
		expect(el.classList.contains("is-keyboard-open")).toBe(false);
	});

	it("curves only on an iPhone with the native interface, never in the left drawer", () => {
		const pocket = css.split("\n").filter((l) => /^[^/*]*\.is-keyboard-open/.test(l));
		expect(pocket.length).toBeGreaterThan(0);
		for (const l of pocket) {
			expect(l).toContain("body.has-native-chrome.is-phone:not(.is-android)");
			expect(l).toContain(":not(.workspace-drawer.mod-left *)");
		}
	});
});
