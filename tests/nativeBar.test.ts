// @vitest-environment happy-dom
//
// Obsidian 1.16 floats a bar over the foot of a phone's sidebar. It pads the view
// for it, but a surface at `inset: 0` covers that padding, so whatever sits at
// the surface's foot must repeat the reserve (ADR-262). Reported three times,
// once per surface; this fails on the fourth.
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import "./helpers/viewHarness";
import { ActionSheet } from "../ui/ActionSheet";

const css = readFileSync(resolve(process.cwd(), "styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Each surface that covers the view → the element at its foot. */
const FOOT: Record<string, string> = {
	".p-history": ".p-history-list",
	".p-conv-settings": ".p-conv-settings-body",
	".p-sheet-scrim": ".p-sheet",
};

describe("surfaces that cover the view stay clear of Obsidian's bar", () => {
	it("knows every surface at inset: 0", () => {
		const covering = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
			.filter(([, , body]) => /position:\s*(absolute|fixed)/.test(body) && /inset:\s*0\s*;/.test(body))
			.map(([, selector]) => selector.trim());
		expect(covering.sort()).toEqual(Object.keys(FOOT).sort());
	});

	it("reserves the bar's height at the foot of each, on iOS and Android", () => {
		const reserves = [...css.matchAll(/(body\.has-native-chrome\.is-phone[^{}]*:is\(([^)]*)\))\s*\{\s*padding-bottom:/g)];
		expect(reserves).toHaveLength(2);
		for (const [, , list] of reserves) {
			expect(list.split(",").map((s) => s.trim()).sort()).toEqual(Object.values(FOOT).sort());
		}
	});
});

describe("the action sheet and the keyboard", () => {
	afterEach(() => { vi.unstubAllGlobals(); document.documentElement.style.removeProperty("--keyboard-height"); });

	it("opened while typing, sits above the keyboard; without one, keeps the stylesheet's reserve", () => {
		vi.stubGlobal("visualViewport", { height: window.innerHeight, offsetTop: 0, addEventListener() {}, removeEventListener() {} });
		const rect = { bottom: window.innerHeight } as DOMRect;
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
		const host = document.body.createDiv();
		const sheet = new ActionSheet(host);
		const pad = () => host.querySelector<HTMLElement>(".p-sheet")!.style.paddingBottom;
		sheet.open([{ label: "A", icon: "", onSelect: () => {} }]);
		expect(pad()).toBe("");
		sheet.close();
		document.documentElement.style.setProperty("--keyboard-height", "340px");
		sheet.open([{ label: "A", icon: "", onSelect: () => {} }]);
		expect(pad()).toBe("348px");
		sheet.close();
		vi.restoreAllMocks();
	});
});
