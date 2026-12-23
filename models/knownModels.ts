import type { EffortLevel, Provider } from "./types";
import type { PythiaSettings } from "./settings";

export interface ModelInfo {
	id: string;
	provider: Provider;
	abbreviation: string;
	/** Context window size in tokens. Used for budget allocation. */
	contextWindow: number;
	noTemperature?: boolean;
	/** The model takes an effort parameter. Anthropic: `output_config.effort`.
	 *  Mistral: `reasoning_effort` on the adjustable-reasoning models, where the
	 *  API accepts only `none` · `high` (see mistralReasoningEffort). OpenAI
	 *  derives it from `isReasoning` instead. */
	supportsEffort?: boolean;
	isReasoning?: boolean;
	isMistralReasoning?: boolean;
	/** Mistral-hosted, reasons on every call, but takes a temperature, which
	 *  `isMistralReasoning` rules out. Only the token budget follows from it. */
	alwaysReasons?: boolean;
	hidden?: boolean;
	/** Tuned for one field. Offered in the picker, never suggested for an
	 *  ordinary task (services/modelRecommendation.ts). */
	specialist?: boolean;
}

/** Fallback context window for custom/unknown models (128K is a safe floor). */
export const DEFAULT_CONTEXT_WINDOW = 128_000;

export const MODEL_CATALOG: ModelInfo[] = [
	// Anthropic — all current models: 1M tokens
	{ id: "claude-opus-5-6",   provider: "anthropic", abbreviation: "Opus 5.6",   contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-opus-5-5",   provider: "anthropic", abbreviation: "Opus 5.5",   contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-opus-5",     provider: "anthropic", abbreviation: "Opus 5",     contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-fable-5-2",  provider: "anthropic", abbreviation: "Fable 5.2",  contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-fable-5-1",  provider: "anthropic", abbreviation: "Fable 5.1",  contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-fable-5",    provider: "anthropic", abbreviation: "Fable 5",    contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-mythos-5",   provider: "anthropic", abbreviation: "Mythos 5",   contextWindow: 1_000_000, noTemperature: true, supportsEffort: true, hidden: true },
	{ id: "claude-opus-4-8",   provider: "anthropic", abbreviation: "Opus 4.8",   contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-opus-4-7",   provider: "anthropic", abbreviation: "Opus 4.7",   contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-opus-4-6",   provider: "anthropic", abbreviation: "Opus 4.6",   contextWindow: 1_000_000, supportsEffort: true },
	{ id: "claude-sonnet-5-6", provider: "anthropic", abbreviation: "Sonnet 5.6", contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-sonnet-5-5", provider: "anthropic", abbreviation: "Sonnet 5.5", contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-sonnet-5",   provider: "anthropic", abbreviation: "Sonnet 5",   contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-sonnet-4-6", provider: "anthropic", abbreviation: "Sonnet 4.6", contextWindow: 1_000_000, supportsEffort: true },
	{ id: "claude-haiku-5-5",  provider: "anthropic", abbreviation: "Haiku 5.5",  contextWindow: 1_000_000, noTemperature: true, supportsEffort: true },
	{ id: "claude-haiku-4-5",  provider: "anthropic", abbreviation: "Haiku 4.5",  contextWindow: 200_000 },

	// OpenAI — GPT-5 windows are the input-side limit (272K of 400K, 922K of 1.05M): ADR-179
	{ id: "gpt-6.3-astra", provider: "openai", abbreviation: "GPT-6.3 Astra", contextWindow: 922_000, isReasoning: true },
	// Tuned for clinical questions. One of seven healthcare variants upstream: the
	// current flagship's, so the picker does not carry each model twice.
	{ id: "gpt-6.3-astra-healthcare", provider: "openai", abbreviation: "GPT-6.3 Astra Healthcare", contextWindow: 922_000, isReasoning: true, specialist: true },
	{ id: "gpt-6.2-sol", provider: "openai", abbreviation: "GPT-6.2 Sol", contextWindow: 922_000, isReasoning: true },
	{ id: "gpt-6.1-terra", provider: "openai", abbreviation: "GPT-6.1 Terra", contextWindow: 922_000, isReasoning: true },
	{ id: "gpt-6.1-sol",   provider: "openai", abbreviation: "GPT-6.1 Sol",   contextWindow: 922_000, isReasoning: true },
	{ id: "gpt-6-astra",   provider: "openai", abbreviation: "GPT-6 Astra",   contextWindow: 922_000, isReasoning: true },
	{ id: "gpt-6-sol",     provider: "openai", abbreviation: "GPT-6 Sol",     contextWindow: 922_000, isReasoning: true },
	{ id: "gpt-6-luna",    provider: "openai", abbreviation: "GPT-6 Luna",    contextWindow: 922_000, isReasoning: true },
	// `gpt-5.6-sol` is deliberately absent: upstream it is the same model as
	// `gpt-5.6` below — same family, release date, description, limits and price —
	// so carrying both would put one model in the picker twice (issue #194).
	{ id: "gpt-5.6",       provider: "openai", abbreviation: "GPT-5.6",       contextWindow: 922_000, isReasoning: true },
	{ id: "gpt-5.6-terra", provider: "openai", abbreviation: "GPT-5.6 Terra", contextWindow: 922_000, isReasoning: true },
	{ id: "gpt-5.6-luna",  provider: "openai", abbreviation: "GPT-5.6 Luna",  contextWindow: 922_000, isReasoning: true },
	{ id: "gpt-5.4-mini", provider: "openai", abbreviation: "GPT-5.4 mini", contextWindow: 272_000, isReasoning: true },
	{ id: "gpt-5.4-nano", provider: "openai", abbreviation: "GPT-5.4 nano", contextWindow: 272_000, isReasoning: true, hidden: true },
	{ id: "gpt-4.1",      provider: "openai", abbreviation: "GPT-4.1",      contextWindow: 1_047_576, hidden: true },
	{ id: "gpt-4.1-mini", provider: "openai", abbreviation: "GPT-4.1 mini", contextWindow: 1_047_576, hidden: true },
	{ id: "gpt-4.1-nano", provider: "openai", abbreviation: "GPT-4.1 nano", contextWindow: 1_047_576, hidden: true },
	{ id: "gpt-4o",       provider: "openai", abbreviation: "GPT-4o",       contextWindow: 128_000, hidden: true },
	{ id: "gpt-4o-mini",  provider: "openai", abbreviation: "GPT-4o mini",  contextWindow: 128_000, hidden: true },
	{ id: "o3-pro",       provider: "openai", abbreviation: "o3 pro",       contextWindow: 200_000, isReasoning: true, hidden: true },
	{ id: "o3",           provider: "openai", abbreviation: "o3",           contextWindow: 200_000, isReasoning: true, hidden: true },
	{ id: "o3-mini",      provider: "openai", abbreviation: "o3 mini",      contextWindow: 200_000, isReasoning: true, hidden: true },
	{ id: "o4-mini",      provider: "openai", abbreviation: "o4 mini",      contextWindow: 200_000, isReasoning: true, hidden: true },

	// Mistral
	{ id: "mistral-large-latest",    provider: "mistral", abbreviation: "Mistral Large",     contextWindow: 1_048_576, alwaysReasons: true },
	// The model `mistral-large-latest` points at today, pinned: it stays Large 4
	// when Mistral moves the alias. No `supportsEffort` on either, for GLM's
	// reason below: they take low · medium · high, and Pythia's "low" sends `none`.
	{ id: "mistral-large-4",         provider: "mistral", abbreviation: "Mistral Large 4",   contextWindow: 1_048_576, alwaysReasons: true },
	{ id: "mistral-medium-latest",   provider: "mistral", abbreviation: "Mistral Medium",    contextWindow: 262_144, supportsEffort: true, hidden: true },
	{ id: "mistral-small-latest",    provider: "mistral", abbreviation: "Mistral Small",     contextWindow: 262_144, supportsEffort: true },
	{ id: "codestral-latest",        provider: "mistral", abbreviation: "Codestral",         contextWindow: 256_000, hidden: true },
	{ id: "magistral-medium-latest", provider: "mistral", abbreviation: "Magistral Medium",  contextWindow: 262_144, isMistralReasoning: true, hidden: true },
	{ id: "magistral-small-latest",  provider: "mistral", abbreviation: "Magistral Small",   contextWindow: 128_000, isMistralReasoning: true },
	// GLM-5.3 reasons and takes an effort parameter, but NEITHER flag fits it, and
	// both would be wrong on the wire (issue #194):
	//   `supportsEffort` would send `reasoning_effort: "none"` for Pythia's "low"
	//   (mistralReasoningEffort), and upstream this model accepts only
	//   low · high · max — `none` is a 400.
	//   `isMistralReasoning` would report temperature as unsupported, and upstream
	//   it takes temperature.
	// With neither, temperature works, no effort knob is offered, and nothing
	// unsupported can reach the wire — which is what that function exists for.
	{ id: "zai-glm-5-3",             provider: "mistral", abbreviation: "GLM-5.3",           contextWindow: 1_048_576, alwaysReasons: true },
];

// ── Derived exports ───────────────────────────────────────────────────────
// Add a model to MODEL_CATALOG and all of these update automatically.

export const KNOWN_MODELS: Record<Provider, string[]> = MODEL_CATALOG
	.filter((m) => !m.hidden)
	.reduce(
		(acc, m) => { acc[m.provider].push(m.id); return acc; },
		{ anthropic: [], openai: [], mistral: [] } as Record<Provider, string[]>,
	);

export const MODEL_ABBREVIATIONS: Record<string, string> = Object.fromEntries(
	MODEL_CATALOG.map((m) => [m.id, m.abbreviation]),
);

/** Short, readable label for a model id — a curated abbreviation when known,
 *  else an auto-derived one for unknown/future ids (#13). */
export function abbreviateModel(model: string): string {
	if (MODEL_ABBREVIATIONS[model]) return MODEL_ABBREVIATIONS[model];
	return model
		.replace(/^claude-/, "")
		.replace(/^gpt-/, "GPT-")
		.replace(/-(\d)/g, " $1")
		.replace(/\b\w/g, (c) => c.toUpperCase());
}

const REASONING_SET = new Set(MODEL_CATALOG.filter((m) => m.isReasoning).map((m) => m.id));

export function isReasoningModel(model: string): boolean {
	return REASONING_SET.has(model);
}

const NO_TEMPERATURE_SET = new Set(MODEL_CATALOG.filter((m) => m.noTemperature).map((m) => m.id));

export function supportsTemperature(model: string): boolean {
	return !NO_TEMPERATURE_SET.has(model);
}

const SPECIALIST_SET = new Set(MODEL_CATALOG.filter((m) => m.specialist).map((m) => m.id));

export function isSpecialistModel(model: string): boolean {
	return SPECIALIST_SET.has(model);
}

const EFFORT_SET = new Set(MODEL_CATALOG.filter((m) => m.supportsEffort).map((m) => m.id));

export function supportsEffort(model: string): boolean {
	return EFFORT_SET.has(model);
}

const MISTRAL_REASONING_SET = new Set(MODEL_CATALOG.filter((m) => m.isMistralReasoning).map((m) => m.id));

export function isMistralReasoningModel(model: string): boolean {
	return MISTRAL_REASONING_SET.has(model) || model.startsWith("magistral-");
}

const ALWAYS_REASONS_SET = new Set(MODEL_CATALOG.filter((m) => m.alwaysReasons).map((m) => m.id));

/** Hidden reasoning is paid from this model's max-tokens: the one rule for the
 *  larger default budget, the low-limit warning and the picker's tag (ADR-162). */
export function isThinkingModel(model: string): boolean {
	return isReasoningModel(model) || isMistralReasoningModel(model) || ALWAYS_REASONS_SET.has(model);
}

/**
 * What Mistral is actually sent for an effort level (engineering-review #303).
 * The API takes `reasoning_effort` only on its adjustable-reasoning models, and
 * there only `none` or `high`; Magistral always reasons and takes none. Pythia's
 * three levels fold onto the two: `low` means "don't think", `medium` and
 * `high` mean "think". Every other model gets nothing, so an unsupported value
 * can never reach the wire.
 */
export function mistralReasoningEffort(model: string, level: EffortLevel | undefined): "none" | "high" | undefined {
	if (level === undefined || !supportsEffort(model)) return undefined;
	return level === "low" ? "none" : "high";
}

const CONTEXT_WINDOW_MAP = new Map(MODEL_CATALOG.map((m) => [m.id, m.contextWindow]));

export function getContextWindow(model: string): number {
	return CONTEXT_WINDOW_MAP.get(model) ?? DEFAULT_CONTEXT_WINDOW;
}

/**
 * Which sampling parameters a provider/model pair accepts. One rule, because
 * the settings tab and the conversation modal each carried a copy of this
 * switch, and a model added to one was a silent 400 in the other.
 */
export function parameterSupport(provider: Provider, model: string): { temperature: boolean; effort: boolean } {
	switch (provider) {
		case "anthropic":
			return { temperature: supportsTemperature(model), effort: supportsEffort(model) };
		case "openai":
			return { temperature: !isReasoningModel(model), effort: isReasoningModel(model) };
		case "mistral":
			return { temperature: !isMistralReasoningModel(model), effort: supportsEffort(model) };
		default: {
			const exhaustiveCheck: never = provider;
			throw new Error(`Unknown provider: ${String(exhaustiveCheck)}`);
		}
	}
}

export function resolveDefaultModelForProvider(provider: Provider, settings: PythiaSettings): string {
	switch (provider) {
		case "anthropic":
			return settings.defaultAnthropicModel;
		case "openai":
			return settings.defaultOpenAIModel;
		case "mistral":
			return settings.defaultMistralModel;
		default: {
			const exhaustiveCheck: never = provider;
			throw new Error(`Unknown provider: ${String(exhaustiveCheck)}`);
		}
	}
}
