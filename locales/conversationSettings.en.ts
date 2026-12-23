// Conversation settings, drawn over the chat (ADR-262). Merged into the table by
// `en.ts`; `conversationSettings.de.ts` must name the same keys.

const conversationSettingsEn = {
	convSettingsTitle: "Conversation settings",
	convSettingsClose: "Close without saving",
	convSettingsUnsaved: "Not saved yet. Tap Save to keep your changes, or the arrow to discard them.",
	providerLabel:     "Provider",
	providerDesc:      "Which service answers this conversation from the next message on. Switching resets the model to the new provider's default. Earlier messages stay and go to the new model as history.",
	modelLabel:        "Model",
	modelDesc:         "The model that answers from the next message on; earlier answers are unchanged. Larger models answer more thoroughly but more slowly and at a higher cost per message; smaller ones faster and cheaper. Reasoning models think before answering and need a higher token limit.",
	convTemperatureLabel: "Temperature",
	convTemperatureDesc:  "How far the model strays from the most likely wording. Low (0–0.3): factual and repeatable — the same question gives nearly the same answer; good for summaries, facts, code. High (0.7–1): more varied and creative, but less predictable; good for brainstorming and drafts. Has no effect on length or cost.",
	convMaxTokensLabel:   "Max tokens",
	convMaxTokensDesc:    "Upper bound on the length of a single answer (roughly 3–4 characters per token; 4,000 tokens ≈ 5–6 pages of text). An answer that reaches the limit stops mid-sentence. Higher: long texts and notes arrive complete — you only pay for what is actually written. Lower: caps sprawling answers and the cost per message. On reasoning models the thinking counts too — too low a limit there gives a truncated or empty answer. Empty: the model's default.",
	convEffortLabel:   "Effort",
	convEffortDesc:    "How much the model thinks before it answers. Low: fastest and cheapest — for simple questions and rewording. High: more thorough on analysis, planning and multi-step tasks, but noticeably slower and dearer; the thinking counts against the token limit. Default follows the plugin setting. Only applies to models that support effort.",
};

export default conversationSettingsEn;
