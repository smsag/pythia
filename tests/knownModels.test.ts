import { describe, it, expect } from "vitest";
import {
	KNOWN_MODELS,
	isReasoningModel,
	MODEL_ABBREVIATIONS,
	supportsEffort,
	isMistralReasoningModel,
	resolveDefaultModelForProvider,
} from "../models/knownModels";
import type { PythiaSettings } from "../models/settings";

describe("isReasoningModel", () => {
	it("is true for every OpenAI o-series and GPT-5 model", () => {
		for (const model of ["o3", "o3-mini", "o4-mini", "gpt-5.6", "gpt-5.4-mini", "gpt-5.4-nano"]) {
			expect(isReasoningModel(model)).toBe(true);
		}
	});

	it("is false for non-reasoning models", () => {
		for (const model of ["gpt-4o", "gpt-4o-mini", "claude-sonnet-4-6"]) {
			expect(isReasoningModel(model)).toBe(false);
		}
	});

	it("every OpenAI model selectable in KNOWN_MODELS agrees with isReasoningModel", () => {
		// Regression guard for the exact bug this module fixes: a model listed as
		// selectable but missing from the reasoning-model set (e.g. o4-mini).
		// GPT-5 and later reason too: they reject temperature and max_tokens the
		// same way the o-series does (ADR-179).
		for (const model of KNOWN_MODELS.openai) {
			const looksLikeReasoningModel = /^(o\d|gpt-([5-9]|\d\d))/.test(model);
			expect(isReasoningModel(model)).toBe(looksLikeReasoningModel);
		}
	});
});

describe("supportsEffort", () => {
	it("is true for every model in the effort allow-list", () => {
		for (const model of [
			"claude-fable-5-1", "claude-fable-5", "claude-mythos-5", "claude-opus-4-8", "claude-opus-4-7",
			"claude-opus-4-6", "claude-sonnet-5", "claude-sonnet-4-6",
		]) {
			expect(supportsEffort(model)).toBe(true);
		}
	});

	it("is false for models that reject the effort parameter", () => {
		for (const model of ["claude-haiku-4-5", "gpt-4o", "o4-mini"]) {
			expect(supportsEffort(model)).toBe(false);
		}
	});
});

describe("MODEL_ABBREVIATIONS", () => {
	it("has an entry for every known OpenAI and Anthropic reasoning/non-reasoning model it documents", () => {
		expect(MODEL_ABBREVIATIONS["o4-mini"]).toBe("o4 mini");
		expect(MODEL_ABBREVIATIONS["gpt-4o"]).toBe("GPT-4o");
	});

	it("has an entry for every known Mistral model", () => {
		for (const model of KNOWN_MODELS.mistral) {
			expect(MODEL_ABBREVIATIONS[model]).toBeDefined();
		}
	});
});

describe("isMistralReasoningModel", () => {
	it("is true for the Magistral line", () => {
		for (const model of ["magistral-medium-latest", "magistral-small-latest", "magistral-new-model"]) {
			expect(isMistralReasoningModel(model)).toBe(true);
		}
	});

	it("is false for non-Magistral Mistral models", () => {
		for (const model of ["mistral-large-latest", "mistral-small-latest", "codestral-latest"]) {
			expect(isMistralReasoningModel(model)).toBe(false);
		}
	});
});

describe("resolveDefaultModelForProvider", () => {
	function makeSettings(): PythiaSettings {
		return {
			defaultAnthropicModel: "claude-sonnet-5",
			defaultOpenAIModel: "gpt-4o",
			defaultMistralModel: "mistral-large-latest",
		} as PythiaSettings;
	}

	it("resolves the matching default-model setting for each provider", () => {
		const settings = makeSettings();
		expect(resolveDefaultModelForProvider("anthropic", settings)).toBe("claude-sonnet-5");
		expect(resolveDefaultModelForProvider("openai", settings)).toBe("gpt-4o");
		expect(resolveDefaultModelForProvider("mistral", settings)).toBe("mistral-large-latest");
	});
});

import { isThinkingModel, parameterSupport, mistralReasoningEffort, MODEL_CATALOG } from "../models/knownModels";
import { EFFORT_LEVELS } from "../models/types";

describe("parameterSupport (one rule for the settings tab and the conversation modal)", () => {
	it("anthropic follows the catalog flags", () => {
		expect(parameterSupport("anthropic", "claude-sonnet-5")).toEqual({ temperature: false, effort: true });
		expect(parameterSupport("anthropic", "claude-haiku-4-5")).toEqual({ temperature: true, effort: false });
	});
	it("openai reasoning models swap temperature for effort", () => {
		expect(parameterSupport("openai", "o3")).toEqual({ temperature: false, effort: true });
		expect(parameterSupport("openai", "gpt-4o")).toEqual({ temperature: true, effort: false });
	});
	it("mistral takes effort only on the adjustable-reasoning models; magistral rejects temperature (#303)", () => {
		expect(parameterSupport("mistral", "magistral-medium-latest")).toEqual({ temperature: false, effort: false });
		expect(parameterSupport("mistral", "mistral-large-latest")).toEqual({ temperature: true, effort: false });
		expect(parameterSupport("mistral", "mistral-small-latest")).toEqual({ temperature: true, effort: true });
		expect(parameterSupport("mistral", "mistral-medium-latest")).toEqual({ temperature: true, effort: true });
	});
});

describe("isThinkingModel", () => {
	it("knows the Mistral models that always reason, and leaves their temperature on", () => {
		for (const id of ["mistral-large-latest", "mistral-large-4", "zai-glm-5-3"]) {
			expect(isThinkingModel(id), id).toBe(true);
			expect(parameterSupport("mistral", id), id).toEqual({ temperature: true, effort: false });
		}
		expect(isThinkingModel("mistral-small-latest")).toBe(false);
	});
});

describe("the utility calls' models", () => {
	// Titles, chapter names and glossary lookups run on these whatever the user
	// picked. One that is hidden as deprecated takes all of them down with it.
	it("every provider's fast model is still offered", async () => {
		const [{ AnthropicService }, { OpenAIProvider }, { MistralService }] = await Promise.all([
			import("../services/AnthropicService"), import("../services/OpenAIProvider"), import("../services/MistralService"),
		]);
		const args = [{} as never, {} as PythiaSettings, ""] as const;
		expect(KNOWN_MODELS.anthropic).toContain(new AnthropicService(...args).fastModel);
		expect(KNOWN_MODELS.openai).toContain(new OpenAIProvider(...args).fastModel);
		expect(KNOWN_MODELS.mistral).toContain(new MistralService(...args).fastModel);
	});
});

describe("default models", () => {
	// A default the picker cannot show is a default nobody can pick back after
	// changing it. Hiding a deprecated model (ADR-179) must move the default first.
	it("every provider's default model is a selectable catalog model", async () => {
		const { DEFAULT_SETTINGS } = await import("../models/settings");
		expect(KNOWN_MODELS.anthropic).toContain(DEFAULT_SETTINGS.defaultAnthropicModel);
		expect(KNOWN_MODELS.openai).toContain(DEFAULT_SETTINGS.defaultOpenAIModel);
		expect(KNOWN_MODELS.mistral).toContain(DEFAULT_SETTINGS.defaultMistralModel);
	});
});

describe("mistralReasoningEffort (#303)", () => {
	it("never produces a value the Mistral API does not list, for any catalog model and level", () => {
		for (const m of MODEL_CATALOG.filter((x) => x.provider === "mistral")) {
			for (const level of EFFORT_LEVELS) {
				expect([undefined, "none", "high"], `${m.id} ${level}`).toContain(mistralReasoningEffort(m.id, level));
			}
		}
	});

	it("sends something exactly where the header says effort applies", () => {
		for (const m of MODEL_CATALOG.filter((x) => x.provider === "mistral")) {
			expect(mistralReasoningEffort(m.id, "high") !== undefined, m.id).toBe(parameterSupport("mistral", m.id).effort);
		}
	});

	it("sends nothing when no level is set", () => {
		expect(mistralReasoningEffort("mistral-small-latest", undefined)).toBeUndefined();
	});
});

