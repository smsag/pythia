import { CHART_BLOCK_LANG } from "./services/chartSpec";
import { forgetChartViews, renderChartCard } from "./ui/chart/card";
import { Menu, Notice, Plugin, TFile, TFolder } from "obsidian";
import { PythiaSettings, PythiaSettingTab } from "./settings";
import { t } from "./i18n";
import { debugLog } from "./services/messageUtils";
import type { Conversation, Provider, PythiaTemplate } from "./models/types";
import { getFilesInFolder, todayISO } from "./utils";
import { PythiaSidebarView, PYTHIA_VIEW_TYPE } from "./sidebar";
import { PYTHIA_ICON_ID, registerPythiaIcon } from "./ui/pluginIcon";
import { registerEditorSelectionEntries } from "./ui/editorSelectionEntries";
import { registerAblageEntries } from "./ui/ablageEntries";
import { CommandHubModal } from "./suggest/CommandHubModal";
import { TemplateSuggestModal } from "./suggest/TemplateSuggest";
import { ConversationStore } from "./services/ConversationStore";
import { AppContainer } from "./appContainer";
import type { LLMRouter } from "./services/LLMRouter";
import type { TemplateLoader } from "./services/TemplateLoader";
import type { NoteWriter } from "./services/NoteWriter";
import type { GlossaryService } from "./services/GlossaryService";
import type { ToolHandler } from "./services/ToolHandler";
import type { Ablage } from "./services/ablage";
import type { WebSearchService } from "./services/WebSearchService";
import type { PromptOptimizerService } from "./services/PromptOptimizerService";
import type { KeyKind, SecretStore } from "./services/SecretStore";
import type { PluginDataStore } from "./services/PluginDataStore";
import type { ConversationService } from "./services/ConversationService";
import type { ForkService } from "./services/ForkService";
import { loadedPythiaViews, type ViewManager } from "./services/ViewManager";
import { RELATED_RESULT_LIMIT, SchreibstubeLink } from "./services/schreibstubeLink";
import { VaultContextService } from "./services/VaultContextService";
import { registerVaultWatcher } from "./services/vaultWatcher";
import { RenameFollower } from "./services/renameFollower";
import { handleDeepLink } from "./services/deepLink";
import { SOURCE_ICONS } from "./ui/icons";
import { noticeFailure } from "./ui/failureNotice";
import { removeLeftoverEngineFiles } from "./services/leftoverEngineFiles";
import { NoteAnchorService, type PythiaApi } from "./services/NoteAnchorService";
import { chapterOf } from "./services/chapterSummary";
import type { ResumeResult } from "./services/deepLink";
import { decorateAnchorLinks, noteAnchorEditorExtension, NoteAnchorHover } from "./ui/noteAnchorMarks";
import { describeFailures, registerNoteAnchorEntries } from "./ui/noteAnchorEntries";
import { setAnswerOpener } from "./ui/sourcesRow";

export default class PythiaPlugin extends Plugin {
	override settings!: PythiaSettings;
	/** Decrypted API keys held only in memory — never written to disk as plaintext. */
	plaintextApiKey = "";
	plaintextOpenAIKey = "";
	plaintextMistralKey = "";
	plaintextSearchKey = "";

	// The composition root (ADR-103 / #122) owns the services; the plugin exposes
	// each as a getter so `plugin.llmRouter` etc. keep working with no call-site changes.
	container!: AppContainer;
	// ConversationStore is a direct field: it OWNS the conversation list and must
	// exist before AppContainer.create() runs loadPluginData (which writes to it).
	conversationStore!: ConversationStore;
	/** Vault renames into stored paths, batched and logged (ADR-218 addendum). */
	renameFollower!: RenameFollower;

	/** The ConversationStore owns the list; this is a read/write accessor (ADR-103 / #122). */
	get conversations(): Conversation[] { return this.conversationStore.getAll(); }
	set conversations(v: Conversation[]) { this.conversationStore.setAll(v); }

	get pluginDataStore(): PluginDataStore { return this.container?.pluginDataStore as PluginDataStore; }
	get secretStore(): SecretStore { return this.container?.secretStore as SecretStore; }
	get conversationService(): ConversationService { return this.container?.conversationService as ConversationService; }
	get forkService(): ForkService { return this.container?.forkService as ForkService; }
	get viewManager(): ViewManager { return this.container?.viewManager as ViewManager; }
	get llmRouter(): LLMRouter { return this.container?.llmRouter as LLMRouter; }
	get templateLoader(): TemplateLoader { return this.container?.templateLoader as TemplateLoader; }
	get noteWriter(): NoteWriter { return this.container?.noteWriter as NoteWriter; }
	get glossaryService(): GlossaryService { return this.container?.glossaryService as GlossaryService; }
	get webSearchService(): WebSearchService { return this.container?.webSearchService as WebSearchService; }
	get toolHandler(): ToolHandler { return this.container?.toolHandler as ToolHandler; }
	/** Pythia's one-item clipboard (ADR-246). */
	get ablage(): Ablage { return this.pluginDataStore.ablage; }
	get promptOptimizerService(): PromptOptimizerService { return this.container?.promptOptimizerService as PromptOptimizerService; }

	/** Pythia loads no language model of its own (ADR-224): Schreibstube runs
	 *  the one on the device. Schreibstube reads this flag, and lifts the pause
	 *  it keeps on a phone while a Pythia that still runs a model is on. */
	readonly ownsEmbeddingModel = false;

	/** Schreibstube's search by meaning, when it is there (ADR-223). */
	schreibstube!: SchreibstubeLink;

	/** The notes each turn draws from the vault, found by Schreibstube (ADR-224). */
	vaultContext!: VaultContextService;

	/** Note anchors: the links from notes into conversations (ADR-249). */
	noteAnchors!: NoteAnchorService;

	/** What a print or export plugin reads (ADR-249): feature-detected by
	 *  `version`, exactly as Pythia reads Schreibstube's `api`. Null until loaded. */
	api: PythiaApi | null = null;

	/** Vault paths auto-retrieved for `conversationId` on its most recent turn. */
	getAutoContext(conversationId: string): string[] { return this.vaultContext.getAutoContext(conversationId); }

	/** Conversations semantically related to `sourceId`, most-similar first
	 *  (ADR-109) — answered by Schreibstube, or not at all (ADR-224). */
	getRelatedConversations(sourceId: string, signal?: AbortSignal): Promise<{ id: string; score: number }[]> {
		return this.schreibstube.related(sourceId, RELATED_RESULT_LIMIT, signal);
	}

	/** Ids of conversations that answer `text` by meaning, or null when
	 *  Schreibstube is not there to ask — the search then stays with titles. */
	searchConversationsByMeaning(text: string, limit: number, signal?: AbortSignal): Promise<string[]> | null {
		if (!this.schreibstube.available()) return null;
		return this.schreibstube.searchConversations(text, limit, signal);
	}

	override async onload(): Promise<void> {
		// ConversationStore owns the conversation list and must exist before
		// AppContainer.create() runs loadPluginData (which writes conversations
		// through the plugin.conversations accessor → the store). The container
		// then loads data and constructs every remaining service in order.
		this.conversationStore = new ConversationStore(this);
		this.container = await AppContainer.create(this);
		this.schreibstube = new SchreibstubeLink({
			app: this.app,
			conversations: () => this.conversations,
			onConversationsChanged: (cb) => this.conversationStore.onChange(cb),
			openConversation: (id) => {
				const conv = this.conversationStore.getById(id);
				if (!conv) return;
				void this.activateView().then((view) => view.setActiveConversation(conv));
			},
			log: (message, data) => debugLog(this.settings, message, data),
		});

		this.vaultContext = new VaultContextService(this.app, () => this.settings, this.schreibstube);
		// Let the router draw relevant vault notes into each turn (fail-open:
		// without Schreibstube a turn simply goes out with what was attached).
		this.llmRouter.setVaultRetriever((conv, query, exclude) =>
			this.vaultContext.getRelevantNotes(conv, query, exclude)
		);

		this.noteAnchors = new NoteAnchorService({
			app: this.app,
			conversations: () => this.conversations,
			getById: (id) => this.conversationStore.getById(id),
			save: (conv) => this.conversationStore.save(conv),
			llm: () => this.llmRouter,
			settings: () => this.settings,
			notice: (message) => new Notice(message),
			log: (message, data) => debugLog(this.settings, message, data),
		});
		this.api = this.noteAnchors.api();
		// A saved conversation that cites its own answers links them (ADR-250).
		this.noteWriter.onAnswersLinked = (path) => void this.noteAnchors.recordFromPath(path);

		// Before the view is registered: a leaf restored from workspace.json asks
		// for its icon during layout-ready, and the ribbon and commands name it.
		registerPythiaIcon();

		this.registerView(
			PYTHIA_VIEW_TYPE,
			(leaf) => new PythiaSidebarView(leaf, this)
		);

		// A chart draws wherever markdown renders, not only inside the panel
		// (ADR-210): the answer on both its render paths, a conversation saved or
		// archived as a note, and Reading view of any note the block is pasted
		// into — which is what makes "copy the source block" worth offering.
		// Wiring only; what to draw lives in ui/chart/card.ts (ADR-205).
		this.registerMarkdownCodeBlockProcessor(
			CHART_BLOCK_LANG,
			(src, el, ctx) => renderChartCard(src, el, ctx.sourcePath)
		);

		// A note anchor — a Pythia chapter link in any note — is painted and
		// previewed wherever the note is read (ADR-249). Wiring only; the rules
		// live in services/noteAnchors.ts and ui/noteAnchorMarks.ts.
		this.registerMarkdownPostProcessor((el) => decorateAnchorLinks(el));
		this.registerEditorExtension(noteAnchorEditorExtension);
		const anchorHover = new NoteAnchorHover({
			summary: (ref) => this.noteAnchors.summary(ref),
			status: (ref) => this.noteAnchors.status(ref),
			messageCount: (ref) => this.conversationStore.getById(ref.id)?.messages.length ?? null,
			refresh: async (ref) => {
				const result = await this.noteAnchors.refresh([ref], { onProgress: () => {} });
				if (result.failed.length > 0) new Notice(describeFailures(result));
			},
			open: async (ref) => {
				const found = await this.openConversationAt(ref.id, ref.msg);
				if (found === "no-message") new Notice(t("chapterNotFound"));
				else if (found === "no-conversation") new Notice(t("convNotFound", { id: ref.id }));
			},
		});
		this.registerDomEvent(document, "mouseover", (e) => anchorHover.onMouseOver(e));
		// An answer citation's chip jumps to that answer in the view showing it (ADR-250).
		setAnswerOpener((id) => {
			const view = loadedPythiaViews(this.app.workspace).find((v) => {
				const conv = v.getActiveConversation();
				return !!conv && !!chapterOf(conv, id);
			});
			view?.scrollToMessage(id);
			return !!view;
		});
		this.register(() => setAnswerOpener(null));

		// One pending flush at a time (the follower batches), cleared on unload.
		let renameTimer: number | null = null;
		this.register(() => { if (renameTimer !== null) window.clearTimeout(renameTimer); });
		this.renameFollower = new RenameFollower({
			conversations: () => this.conversations,
			conversationsChanged: (ids) => this.conversationStore.markChanged(ids),
			settings: () => this.settings,
			settingsChanged: () => {
				void this.saveSettings();
				this.glossaryService?.invalidate();
			},
			exists: (path) => this.app.vault.getAbstractFileByPath(path) !== null,
			renameLog: () => this.pluginDataStore.renameLog,
			defer: (fn) => { renameTimer = window.setTimeout(fn, 0); },
			now: () => new Date().toISOString(),
			debug: (message) => debugLog(this.settings, message),
		});

		this.app.workspace.onLayoutReady(() => {
			this.viewManager.initLeaf();
			// The vault's files are known now, which the replay's guard reads.
			this.renameFollower.replay();
			// Off the startup path: nothing waits for it, and a file left over
			// is only disk space until the next start (ADR-237).
			const dir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
			removeLeftoverEngineFiles(this.app.vault.adapter, dir, (m) => debugLog(this.settings, m)).catch(
				(e) => debugLog(this.settings, "could not list the plugin folder for old index files", e)
			);
		});

		// Watch data.json for external changes (iCloud/Obsidian Sync delivering
		// updates from another device while this instance is running).
		// When detected, reload from disk and refresh the sidebar.
		this.pluginDataStore.watchDataJson();

		this.addRibbonIcon(PYTHIA_ICON_ID, "Pythia", () => this.activateView());
		this.addSettingTab(new PythiaSettingTab(this.app, this));

		this.addCommand({
			id: "open-in-sidebar",
			name: t("cmdOpenInSidebar"),
			icon: PYTHIA_ICON_ID,
			callback: () => this.viewManager.openInSidebar().catch((err) => noticeFailure("open in sidebar", err)),
		});

		this.addCommand({
			id: "new-conversation",
			name: t("cmdNewConversation"),
			icon: PYTHIA_ICON_ID,
			callback: () => this.cmdNewConversation(),
		});

		this.addCommand({
			id: "resume-conversation",
			name: t("cmdResumeConversation"),
			icon: PYTHIA_ICON_ID,
			callback: () => this.conversationService.cmdResumeConversation(),
		});

		this.addCommand({
			id: "hub",
			name: t("cmdHub"),
			icon: PYTHIA_ICON_ID,
			callback: () => new CommandHubModal(this.app, [
				{
					label: t("cmdNewConversationFromTemplate"),
					desc:   t("cmdNewConversationFromTemplateDesc"),
					action: () => this.conversationService.cmdNewConversationFromTemplate(),
				},
				{
					label: t("cmdNewConversationWithCurrentNote"),
					desc:   t("cmdNewConversationWithCurrentNoteDesc"),
					action: () => this.conversationService.cmdNewConversationWithCurrentNote(),
				},
				{
					label: t("cmdNewConversationFromClipboard"),
					desc:   t("cmdNewConversationFromClipboardDesc"),
					action: () => this.conversationService.cmdNewConversationFromClipboard(),
				},
				{
					label: t("cmdNewConversationFromPrompt"),
					desc:   t("cmdNewConversationFromPromptDesc"),
					action: () => this.promptOptimizerService.run(),
				},
				{
					label: t("cmdBrowseConversations"),
					desc:   t("cmdBrowseConversationsDesc"),
					action: () => this.conversationService.cmdBrowseConversations(),
				},
				{
					label: t("cmdBrowseFavorites"),
					desc:   t("cmdBrowseFavoritesDesc"),
					action: () => this.conversationService.cmdBrowseFavorites(),
				},
				{
					label: t("cmdSummarizeFavorites"),
					desc:   t("cmdSummarizeFavoritesDesc"),
					action: () => this.conversationService.cmdSummarizeFavorites(),
				},
				{
					label: t("cmdForkFromFavorites"),
					desc:   t("cmdForkFromFavoritesDesc"),
					action: () => this.conversationService.cmdForkFromFavoritesOfActive(),
				},
				{
					label: t("cmdReloadConversations"),
					desc:   t("cmdReloadConversationsDesc"),
					action: () => this.pluginDataStore.reloadFromDisk(),
				},
			]).open(),
		});

		// No toolbar tap needed: a hotkey favorites the text selected in an answer,
		// by the toolbar's own rule, or removes the tapped highlight (ADR-235).
		this.addCommand({
			id: "favorite-selection",
			name: t("cmdFavoriteSelection"),
			icon: SOURCE_ICONS.favorites,
			checkCallback: (checking) => {
				const view = loadedPythiaViews(this.app.workspace).find((v) => v.canFavoriteSelection());
				if (!view) return false;
				if (!checking) void view.favoriteSelection();
				return true;
			},
		});

		this.addCommand({
			id: "summarize-favorites",
			name: t("cmdSummarizeFavorites"),
			icon: SOURCE_ICONS.favorites,
			callback: () => this.conversationService.cmdSummarizeFavorites(),
		});

		this.addCommand({
			id: "fork-from-favorites",
			name: t("cmdForkFromFavorites"),
			icon: "git-branch",
			callback: () => this.conversationService.cmdForkFromFavoritesOfActive(),
		});

		this.addCommand({
			id: "toggle-vault-context",
			name: t("cmdToggleVaultContext"),
			icon: SOURCE_ICONS.auto,
			callback: async () => {
				this.settings.vaultContextEnabled = !this.settings.vaultContextEnabled;
				await this.saveSettings();
				new Notice(this.settings.vaultContextEnabled ? t("vaultContextDefaultOn") : t("vaultContextDefaultOff"));
			},
		});

		// The glossary and the paths stored in conversations follow the vault.
		registerVaultWatcher(this, {
			invalidateGlossary: (path) => {
				if (this.glossaryService?.isGlossaryNote(path)) this.glossaryService.invalidate();
			},
			followRename: (oldPath, newPath) => this.renameFollower.queue(oldPath, newPath),
			forgetPath: (path) => void this.noteAnchors.forget(path),
		});

		registerEditorSelectionEntries(this);
		registerAblageEntries(this);
		registerNoteAnchorEntries(this);
		this.registerEvent(
			this.app.workspace.on("file-menu", (menu: Menu, file) => {
				if (file instanceof TFile) {
					menu.addItem((item) => {
						item
							.setTitle(t("chatAboutNote"))
							.setSection("open")
							.setIcon(PYTHIA_ICON_ID)
							.onClick(async () => {
								const conv = await this.createConversation({
									name: `${file.basename} ${todayISO()}`,
								});
								const view = await this.activateView();
								await view.setActiveConversation(conv);
								view.attachNoteToInput(file.path);
							});
					});
				} else if (file instanceof TFolder) {
					menu.addItem((item) => {
						item
							.setTitle(t("chatAboutFolder"))
							.setSection("open")
							.setIcon(PYTHIA_ICON_ID)
							.onClick(async () => {
								const files = getFilesInFolder(file);
								if (files.length === 0) {
									new Notice(t("noMarkdownInFolder"));
									return;
								}
								const conv = await this.createConversation({
									name: `${file.name} ${todayISO()}`,
								});
								const view = await this.activateView();
								await view.setActiveConversation(conv);
								for (const f of files) view.attachNoteToInput(f.path);
							});
					});
				}
			})
		);

		// obsidian://pythia — routing and validation live in `services/deepLink.ts`;
		// this is the Obsidian half. `handleDeepLink` never rejects, which matters
		// because Obsidian does not await an async protocol handler.
		this.registerObsidianProtocolHandler("pythia", (params) => void handleDeepLink(params, {
			// A link can be what launched Obsidian: act only once the workspace
			// exists, or the view opens into a layout about to be replaced (ADR-241).
			ready: () => new Promise<void>((resolve) => this.app.workspace.onLayoutReady(resolve)),
			open: async () => void (await this.activateView()),
			create: async (text) => {
				const conv = await this.createConversation({ name: `Conversation ${todayISO()}` });
				const view = await this.activateView();
				await view.setActiveConversation(conv);
				// Prefilled, never sent — same reason as inject below.
				if (text) view.prefillInput(text);
			},
			resume: (id, messageId) => this.openConversationAt(id, messageId),
			template: async (name) => {
				const tpl = (await this.templateLoader.loadTemplates()).find((x) => x.name === name);
				if (!tpl) return false;
				const conv = await this.createConversationFromTemplate(tpl);
				await (await this.activateView()).setActiveConversation(conv);
				return true;
			},
			inject: async (text) => {
				const templates = await this.templateLoader.loadTemplates();
				if (templates.length === 0) return false;
				await this.activateView();
				new TemplateSuggestModal(this.app, templates, async (tpl) => {
					const conv = await this.createConversationFromTemplate(tpl);
					const view = await this.activateView();
					await view.setActiveConversation(conv);
					// Prefilled, never sent: the link can come from any web page or
					// email, and a sent message is "the user's own words" — it arms
					// auto-search and admits its links to read_url (WebReadScope).
					// The user reads it and presses Send.
					view.prefillInput(text);
				}).open();
				return true;
			},
			templatesFolder: () => this.settings.templatesFolder,
			notice: (message) => new Notice(message),
		}));
	}

	override async onunload(): Promise<void> {
		// Flush any pending debounced save so the last conversation state
		// is written to disk before the plugin unloads.
		await this.conversationStore?.flush();
		// A typed setting still inside its debounce window, and renames queued in
		// the last tick (their timer is cleared on unload), would otherwise be lost.
		this.pluginDataStore?.flushSettingsSave();
		this.renameFollower?.flush();
		this.llmRouter?.abort();
		this.schreibstube?.dispose();
		forgetChartViews();
	}

	// ── Facades delegating to the extracted services (ADR-103 / #121) ──────────
	// Public API kept stable for settings.ts, the sidebar controllers,
	// ConversationStore, PromptOptimizerService, and tests.

	setKey(kind: KeyKind, secretName: string): Promise<void> { return this.secretStore.setKey(kind, secretName); }
	hasApiKeyFor(provider: Provider): boolean { return this.secretStore.hasApiKeyFor(provider); }

	saveSettings(): Promise<void> { return this.pluginDataStore.saveSettings(); }
	/** Debounced settings save for typed fields; see PluginDataStore. */
	saveSettingsSoon(): void { this.pluginDataStore.saveSettingsSoon(); }
	/** The settings tab closed: persist the last typed value, and repaint the header,
	 *  which shows the global effort and language defaults resolved (ADR-165). */
	onSettingsTabClosed(): void {
		this.pluginDataStore.flushSettingsSave();
		this.viewManager.getSidebarView()?.refreshInstructions();
	}
	saveConversations(): Promise<void> { return this.pluginDataStore.saveConversations(); }
	/** Archive one conversation; false = not written, so do not delete it (ADR-173). */
	archiveConversation(conv: Conversation): Promise<boolean> { return this.conversationService.archiveConversation(conv); }
	/** How many conversations a lower history limit would delete (ADR-171). */
	pendingEvictionCount(cap: number): number { return this.pluginDataStore.pendingEvictionCount(cap); }

	activateView(): Promise<PythiaSidebarView> { return this.viewManager.activateView(); }
	/** The view showing this conversation, else activateView (ADR-255 review). */
	viewShowing(convId: string): Promise<PythiaSidebarView> { return this.viewManager.viewShowing(convId); }
	/** The view a command about "this conversation" acts on: the focused one first. */
	commandView(): Promise<PythiaSidebarView> { return this.viewManager.commandView(); }

	/** Open a conversation — at the chapter `messageId` names, when given and
	 *  still there (ADR-249). The deep link and the anchor card both come here. */
	async openConversationAt(id: string, messageId?: string): Promise<ResumeResult> {
		const conv = this.conversationStore.getById(id);
		if (!conv) return "no-conversation";
		const view = await this.activateView();
		await view.setActiveConversation(conv, true, "top");
		if (!messageId) { view.uncoverChat(); return "ok"; }
		if (!chapterOf(conv, messageId)) return "no-message";
		view.scrollToMessage(messageId);
		return "ok";
	}

	createConversation(opts: Parameters<ConversationService["createConversation"]>[0]): Promise<Conversation> {
		return this.conversationService.createConversation(opts);
	}
	createConversationFromTemplate(tpl: PythiaTemplate, contextNotes?: string[], outputFolder?: string): Promise<Conversation> {
		return this.conversationService.createConversationFromTemplate(tpl, contextNotes, outputFolder);
	}
	renameConversation(conv: Conversation, newName: string): Promise<void> {
		return this.conversationService.renameConversation(conv, newName);
	}

	renameConversationFile(conv: Conversation): Promise<void> {
		return this.conversationService.renameConversationFile(conv);
	}
	cmdNewConversation(): Promise<void> {
		return this.conversationService.cmdNewConversation();
	}
	cmdForkConversation(sourceConvId: string, selectedText: string, forkedFromMessageId?: string, forkedFromOccurrenceIndex?: number): Promise<void> {
		return this.forkService.cmdForkConversation(sourceConvId, selectedText, forkedFromMessageId, forkedFromOccurrenceIndex);
	}
	cmdForkFromFavorites(sourceConvId: string): Promise<Conversation | null> {
		return this.forkService.cmdForkFromFavorites(sourceConvId);
	}
	updateForkedFavorites(forkId: string): Promise<boolean> {
		return this.forkService.updateForkedFavorites(forkId);
	}
	setForkedFavoritesSent(forkId: string, sent: boolean): Promise<void> {
		return this.forkService.setForkedFavoritesSent(forkId, sent);
	}
	cmdMergeConversation(convId: string, selectedText: string, messageId: string, occurrenceIndex?: number): Promise<void> {
		return this.conversationService.cmdMergeConversation(convId, selectedText, messageId, occurrenceIndex);
	}
}
