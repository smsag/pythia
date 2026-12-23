import type { Conversation, Provider, TokenUsage, StreamFinish } from "../models/types";
import type { LLMProvider, ToolCallHandler } from "./LLMProvider";
import { describeErrorForLog } from "./redact";
import type { AnthropicService } from "./AnthropicService";
import type { OpenAIProvider } from "./OpenAIProvider";
import type { MistralService } from "./MistralService";
import type { PythiaSettings } from "../settings";
import type { TranslatedDefinition } from "./glossaryReply";

export class LLMRouter {
	private providers: Record<Provider, LLMProvider>;

	/** Optional vault-RAG hook (ADR-116). When set, it is consulted before each
	 *  streamed turn to auto-retrieve relevant vault notes, which are merged into
	 *  the attached-notes list. The hook owns its own gating (returns [] when the
	 *  feature is off) so the router stays provider- and settings-agnostic. */
	private vaultRetriever?: (
		conversation: Conversation,
		query: string,
		exclude: string[]
	) => Promise<string[]>;

	constructor(
		anthropic: AnthropicService,
		openai: OpenAIProvider,
		mistral: MistralService
	) {
		this.providers = { anthropic, openai, mistral };
	}

	/** Install (or clear) the vault-RAG retrieval hook. */
	setVaultRetriever(
		fn?: (conversation: Conversation, query: string, exclude: string[]) => Promise<string[]>
	): void {
		this.vaultRetriever = fn;
	}

	private get(conversation: Conversation): LLMProvider {
		// Legacy conversations without a provider field default to anthropic
		return this.byProvider(conversation.provider);
	}

	/** Resolve a provider instance, defaulting a missing/legacy provider to
	 *  anthropic. Legacy conversations predate the `provider` field, so a raw
	 *  `this.providers[undefined]` would be undefined and throw at the call site
	 *  (the failure was previously only swallowed by callers' catch blocks). */
	private byProvider(provider: Provider | undefined): LLMProvider {
		// `??` alone still lets an unknown string from a hand-edited data.json
		// reach `this.providers[x]` and return undefined.
		return this.providers[provider ?? "anthropic"] ?? this.providers.anthropic;
	}

	updateSettings(settings: PythiaSettings): void {
		for (const p of Object.values(this.providers)) p.updateSettings(settings);
	}

	updateApiKey(provider: Provider, key: string): void {
		this.byProvider(provider).updateApiKey(key);
	}

	abort(): void {
		for (const p of Object.values(this.providers)) p.abort();
	}

	async streamMessage(
		conversation: Conversation,
		newMessage: string,
		attachedNotes: string[],
		onToken: (text: string) => void,
		onComplete: (fullText: string, tokenUsage?: TokenUsage, finish?: StreamFinish) => void,
		onError: (error: Error) => void,
		onToolCall?: ToolCallHandler,
		onNotesSent?: (paths: string[]) => void
	): Promise<void> {
		// Vault-RAG augmentation (ADR-116): fail-open — a retrieval error must never
		// block the turn, so fall back to just the manually-attached notes.
		let notes = attachedNotes;
		// Which paths RAG added, so the provider can give them their own budget and
		// keep the attach-a-note warnings off them (ADR-183).
		let autoNotes: ReadonlySet<string> = new Set<string>();
		if (this.vaultRetriever) {
			try {
				const extra = await this.vaultRetriever(conversation, newMessage, attachedNotes);
				if (extra.length > 0) {
					const seen = new Set(attachedNotes);
					const added = extra.filter((p) => !seen.has(p));
					notes = [...attachedNotes, ...added];
					autoNotes = new Set(added);
				}
			} catch (e) {
				// Fail-open is the rule; silence is not (ADR-159): a report can quote this.
				console.warn("[Pythia] vault context lookup failed; sending with the attached notes only:", describeErrorForLog(e));
				notes = attachedNotes;
			}
		}
		return this.get(conversation).streamMessage(
			conversation,
			newMessage,
			notes,
			onToken,
			onComplete,
			onError,
			onToolCall,
			autoNotes,
			onNotesSent
		);
	}

	generateSummary(conversation: Conversation): Promise<string> {
		return this.get(conversation).generateSummary(conversation);
	}

	generateSummaryWithTitle(conversation: Conversation): Promise<{ title: string; summary: string }> {
		return this.get(conversation).generateSummaryWithTitle(conversation);
	}

	generateFavoritesSummary(conversation: Conversation): Promise<string> {
		return this.get(conversation).generateFavoritesSummary(conversation);
	}

	defineTerm(
		term: string,
		passage: string,
		provider?: Provider,
		conversation?: Conversation,
		senseHint?: string,
	): Promise<string> {
		return this.byProvider(provider).defineTerm(term, passage, conversation, senseHint);
	}

	/** Runs on the conversation's own provider: it is that conversation being read. */
	summarizeTermDiscussion(term: string, definition: string, conversation: Conversation): Promise<string> {
		return this.byProvider(conversation.provider).summarizeTermDiscussion(term, definition, conversation);
	}

	describePerson(name: string, passage: string, provider?: Provider, conversation?: Conversation): Promise<string> {
		return this.byProvider(provider).describePerson(name, passage, conversation);
	}

	translateDefinition(
		definition: string,
		language: string,
		term?: string,
		provider?: Provider
	): Promise<TranslatedDefinition> {
		return this.byProvider(provider).translateDefinition(definition, language, term);
	}

	/** Which model `defineTerm` will actually use, so a stored definition can
	 *  record its real author instead of the default chat model (ADR-144). */
	fastModelFor(provider?: Provider): string {
		return this.byProvider(provider).fastModel;
	}

	generateChapterName(content: string, provider: Provider, conversation?: Conversation): Promise<string> {
		return this.byProvider(provider).generateChapterName(content, conversation);
	}

	generateChapterSummary(question: string, answer: string, provider: Provider, conversation?: Conversation): Promise<string> {
		return this.byProvider(provider).generateChapterSummary(question, answer, conversation);
	}

	generateConversationTitle(
		userMessage: string,
		assistantMessage: string,
		provider: Provider,
		conversation?: Conversation
	): Promise<string> {
		return this.byProvider(provider).generateConversationTitle(userMessage, assistantMessage, conversation);
	}

	retitleConversation(conversation: Conversation): Promise<string> {
		return this.byProvider(conversation.provider).retitleConversation(conversation);
	}

	summarizeNotes(content: string, provider: Provider, conversation?: Conversation): Promise<string> {
		return this.byProvider(provider).summarizeNotes(content, conversation);
	}

	optimizePrompt(systemPrompt: string, userMessage: string, provider: Provider, model?: string): Promise<string> {
		return this.byProvider(provider).optimizePrompt(systemPrompt, userMessage, model);
	}
}
