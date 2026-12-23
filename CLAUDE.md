# Pythia — Claude Code Instructions

Pythia is an Obsidian sidebar plugin providing a RAG-powered chat interface for querying notes with an LLM. It runs no language model of its own: which notes answer a turn, and which conversations are related, come from Schreibstube's search by meaning through its API (ADR-223/224).

See `agents.md` for agent workflow conventions (commit style, task decomposition, naming, tool use).

---

## Repository structure

```
/
  main.ts                     ← plugin entry point: onload() wiring, view/ribbon/command/file-menu registration, thin facades. Holds NO rules — a branch, guard or cache rule goes behind a host seam in services/ (ADR-205)
  sidebar.ts                  ← PythiaSidebarView (ItemView), all UI construction
  settings.ts                 ← the settings tab SHELL (ADR-209): the section order, the numeric flush on close, nothing else. A `new Setting(` here fails a test
  styles.css                  ← all plugin CSS
  models/
    types.ts                  ← shared TypeScript interfaces (Conversation, Message, …)
    settings.ts               ← PythiaSettings interface + DEFAULT_SETTINGS (no Obsidian dependency)
    modelPricing.ts           ← USD list prices per model (GENERATED from models.dev) + PRICING_AS_OF; estimateCost / costSnapshot / messageCost / formatCost / conversationCost (ADR-163)
  services/
    AnthropicService.ts       ← Anthropic streaming + utility calls
    OpenAIProvider.ts         ← OpenAI streaming + utility calls
    BaseProvider.ts           ← abstract base: shared fields, lifecycle, all generate* utility methods
    messageUtils.ts           ← shared: parseTitleAndSummary, normalizeMessages, token estimation, output-language resolution + the three prompt shapes (ADR-148), formatDate/formatClockTime (the only UI date + time formatters — ADR-139)
    pathUtils.ts              ← noteBasename, safeNoteName, normalizeVaultPath, yamlString — the only file-name/path/YAML helpers (ADR-159)
    tokenMatch.ts             ← pure: matchStrength — the ONE token-matching rule (exact · prefix · infix · reverse) (ADR-168)
    conversationFinder.ts     ← pure: searchTitles (every typed word in the title, via matchStrength), meaningQuery, meaningOnly — the search box (ADR-223)
    conversationSearch.ts     ← pure: bestMatchSnippet + the lazily built snippetLines cache — why a row is in the results (ADR-106/170/223)
    leftoverEngineFiles.ts    ← isLeftoverEngineFile + removeLeftoverEngineFiles: the index, journal and Worker files the removed engine left in the plugin folder, removed at layout-ready — never the model in Cache Storage, which Schreibstube shares (ADR-237)
    schreibstubeLink.ts       ← the ONE reader of app.plugins: readSchreibstubeApi (feature-detected API v2), toSourceItem, RELATED_RESULT_LIMIT, SchreibstubeLink (registers source `pythia` with kind, labels, icon, open/link and changes(cursor) via sourceChanges, newest MAX_SOURCE_ITEMS; a refused registration not retried per API object; status() and schreibstubeState for the settings row; consent(); asks search/searchNotes/related for `sources: ["pythia"]` and reads `item`, every question through one `QuestionGate`; answers [] on any failure) (ADR-223/224/251/257)
    questionGate.ts           ← pure: QuestionGate — ONE question to Schreibstube at a time, across every caller; a newer conversation search replaces one waiting; an aborted one never runs; a 30 s deadline frees the slot; never rejects (ADR-257)
    LLMRouter.ts              ← dispatches calls to the active provider
    LLMProvider.ts            ← provider interface
    ConversationStore.ts      ← in-memory store + debounced persistence
    ForkService.ts            ← forks: cmdForkConversation (a passage) · cmdForkFromFavorites · updateForkedFavorites (the pill's ↻) · setForkedFavoritesSent (× / +), through one createForkOf — a fork complete in its first write (ADR-255)
    favoritesFork.ts          ← pure: favoritesFingerprint + favoritesSummaryStale (the ONE outdated rule for a favorites summary), favoritesSeed (the snapshot), seedState (current · outdated · orphaned), forkKind (the ONE "fork from favorites?" rule), needsFreshSummaryToFork (the fork's stricter rule), seedSourceId (where a snapshot came from), sanitizeForkedFavorites (ADR-255)
    ContextBuilder.ts         ← builds system prompt, attaches vault notes
    sendPreview.ts            ← previewSystemPrompt: the ONE preview of the system prompt (context box estimate + What Pythia sends) · sendFullHistory (ADR-231/232)
    NoteWriter.ts             ← vault write operations
    ViewManager.ts            ← leaf lifecycle + loadedPythiaViews: the ONE way to reach Pythia views — a deferred leaf (Obsidian ≥1.7.2) holds a placeholder, never cast `leaf.view` (#342)
    vaultWatcher.ts           ← registerVaultWatcher — the vault listeners: an edit, a frontmatter re-parse or a delete of a note invalidates the glossary cache, a rename is followed at once (ADR-136/218/224). No batching: the index it used to feed is Schreibstube's now
    vaultContext.ts           ← pure: retrievalQuery (the message plus 200 chars of the previous answer) · isIndexingOptedOut (`pythia: false`, explicit only) · isPathInScope · contextScope (include = vaultContextFolders, skip = conversations + scratch) — ADR-183/224
    VaultContextService.ts    ← getRelevantNotes: asks SchreibstubeLink.searchNotes for 3 × vaultContextMaxNotes, keeps what the scope and the opt-out allow; getAutoContext for the reference row; available() (ADR-224)
    deepLink.ts               ← pure: handleDeepLink — the obsidian://pythia grammar, its messages, and the catch that stops an error being swallowed by the platform (ADR-205); the `new` flag, linkText (≤ 4000 chars, hidden characters removed, prefilled never sent) and host.ready() before any action (ADR-241)
    ToolHandler.ts            ← tool definitions (create_note, rewrite_note, prepend_note) + execution
    chartSpec.ts              ← pure: the chart contract and its ONE validator — parseChartSpec (both doors), formatChartBlock, parseChartBlock, acceptChartCall, spliceChartBlocks (ADR-210)
    comparison.ts             ← pure: model comparison on the last exchange — start/keep/cancel/normalize, and the tabs a keep leaves: canSwitchAlternative · switchAlternative · normalizeAlternatives · answerIds (ADR-160/219/225)
    modelRecommendation.ts    ← pure: parseDifficulty + recommendModel — the optimizer rates the task, Pythia picks the cheapest adequate model of the preferred provider (ADR-181)
    settingsAdvice.ts         ← pure: the ONE token-limit rule — maxTokensAdvice (clear | pin | null), effectiveMaxTokens, raisedMaxTokens (ADR-162)
    conversationEdits.ts      ← pure: spliceExchange — the one way to remove an exchange (delete bar, retry) (ADR-162)
    TemplateLoader.ts         ← template discovery + frontmatter parsing
    deletions.ts              ← pure: the deletion records in data.json — id → deletedAt for every delete and eviction, applied after mergeConversations so a device still holding a deleted conversation cannot write it back; a copy edited after the delete is kept; union, 180 days, ≤ 5 000 (ADR-252)
    persistence.ts            ← pure functions: mergeSettings (validates every value, numbers against `NUMBER_SETTING_BOUNDS` — ADR-159), parseConversations (+ sanitizeConversationFields), mergeConversations, shouldRefuseLoad, partitionEvictions (the ONE eviction rule — ADR-172) + countEvictions through it
    storageSize.ts            ← pure: storageLevel + formatBytes — MEASURED data.json thresholds (warn 25 MB · high 50 MB), ADR-174
    rewriteTarget.ts          ← pure: rangeText · targetState · replaceRange · targetLabel — a captured range PLUS its text, verified exactly before any write (ADR-178)
    pendingTemplate.ts        ← pure: armPendingTemplate + applyPendingTemplate — a template applied to a RUNNING conversation is a one-shot layer, never a write (ADR-177)
    conversationArchive.ts    ← pure: archiveNotePath (never a taken path), archiveNoteContent, archiveFolderOf (the ONE folder resolution) — a conversation as a vault note (ADR-172/173)
    glossaryReply.ts          ← pure: the lookup's reply parsers — parseDefinitionReply · parseTranslationReply · cleanSurfaceForm, the ONE rule for what counts as a surface form (ADR-206)
    glossaryPrompts.ts        ← pure: the four glossary prompts — define · describe person · translate · the language line; what a lookup ASKS for lives here, not in the class that sends it (ADR-206)
    glossary.ts               ← pure: parseGlossary (legacy reader, migration only) + buildTermIndex (ADR-136/137/149)
    glossaryNotes.ts          ← pure: the note-per-entity format — paths, frontmatter mapping, body, mergeEntry, effectiveTheme (ADR-150/151)
    GlossaryService.ts        ← glossary folder I/O + vault-then-model term lookup (ADR-136/150); translate() caches a definition per language in the note (ADR-166)
    titlePrompts.ts           ← pure: the three title prompts (chapter · first-turn · retitle) + buildRetitleDigest (summary + last exchange) for the menu's ↻ (ADR-186)
    languageDetect.ts         ← pure: detectLanguage(text) by function words, null when unsure (ADR-166)
    WebSearchService.ts       ← Tavily /search (optional topic · time_range · domain filters) + /extract for read_url; one post() for both, never throws; returns WebToolResult — numbered results as DATA, never re-read from the text (ADR-062/217/226)
    ablage.ts                 ← pure + Ablage: Pythia's ONE-item clipboard (put · take-only-what-was-shown), normalizeAblage / mergeAblage for data.json (the newer write wins) — ADR-246
    tavilyArgs.ts             ← pure: the ONE validator for the web tools' arguments — parseSearchArgs (query ≤ 400 chars), parseReadUrlArgs (refuses private hosts), describeSearchFilters (ADR-217/228)
    webReadScope.ts           ← pure: WebReadScope — read_url reads ONLY a link the user gave or a result of this answer returned, exactly as written, ≤ 5 per answer; ≤ 5 searches per answer (admitSearch); ToolHandler fails closed without one (ADR-217 addendum/226)
    favoriteHighlights.ts     ← pure: highlightPassages · highlightMessageFavorites · favoritePassages — a favorite becomes `==…==` in every note Pythia writes, found by the text it RENDERS to and nested properly with the markup (ADR-239)
    answerCitations.ts        ← pure: Pythia numbers the answers (answerNumbers, labelledAnswer), resolves ⟦cite:answer:n⟧ (resolveAnswerCitations — a number naming nothing is dropped), answerResolver (the footnote target), isAnswerCited (ADR-250)
    sentNotes.ts              ← pure: earlierNotes (what earlier answers were given), citableNotes, checkNoteCitations — the ONE check of a ⟦cite:note:…⟧ against what was sent (ADR-265)
    noteAnchors.ts            ← pure: a note anchor is any obsidian://pythia?…cmd=resume&id=…[&msg=…] link in a note — parseAnchorUrl, findAnchors (code masked), anchorLabel (one `pythia-` footnote label per target), selectionProblem, reconcileNoteAnchors (ADR-249)
    chapterSummary.ts         ← pure: chapterOf, chapterFingerprint, anchorStatus (ok · outdated · missing · unanswered · deleted), anchorSummary, the chapter-summary prompt (ADR-249)
    anchorFootnotes.ts        ← pure: footnoteText — the ONE footnote format; noteFootnoteEdits (only Pythia's `pythia-` parts of a note, as edits); withExportFootnotes + renumberFootnotes — the print copy (ADR-249)
    NoteAnchorService.ts      ← the records against the vault, refresh (≤ 20, abortable, re-read after the reply), updateNote, afterAnswer, and plugin.api — PythiaApi v1 for print/export plugins; never writes on a print (ADR-249)
    noteFootnotes.ts          ← pure: FootnoteNumbering + citationsToFootnotes — ⟦cite:…⟧ markers in every note Pythia writes (note tools · Save to note · archive) become Markdown footnotes (vault → [[wikilink]], web → the page), labels never reused (ADR-238)
    noteWrites.ts             ← pure: the write tools' result (naming the note as a [[path|name]] link), parseNoteWrite, normalizeNoteWrites — what the ✓ chip is drawn from (ADR-218)
    renameVaultPath.ts        ← pure: THE list of stored vault-path fields — conversations AND the nine path settings — and compileRenames, one mover per rename burst (ADR-218 + addendum)
    renameFollower.ts         ← RenameFollower: rename events → one scan per burst, settings followed, the rename log kept in data.json and replayed after every load with its guard (ADR-218 addendum)
    apiError.ts               ← HTTP error classification — "network" only for the SDKs' own connection errors (ADR-240)
    retry.ts                  ← withRetry + isAbortError(err, signal): the ONE abort rule — the SDKs' APIUserAbortError has name "Error" (ADR-240)
    SecretStore.ts            ← setKey(kind, secretName): the four connections' secret names and in-memory keys, one table (ADR-240)
  ui/
    InlineSuggest.ts          ← the `#` note picker in the composer
    ComposerField.ts          ← the composer: a contenteditable with a textarea's surface (value · selectionStart · setSelectionRange · disabled · focus); note chips; edits through execCommand so undo works (ADR-213)
    noteDrop.ts               ← notes dragged from the vault: Obsidian's draggable read through instanceof, else the drag's obsidian:// URLs for THIS vault and [[links]]; folders expand like the # picker's attach-all (ADR-214)
    composerText.ts           ← pure: composerText (the DOM read as text, a chip = its `[[Name]]`) · textOffset · domPosition · partsFor (ADR-213)
    turnLabel.ts              ← turn micro-labels: model · template · time · tokens (pure, unit-tested)
    OptimizationController.ts ← inline prompt optimizer state + flow
    NavigatorController.ts    ← # navigator popover logic
    ForkController.ts         ← fork banner, origin marks, inline fork anchor
    MergeController.ts        ← merge-link marks, inline merge anchor, merged-from banner (ADR-130)
    composerTokens.ts         ← pure: the note link a `#` attachment leaves in the composer — matched by the LITERAL text Pythia wrote, never a pattern, and counted not tested (ADR-211)
    ComposerAttachments.ts    ← the tracked links and their two-way sync with contextNotes; cleared on send
    noteLinks.ts              ← openNotePath (by exact path, never creates) · onNoteLinkClick (the chat's [[link]] handler) · fillNoteWriteChip / paintNoteWrites — the ✓ chip, live and persisted (ADR-218)
    bubbleToggle.ts           ← the show-more toggle under a long user message
    postCommitNaming.ts       ← after an answer commits: the conversation title and the chapter name, in the background
    ConversationSettingsPanel.ts ← conversation settings over the chat (`.p-conv-settings`): chevron down · title · Save, never a dialog; Save re-reads the conversation, a switch closes it (ADR-262)
    swipeDown.ts              ← attachSwipeDown: the ONE drag-to-dismiss (action sheet · conversation settings); a cancelled gesture springs back (ADR-262)
    ReferenceRowController.ts ← the pill strip above the composer, and the × that also clears a note's link from the composer
    accentContrast.ts         ← readable --p-on-accent for the current theme accent
    longPress.ts              ← shared 450 ms press-and-hold gesture (pure, unit-tested)
    dragToPan.ts              ← shared drag-to-scroll for horizontally overflowing content
    tableDecorator.ts         ← wraps wide markdown tables in a scroll frame (ADR-131)
    clipboard.ts              ← the ONE copy control: copyTextWithFeedback + copyBlobWithFeedback (ClipboardItem gets an UNRESOLVED promise, or Safari loses the gesture) — ADR-210
    ResearchToggleController.ts ← the web-search globe: researchState (on · no key · auto · off), arm(cue)/disarm around an auto-armed send (ADR-230)
    ToolCallController.ts     ← what happens when the model calls a tool mid-answer: the chips, the web sources and the accepted charts, plus the stream counter that says where a chart belongs (ADR-210)
    chart/palette.ts          ← the ONE module allowed to name a colour: series swatches derived per theme ground on a WCAG shifted-luminance ladder, floored at 3:1 (ADR-198's number)
    chart/layout.ts           ← pure chart geometry, no DOM — a bar's axis ALWAYS includes zero, a line keeps its own range, a gap breaks the line (ADR-210)
    chart/render.ts           ← geometry → SVG via createElementNS; never createEl("svg"), which renders nothing and reports nothing
    chart/card.ts             ← renderChartCard: what a ```pythia-chart block becomes, in the panel AND in any vault note — the chart or its table, one switch in the head (ADR-254); chartViewOf · setChartView · CHART_VIEW_EVENT
    chart/export.ts           ← SVG → resolved-colour clone → canvas → PNG; a CSS custom property does not cross the <img> boundary
    renderMarkdown.ts         ← renderAnswerMarkdown: the ONE MarkdownRenderer entry point for model output (remote media deferred, ADR-240) + renderRichMarkdown + RenderSlot (one child Component per rebuild, released on the next); tests/remoteMedia.test.ts fails on another call site
    remoteMedia.ts            ← deferRemoteMedia (markdown, before render) + blockRemoteMedia (DOM, after): a remote image/iframe/media loads only when the user presses the placeholder naming its host (ADR-240)
    mermaidSpacing.ts         ← compactMermaid: a Mermaid block without its own config gets tighter node/rank spacing on the way into the renderer — display only, never the stored message (ADR-245)
    tapActivate.ts            ← attachTap: the ONE way a control that closes its own surface is tapped — on touch it acts on `touchend` with preventDefault, so the tap never falls through onto what the surface uncovered (the panel → chat reload on iOS, ADR-258)
    keyActivate.ts            ← makeKeyActivatable: role, tabindex and Enter/Space for a control that is not a <button> (ADR-240)
    failureNotice.ts          ← noticeFailure: the Notice + describeErrorForLog for a failed async click handler (ADR-240)
    keyboardInset.ts          ← soft-keyboard overlap rule: visualViewport and Obsidian's --keyboard-height, the larger wins (pure, unit-tested) — ADR-132/167; padListAboveKeyboard for the scroll area of a surface covering the panel (ADR-262)
    languageOptions.ts        ← the language dropdown's options, shared by the settings tab and the conversation settings (ADR-148)
    glossarySettings.ts       ← glossary folder + migration controls for the settings tab (ADR-150)
    pricingSettings.ts        ← Show-cost toggle + the estimate-not-bill disclaimer naming models.dev; no price table (ADR-163)
    entitySelection.ts        ← pure: the selection rule shared by Define and Person (ADR-151)
    favoriteSelection.ts      ← pure: selectedAnswer — the ONE rule for which answer a selection can be favorited in; the toolbar's Favorite and the `favorite-selection` command both read it (ADR-235)
    ownerWindow.ts            ← the window an element is really in: selectionIn · elementAt (nodeType, never `instanceof` across windows) · listenOnOwnerDocument, which follows the element when Obsidian moves it. The ONE way ui/ reads the DOM selection: since Obsidian 1.16 a phone's sidebar has its own document (ADR-260)
    markTap.ts                ← pure: which nested mark a tap opens — innermost wins (ADR-157)
    GlossaryController.ts     ← glossary term marks + inline definition anchor (ADR-136)
    termDiscussion.ts         ← saveTermDiscussion + TermDiscussionHost: a forked discussion written back into its term's note; the header owns the menu row, this owns the rule (ADR-208)
    citationPainter.ts        ← swaps ⟦cite:…⟧ markers for numbered chips
    outsideDismiss.ts         ← the one deferred outside-press / Escape dismisser for popovers and menus (ADR-161)
    emptyState.ts             ← renderNoConversation / renderWelcome — the chat area's two empty surfaces (pure, unit-tested)
    RelatedMode.ts            ← the ADR-109 related-conversations mode: source, in-flight query + abort, chip, loading/empty/results
    historyChip.ts            ← renderHistoryChip — the ONE dismissible chip, shared by related (ADR-109) and widened (ADR-168)
    ExchangeActionsController.ts ← long-press on the last user bubble → delete · ⇄ compare · cancel bar (ADR-160)
    ComparisonController.ts   ← the comparison card: tab per model, sequential candidate runs; keep → the rest stay as tabs on the answer (ADR-160/219)
    AnswerTabsController.ts   ← the tabs a kept comparison leaves on its answer: the kept tab first, another shown in place, "Use this answer" on the last answer only (ADR-219); findAnswerEl — the one way to reach an answer by id (ADR-225)
    pluginIcon.ts             ← the plugin's own icon (`pythia-logo`): registered once in onload(), used by the ribbon, entry commands and the view (ADR-164)
    instructionState.ts       ← pure: what the header's effort and language segments show — resolved value, pinned vs inherited, supported (ADR-165)
    choicePicker.ts           ← the one header picker: anchored popover on desktop, ActionSheet on mobile; placeBelow shared with the model popover (ADR-165)
    composerKeys.ts           ← pure: composerKeyAction (Enter = line break, Cmd/Ctrl+Enter = send, never while an IME composes) + composerPlaceholder (ADR-175) + ComposerSend: the shortcut via the view's Scope, ahead of Obsidian's Mod+Enter hotkey (ADR-187)
    chapterLink.ts            ← copyChapterLink + the `.p-chapter-link` control above each user message (ADR-249)
    noteAnchorMarks.ts        ← a note anchor in a NOTE: decorateAnchorLinks (Reading view), noteAnchorEditorExtension (Live Preview), NoteAnchorHover + renderAnchorCard (Obsidian's HoverPopover) — ADR-249
    noteAnchorEntries.ts      ← Start a linked conversation · Link selection to … · Update Pythia footnotes: commands + editor menu; the file-open reconcile (ADR-249)
    ablageEntries.ts          ← Insert from Ablage: the editor context-menu entry + command; one replaceSelection, footnotes numbered around the note's (ADR-246)
    rewritePresets.ts         ← the built-in rewrite presets (shorter · clearer · formal · English) for "Rewrite with Pythia as…" (ADR-247)
    RewriteController.ts      ← rewriting a passage of a note: arm · decorate the send · proposal card · verified apply (ADR-178)
    referenceEntries.ts       ← pure: which pills the reference row shows and in what order (ADR-178)
    editorSelectionEntries.ts ← the three things a selection in the editor can do (ADR-178)
    numberSetting.ts          ← pure parseNumberSetting + bindNumberSetting: every numeric settings field, committed on blur/Enter (ADR-171)
    conversationCapSetting.ts ← the history-limit field: empty box = no limit, and the confirm dialog before a value that evicts (ADR-172)
    ModelSuggestionController.ts ← the `.p-model-hint` chip beside Send: offer · accept · one-send layer (ADR-181)
    PinController.ts          ← the pin strip at the top of the chat: one pin shown, collapsed to one line, ‹ n/m › · ↗ · copy · ✕ (ADR-216)
    pinSources.ts             ← the ONE builder per pinnable source (code · diagram · table), shared by that block's Copy and its Pin; appendPinButton
    chatScroll.ts             ← ChatScroll: the chat's follow state + toBottom + reveal; revealDelta. A card is revealed WHOLE once built — never `scrollTop = scrollHeight` on an empty card; forced only when the answer waits on it (ADR-215)
    accordion.ts              ← buildAccordion / setAccordionOpen: the ONE collapsible box (context inspector, summary cards) — a <button> header with aria-expanded, actions beside it (ADR-192)
    icons.ts                  ← SOURCE_ICONS + appendSourceIcon: one icon per source type, shared by the toolbar and every reference (ADR-193); VAULT_NOTE_ICON (`library`) for every vault note, and decorateNoteLinks, which draws it on a sent message's `[[links]]` (ADR-212); REGENERATE_ICON: the ONE glyph (`refresh-cw`) for every regenerate / rebuild control; tests/icons.test.ts fails on a literal reload glyph anywhere else (ADR-191)
    toolbarIcons.ts           ← the attach/save inline SVGs of the input toolbar + paintToggle, the one on/off state of its toggles (research · vault · armed template); paintSend: the ONE place that draws Send's state (ADR-261)
    SendHintController.ts     ← the warning beside Send; reads maxTokensAdvice, announces once on mobile (ADR-162)
    TruncationController.ts   ← the card under a cut-off answer: Continue · Retry with raised limit · Compare (ADR-162)
    vaultContextSettings.ts   ← §5 Vault context: the *Search by meaning* status row (is Schreibstube there), the default toggle, folders to draw from, notes per answer (ADR-224)
    settings/section.ts       ← the ONE place a settings heading is made: section(el, name, intro) + overridable(desc) (ADR-209)
    settings/context.ts       ← SettingsContext (plugin · saveSoon · registerCommit) + toggleRow / folderRow / numberRow
    settings/connections.ts   ← §1 the four API keys, each saying whether a key is selected
    settings/conversationDefaults.ts ← §2 the ONLY overridable section: provider · one model row for it · effort · temperature · max tokens · language · resume mode · research default
    settings/answering.ts     ← §3 the global rules: custom instructions · auto-search · results · note budget · inject active note · show cost
    settings/optimizer.ts     ← §4 optimizer template · framework · model suggestion
    settings/notes.ts         ← §6 templates · default notes folder · inbox note · the Glossary subsection
    settings/storage.ts       ← §7 conversations folder · message cap · history limit · archive toggle + folder
    settings/links.ts         ← §8 Links and shortcuts: the open / new-conversation / ask (`&text=`) links with this vault's name, each with a "Copy link" button (ADR-241)
    settings/troubleshooting.ts ← §9 debug mode
  suggest/                    ← modal dialogs (conversation picker, delete confirm, etc.)
  assets/logo.svg             ← the same icon as a standalone 24×24 SVG, for the README and the store listing
  tests/                      ← Vitest unit tests (npm test)
    helpers/viewHarness.ts    ← shared mount fixture for the view-render tests
  locales/
    en.ts                     ← English i18n strings
    de.ts                     ← German i18n strings
    chart.{en,de}.ts          ← the chart card's strings; the PARSER's errors stay English on purpose (they go to the model and into bug reports)
    vaultContext.{en,de}.ts   ← the vault-context strings (settings section, status row, the needs-Schreibstube notice), spread into en and de (ADR-224)
    conversationSettings.{en,de}.ts ← the conversation settings' strings (ADR-262)
    settings.{en,de}.ts       ← the settings tab's strings, section names and intros first in render order (ADR-209)
  docs/
    pythia-spec.md            ← product spec: problem, user stories, the UI vocabulary map (every surface → its class → its owner), and the deferred-decision register (D-1…)
    architecture.md           ← system architecture, data flows, component relationships
    ui-architecture.md        ← UI orientation: naming conventions, the panel top to bottom, the other surfaces, vocabulary, how to ask for a UI change — held to the code by tests/uiArchitectureDoc.test.ts
    design.md                 ← design system, CSS tokens, component specs
    decisions.md              ← architectural decision records (ADRs)
    engineering-review.md     ← improvement suggestions and priority matrix
    briefs/                   ← design briefs handed to Claude Design (standalone HTML); conversation-controls.html → #259/#260, built as ADR-165
  scripts/bench-search.mjs    ← per-keystroke cost of the search panel at three vault sizes (ADR-170)
  scripts/bench-rename.mjs    ← what a vault rename costs the stored paths: one scan per event vs one per burst, and one note renamed (ADR-218 addendum)
  scripts/bench-store.mjs     ← what one conversation costs the single-file store: whole-file rewrite per turn, startup parse, list work (ADR-174)
  scripts/update-pricing.mjs  ← models.dev → models/modelPricing.ts (GENERATED block); weekly PR via .github/workflows/update-pricing.yml (ADR-163)
  scripts/update-models.mjs   ← models.dev → contextWindow in models/knownModels.ts (weekly PR) + a report of new/deprecated models for one standing issue, never applied (ADR-179)
  scripts/modelsDev.mjs       ← what both models.dev scripts share: UPSTREAM_IDS, NO_UPSTREAM, readCatalog, the lookup
  scripts/obsidian-button-rules.mjs ← reads app.css from the installed Obsidian and lists the rules that can reach a Pythia button; exits 1 when tests/fixtures/obsidianButtonRules.ts has drifted (npm run check:obsidian-cascade, local only — ADR-190)
  eslint.config.mjs           ← ESLint flat config (typescript-eslint)
  vitest.config.ts            ← Vitest coverage configuration
  .github/workflows/ci.yml   ← CI: lint → build → test on push / PR / workflow_dispatch
  .github/workflows/update-pricing.yml ← Mondays: pull models.dev, open a PR when a price changed
  .github/workflows/update-models.yml  ← Mondays: PR when a context window changed; issue "Model catalog: upstream changes" for new/deprecated models
```

---

## Engineering principles (ADR-159)

Three rules that every change is measured against. They came out of the 2026-09-16 whole-codebase review, where most of the 55 defects were one of three shapes.

1. **Every boundary validates.** A value from disk (`data.json`), a note, a template's frontmatter, a model's reply or tool-call arguments, or the clipboard is untrusted until a function with a test has said otherwise. The fallback is the default, never the raw value. `mergeSettings`, `sanitizeConversationFields`, `TemplateLoader.loadTemplate` and `parseToolArguments` are the pattern: validate where the value enters, not where it is used.
2. **Silence is a bug.** An empty result, a swallowed catch, a no-op on a missing file must either say something to the user (`Notice`), log something a report can quote (`describeErrorForLog`), or be proven to be the idle case. `catch {}` needs a comment naming why silence is right. `""` from a utility call is never "nothing happened" (ADR-158).
3. **If it is a rule, the tooling enforces it.** A convention worth writing into this file is worth a lint rule, a compiler flag, or a test that fails in the forbidden direction. `tsconfig` is `strict`; ESLint bans `==`, `toLocaleDateString`/`toLocaleTimeString` and `innerHTML`; the file-size ratchet and CI run the same four steps you run locally (`lint`, `check:filesize`, `build`, `test`). Prose is for the reasoning; the guard is for the regression.

Two corollaries: **a write that can destroy content is a distinct operation** (`createNote` refuses an existing path; only `rewrite_note`, confirmed by name, overwrites), and **one builder per fact** (`safeNoteName`, `resumeDeepLink`, `resolveDefaultModelForProvider` — never a second copy of a regex or a ternary).

Three more from the second review (ADR-161), which read the UI layer the first one had only skimmed:

4. **One implementation per interaction.** A gesture, a dismissal, a copy-to-clipboard: the second hand-rolled copy is where the leak lives. `attachLongPress` (five copies before), `attachOutsideDismiss` (five, four of them leaking), `copyWithFeedback`. ESLint now confines raw `document`/`window` listeners to an allow-list; a new surface uses the helper or names its reason in `eslint.config.mjs`.
5. **Pay for the keystroke, not the corpus.** Work triggered by input is proportional to the input. The conversation panel re-tokenized every conversation per keystroke; the `#` picker re-tokenized every vault file; every typed settings character rewrote the whole `data.json`. Cache what the keystroke does not change (`tokensFor`, `noteTokens`), debounce what the disk does not need to see yet (`saveSettingsSoon`), precompute what the loop reads (`countForks`).
6. **Inherited stays inherited.** `undefined` on an override means *follow the default*, and a control may *show* the resolved default but must never *store* it — the conversation modal pinned temperature and max-tokens on every Save, turning "follow the global setting" into "frozen at today's value". Already the rule for `theme` and `outputLanguage`; it is the rule for every override.

Three more from the third review (ADR-240, 2026-09-28), where 30 of 75 defects were one of three shapes the first six did not name:

7. **An await is a boundary in time.** After an `await`, re-read what you are about to write — by id from the store (`conversationStore.getById`), never the object captured before — and check the world you started in still holds: a generation counter (`renderGen`, the history panel's list generation), a value still equal to what you asked about (the auto title), a mark unchanged (`clearDirtySnapshot`). Never assign a value computed before the await over live state (`applyCap` did, and a conversation created meanwhile vanished).
8. **Everything started has an owner that ends it.** A request, a pending promise, a listener, an observer, a render child or a timer is tied to something that ends it — the abort signal, a `Component`/`RenderSlot`, the view's `onClose`, the plugin's `onunload`. Stop and close reach every pending thing, including one waiting on the user (a write confirmation). Abort is recognised by `isAbortError(err, signal)`, never by `err.name`.
9. **Model and web output carry no authority.** Text from a model, a fetched page or a link from outside is data. It never authorizes an action, widens what may be read (`WebReadScope.addResults`, never the page's text), fetches from the network (`ui/remoteMedia.ts` — every model render goes through `renderAnswerMarkdown`), becomes a standing instruction (`declaresPythiaTemplate`), or is sent as the user's message (`cmd=inject` prefills). A gesture from the user is the only thing that turns it into one.

The canonical list lives here, because this file is what every session reads first; the reasoning behind each lives in its ADR (159, 161); the guard that stops the regression lives in `eslint.config.mjs`, `tsconfig.json` or a test that fails in the forbidden direction.

---

## Documentation maintenance

**After every session that changes code, update the relevant docs:**

| Changed area | Update these docs |
|---|---|
| File structure, services, data flow | `docs/architecture.md` |
| UI components, CSS tokens, design rules | `docs/design.md` |
| Architectural choice or trade-off | `docs/decisions.md` (append a new ADR) |
| Bug found / suggestion resolved / new suggestion | `docs/engineering-review.md` |
| **A decision postponed, parked or deliberately not done** | `docs/pythia-spec.md` → Deferred & postponed decisions (a `D-n` row, with what would make it worth revisiting) |
| A new surface, or a renamed class | `docs/pythia-spec.md` → UI architecture (the map is the shared vocabulary; a surface missing from it cannot be asked for by name) |
| A controller, modal or settings section added, renamed or removed; a named class or path changed | `docs/ui-architecture.md` — `tests/uiArchitectureDoc.test.ts` fails until it matches the code, in both directions |

Keep the "Last updated" line at the top of each doc current. Commit docs changes in the same commit as the code change where possible.

---

## Obsidian plugin API patterns

### Entry point

`main.ts` exports a single class:

```ts
export default class PythiaPlugin extends Plugin {
  async onload() { … }
  async onunload() { … }
}
```

`onload()` is responsible for: wiring services, registering the view, adding ribbon icons, registering commands, binding events, and handling the `obsidian://pythia` deep-link.

### View registration

```ts
this.registerView(
  PYTHIA_VIEW_TYPE,           // "pythia" — exported from sidebar.ts
  (leaf) => new PythiaSidebarView(leaf, this)
);
```

`PYTHIA_VIEW_TYPE` is the single source of truth for the view identifier. Never hardcode the string `"pythia"` elsewhere.

### ItemView lifecycle

`PythiaSidebarView extends ItemView` in `sidebar.ts`. Required overrides:

```ts
getViewType(): string           // return PYTHIA_VIEW_TYPE
getDisplayText(): string        // panel title
getIcon(): string               // Obsidian icon id
onOpen(): Promise<void>         // call this.buildUI()
onClose(): Promise<void>        // teardown, remove listeners
```

### UI mounting pattern

**Always use this pattern — do not deviate:**

```ts
private buildUI(): void {
  // [0] is the leaf header — never touch it
  // [1] is the content pane — always target this
  const container = this.containerEl.children[1] as HTMLElement;
  container.empty();
  container.addClass("pythia-view");
  // DOM construction follows
}
```

`onOpen()` calls `buildUI()`. If the view needs to rebuild (e.g. on conversation switch), call `buildUI()` again — it empties and reconstructs.

### DOM construction

**No framework. No JSX. No Svelte.** All UI is built with Obsidian's imperative DOM helpers:

```ts
// Creating elements
const header = container.createDiv({ cls: "pythia-header" });
const btn = header.createEl("button", { cls: "pythia-send", text: "Senden" });

// Obsidian icons — always use setIcon, never inline SVG for Obsidian UI chrome
setIcon(btn, "trash");

// Rendering markdown content in AI messages
await MarkdownRenderer.render(
  this.app,
  markdownString,
  messageEl,
  "",           // source path — empty string for dynamic content
  this
);
```

**Exception:** Icon buttons defined in the design system (attach, save, sparkle ✦, `#` navigator) use inline SVG as specified in `docs/design.md`. Only Obsidian chrome icons (trash, plus, etc.) use `setIcon`.

### Modals and dialogs

Subclass `Modal` or `SuggestModal` from Obsidian. Keep all modal classes in `suggest/`. Do not inline modal logic in `sidebar.ts`.

```ts
import { Modal, SuggestModal } from "obsidian";
```

### Event cleanup

Register all event listeners via Obsidian's `registerDomEvent` or `registerEvent` — never raw `addEventListener` on persistent elements. This ensures automatic cleanup on `onClose()`.

```ts
this.registerDomEvent(inputEl, "keydown", (e) => { … });
this.registerEvent(this.app.vault.on("modify", () => { … }));
```

---

## Design system

**Source of truth:** `docs/design.md` — component inventory, CSS tokens, and spacing/typography rules. Read it before any UI work.

This is an Obsidian sidebar plugin. The UI must feel native to Obsidian — not like a standalone app embedded in a panel.

### Obsidian CSS variables — always use these, never hardcode values

| Token | Purpose |
|---|---|
| `--color-accent` | User bubble, pill borders, send button, sparkle hover, `#` trigger hover |
| `--font-interface` | All UI text |
| `--font-monospace` | Labels, badges, token counts, textarea |
| `--background-primary` | Panel, input area |
| `--background-secondary` | Summary bar |
| `--background-modifier-border` | All dividers and borders |
| `--background-modifier-hover` | Button hover states |
| `--text-normal` | Primary readable text, AI response body |
| `--text-muted` | Secondary text |
| `--text-faint` | Labels, badges, token counts, inactive icons |
| `--text-on-accent` | Only as the CSS fallback behind `--p-on-accent` (see below) |
| `--p-on-accent` | **Text on accent-colored surfaces.** Published by `ui/accentContrast.ts` as pure `#ffffff`/`#000000` by WCAG contrast against the live accent (ADR-154) |

### Spacing — 4px grid, no arbitrary values

```css
--s1: 4px   --s2: 8px   --s3: 12px   --s4: 16px
```

### Typography scale

```css
--p-font-smaller: 11px   /* labels, token counts, nav items */
--p-font-small:   12px   /* body text, pills, toolbar */
```

Both scales are declared on `body`, so they reach every surface Pythia draws, in the view or not. Never read or declare Obsidian's own `--font-smaller` / `--font-small` — `tests/cssTokens.test.ts` fails on it.

---

## Hard rules — never violate

1. **The panel fills its leaf flush** — no border-radius on the `.pythia-view` root, and **no inset on any side**. Obsidian's `.workspace-leaf-content` pads `.view-content`; `.workspace-leaf-content[data-type="pythia"] { padding: 0 }` neutralizes it for our leaf only (ADR-147). `.p-history` is `inset: 0` on `.pythia-view`, so **opening the conversation panel is the quickest way to see the panel's true edges** — if it stops short of the leaf on any side, the container is inset, not the content. **The inset is Obsidian's own padding on `.view-content`** (12px sides, `max(safe-area, 32px)` bottom, at (0,2,0)) — `.pythia-view { padding: 0 }` never out-ranked it; `.workspace-leaf-content[data-type="pythia"] .view-content { padding: 0 }` does, the way core exempts its own views (ADR-167, measured in Obsidian). On a phone the drawer adds two more, neither ours: a theme may pad `.view-content` (Klartext 1.6.1: 52px), and `.is-floating-nav` paints a 48px sidebar-coloured fade at the foot of every drawer leaf; both are out-ranked for our leaf by specificity in `styles.css` — never `!important` on the view's padding, which would also silence the keyboard lift's inline padding.
2. **No imported fonts.** Use `var(--font-interface)` and `var(--font-monospace)` only.
3. **No custom background colors.** Every surface uses an Obsidian CSS variable. No hex codes on backgrounds.
4. **No box-shadow on panels.** Flat surfaces only. Navigator popover is the single exception.
5. **No emoji icons.** Design system icons are inline SVG, `stroke-width: 1.6`, `12×12px`. Obsidian chrome icons use `setIcon`.
6. **Accent is always `var(--color-accent)`.** Never hardcode a hex accent value.
6a. **Text on an accent fill is `var(--p-on-accent, var(--text-on-accent))`, and every such rule must ALSO set `-webkit-text-fill-color` to the same value** (ADR-154). These controls are `all: unset`; `all` resolves the inherited `-webkit-text-fill-color` to `inherit`, and **WebKit reads it in preference to `color`** — so a `color:` line alone silently loses on iOS and the label inherits `--text-normal`. `--p-on-accent` is always pure black or white; never let a theme token reach the label.
7. **No `env(safe-area-inset-bottom)` on the input area** (ADR-146 — this rule previously said the opposite). **The reasoning below is withdrawn by ADR-147**: the 34px was the *leaf container's* padding, not our `env()` inset. The rule itself stands (4px bottom padding, asked for), but the strip it was blamed for is fixed by `.workspace-leaf-content[data-type="pythia"] { padding: 0 }`. `env()` reports the device's inset wherever the element sits, so a sidebar leaf with anything below it reserved ~34px for a home indicator it was nowhere near. ADR-134's attempt to keep the inset and switch it off by measuring the panel's bottom edge did not fire on the reporter's device — measured at 42px below the send button where 8 was intended, i.e. 8 + exactly one home indicator. The input area is `padding: var(--s2) var(--s3) var(--s3)` — 12px at the bottom on a desktop, where the leaf's edge is the window's (ADR-167: ADR-146's 4px was chosen while core's 32px still sat unseen below it) — and `var(--s1)` in the phone drawer, where the tab selector's pill sits directly below. The keyboard lift reads Obsidian's `--keyboard-height` as well as `visualViewport` and takes the larger: the phone drawer does not shrink with the keyboard, and the viewport estimate falls short on iOS. Obsidian's own mobile chrome sits between a sidebar leaf and the screen edge. **`env(safe-area-inset-bottom)` is still correct for bottom sheets and modals** (`.pythia-modal`, the mobile action sheet) — those really do touch the screen edge.
8. **Never touch `containerEl.children[0]`.** That is the Obsidian leaf header.
8a. **Never replace `plugin.conversations` wholesale from disk.** Reconcile with `mergeConversations` so a stale data.json cannot roll a conversation back and lose its newest turn (ADR-133). **A tie is not newer** (#356): mark dirty only `merged.newerInMemory` — marking every conversation made each reload rewrite the file and re-trigger the watcher. **Every way a conversation leaves the list records it** (`PluginDataStore.recordDeletions`, ADR-252) before the write that drops it — otherwise another device writes it back.
8b. **Never set an explicit `height` on `containerEl.children[1]`.** It is `overflow: hidden`, so a height below the content silently crops the input area (including its mandated safe-area padding) and uncovers the background behind the panel. Move content with padding instead (ADR-132).
9. **No inline modal logic in `sidebar.ts`.** All modals go in `suggest/`.
10. **No raw `addEventListener`.** Always use `registerDomEvent` / `registerEvent`.

---

## Component inventory

### Header
```
[ search ][ Title (grows) ][ Sonnet 5 | Hoch | DE ][ ⌄ ][ trash ][ plus ]
```
Order left→right (ADR-165, revising ADR-098): search · name (grows) · [ctx chip] · **model | effort | language** · menu · delete · new. The name group is the only `flex: 1` region, so the "+" is always the last child and never shifts. **No template caption** — the template rides the assistant turn label instead (ADR-129). See `docs/design.md` for the full spec.
- Search (far left, `search` loupe icon, ADR-107): opens the `.p-history` conversation panel with its search input focused. The single in-view conversation-search surface.
- Title: 12px, `font-weight: 600`, truncated with ellipsis, flex: 1. Plain, non-interactive text (ADR-107) — no click, no `▾`.
- **Instructions `.p-inst`** (ADR-165): one bordered mono group of three segments, each its own tap target. **Model** opens the model popover; **effort** and **language** open a choice picker (`ui/choicePicker.ts` — anchored popover on desktop, bottom sheet on mobile). What they show comes from `ui/instructionState.ts` only — never re-derive the resolution in the header
- **A segment shows what the send uses, resolved** (`Hoch`, `DE`, `AUTO`), never a bare "Standard". **Accent tint (`.is-pinned`) = set for this conversation; plain = follows the plugin settings.** Every picker's first row returns to the default and stores `undefined` (principle 6); a test fails if it stores the value
- `AUTO` = no language instruction (ADR-148's `auto`). `obsidian` shows the resolved locale code. A model without effort shows a dimmed `—` (`.is-off`) and tapping says so; a stored effort on such a model is kept, not tinted
- **Conversation settings are a surface of the panel, not a dialog** (ADR-262): `ui/ConversationSettingsPanel.ts`, `.p-conv-settings`. A dialog opens in Obsidian's main window, under Obsidian's own buttons. The chevron, and Escape pressed inside it, close without saving; Save writes only what was changed here; whatever acts on the chat behind it calls `uncoverChat()` first; **a slide never discards**: with unsaved changes the panel springs back and says so. **A surface at `inset: 0` covers the padding Obsidian reserves for its floating bar**, so its scroll area must repeat it (the rule beside `.p-conv-settings-body`; `tests/nativeBar.test.ts` fails on a new one without it)
- Temperature and token limit stay out of the header (conversation settings; the token warning stays beside Send)
- **Menu `⌄`** (`.p-hdr-menu`): rename · copy link · conversation settings · what Pythia sends (`InstructionsModal`, read-only, ADR-232). Rename and link no longer have header buttons
- **Rename has two verbs on one row** (ADR-186): the row edits by hand; its trailing ↻ (`ActionSheetItem.trailing`) renames with AI **without opening the editor** — from the summary plus the last exchange (`retitleConversation`), never the first exchange. The editor `.p-rename-input` is the title made editable: same font, weight, line-height and padding as `.p-title`, no border/underline/fill — never let Obsidian's input chrome back in
- **Regenerate is one glyph everywhere**: `REGENERATE_ICON` from `ui/icons.ts`, never a literal `refresh-cw`/`rotate-cw` (ADR-191). An outdated summary shows the same way wherever it sits: accent regenerate (`.is-stale`) plus `· outdated`
- The header repaints on a global default change via `plugin.onSettingsTabClosed()` → `view.refreshInstructions()`
- Icons: `setIcon`, `pb pb-icon` — 24×24px, 12px glyph, `--text-muted` → `--text-normal` on hover (ADR-188)

### Buttons (ADR-188)
- **Every button carries `pb` + one role**, added where it is created: `pb-primary` · `pb-secondary` · `pb-quiet` · `pb-destructive` · `pb-link` · `pb-icon` · `pb-seg` · `pb-tab` · `pb-chip-warn`. The look lives ONLY in the "Buttons: one rule set per role" block of `styles.css`; a button's own class (`.p-send`, `.p-hdr-btn`, …) holds layout (position, margins, flex, `display: none`) and nothing visual. Never restate a font, padding, colour, border or hover on a per-button class — that is the drift ADR-188 removed (4 label sizes, 6 glyph sizes, 7 hover behaviours)
- **A new button names a role** or `tests/buttonRoles.test.ts` fails. Exceptions are listed in that test: Obsidian's `mod-cta`/`mod-warning` dialog buttons, the mobile sheet's trailing icon, the conversation picker's delete
- **Hover is "soft neutral"**: `--background-modifier-hover` behind everything unfilled, a filled button lightens. Under `@media (hover: hover)` only, transition only there (ADR-155)
- **Never `--text-faint` on a control** (2.3:1 on white) and never `opacity` to express rest or hover — both failed WCAG in the audit
- **Specificity is the mechanism**: rest (0,3,0) that also names `:hover` (0,4,0), real hover (0,5,0). Pythia's reset is (0,1,1); a fill set below it is removed — which made "In Notiz ersetzen" invisible
- **The role set is Pythia's own** (ADR-197, revising ADR-196): no shared file, no copied partial, and no test that compares this stylesheet against another repository's. Another plugin may reach the same nine roles for the same reasons; it writes them out itself. A guard that names a sibling repo is coupling wearing a different hat
- **Obsidian's own button rules are measured, not guessed** (ADR-190). `npm run check:obsidian-cascade` reads app.css from the installed Obsidian and lists the ten rules that can reach a Pythia button; `tests/fixtures/obsidianButtonRules.ts` holds them with sentinel values and `tests/obsidianCascade.test.ts` fails if any sentinel reaches a role. The bare `button` rule sets **height** (`--input-height`), padding, radius and corner-shape — the `.pb` base must name every property it sets, because a role that forgets one inherits Obsidian's. Re-run the script after an Obsidian update; it exits 1 on drift
- **The base declares `touch-action: manipulation`** (ADR-196 addendum): iOS holds a first tap back while it waits for a second that would mean zoom, and Obsidian exempts only its own `.is-clickable`/`.clickable-icon`. A button built here is neither. `.p-sheet` keeps `touch-action: none` for its drag-to-dismiss
- **`[hidden]` always hides** inside the view and its modals (`display: none !important`): the UA rule loses to any author `display`
- The comparison tabs are `pb-tab` and keep their underline by the user's choice; chosen segments are the accent tint everywhere

### Reference row
```
[ pill: filename ✕ ][ pill: filename ✕ ]
```
- **No label.** This spec described a `REFERENZ` label in a 54px column for a long time; `.p-ref-row` holds only `.p-pills` and no such element has ever been created (flagged in the 2026-09-10 locale audit, corrected in ADR-144). Removed rather than built: the pills carry an ✕ and read as attachments on their own
- Pills: `--color-accent` border + text, 10px mono, `border-radius: 10px`

### Accordion boxes (ADR-192)
- The context inspector and the summary cards are ONE component: `buildAccordion` in `ui/accordion.ts`, styled only by `.p-acc*`. A new collapsible box above the conversation uses it — never a second hand-built header
- The header is a `<button>` with `aria-expanded`; actions (↻) go in `actions`, **never inside the toggle**
- Chevron is `chevron-right` rotated when open — never ▸/▾ text

### Summary bar (sticky, always visible)
- `background: var(--background-secondary)`
- `border-bottom: 1px solid var(--background-modifier-border)`
- Chevron toggles body visibility — body is **fixed height 72px, `overflow-y: auto`**
- Body never expands — internal scroll only
- Sparkle ✦ bottom-right corner of body, visible only when body is open
- Sparkle triggers summary regeneration — not a bookmark action

### Chat scroll area
- `flex: 1`, `overflow-y: auto`, padding `--s3`
- Gap between turns: `--s3`
- No divider lines, no AI avatar/label per turn

### User message bubble
- `background: var(--color-accent)`, `color: var(--text-on-accent)`
- `border-radius: 10px 10px 2px 10px`, max-width 86%, right-aligned

### AI message
- Plain text, no container, no background
- Rendered via `MarkdownRenderer.render()`

### Turn label (above each message)
```
user:  [ 27 Aug 2026 · ] 22:19
AI:    OPUS 4.8 · 22:20 · ↑151 ↓430 · ≈ $0.012
```
- `--font-monospace`, 9px, `--text-faint`; rendered by `ui/turnLabel.ts`
- **The cost is snapshotted on the message at generation** (`Message.cost { usd, asOf }`, ADR-163 addendum 2) with the prices in force then; the label prefers it and prices a legacy message live from `models/modelPricing.ts`. A later table update never rewrites a snapshot. A model with no price row adds nothing; never show a wrong number. **Off by default** (`settings.showCost`). **Prices are generated**: the block between the GENERATED markers is rewritten by `npm run update:pricing` from models.dev and a weekly workflow opens a PR — edit the mapping in `scripts/update-pricing.mjs`, not the rows by hand, and never fetch prices at build or run time. **No test hard-codes a price**: arithmetic is tested on synthetic rows through `priceUsage`, and anything that reads the real table computes its expectation from `MODEL_PRICING` — a literal `2.5` breaks the weekly workflow on the first real price change. **No price table and no per-user overrides in the settings** (ADR-163 addendum 3): a wrong price is fixed upstream on models.dev and arrives with the weekly PR. **The disclaimer under the toggle is part of the feature** — estimate, not bill; source models.dev with a link; the provider's invoice is authoritative — never shorten it into a footnote
- **No next-send estimate beside Send** (removed in ADR-163). Do not bring it back; the label answers the question after the fact
- **No role caption** — no `DU`/`PYTHIA` (ADR-129); the accent bubble vs. plain body distinguishes them
- **No template here** (ADR-140) — the template is a reference, not a fact about the generation; it rides the sources row under the answer. `turnTemplateCaption` still decides which turns carry it
- No per-message star button — favoriting moved to text selection (ADR-085); favorites still surface in the `#` navigator under "Starred"

### Merge links / Verknüpfungen (ADR-130/142)
- The inverse of Fork. A passage selected in an assistant answer is pointed at an **existing** conversation; that conversation's summary is surfaced inline at the passage
- **The link anchor IS the fork anchor** (ADR-142). `.p-merge-anchor*` is grouped into every `.p-fork-anchor*` rule — never restate a rule for one of them, or they drift (they already have, twice). Same for the two banners
- Only two things differ, both deliberate: the meta line keeps the **unlink** control (a link can be removed; a fork cannot be un-forked), and the header is the **`link` icon + `VERKNÜPFUNG`/`LINK`** — a noun naming the card, like `ABZWEIGUNG`, never the state `VERKNÜPFT`
- Created from the selection toolbar's **Merge** button (next to Branch, assistant content only), which opens the conversation search and records a `MergeLink` on the conversation holding the passage
- **Never open a modal to choose a conversation** (ADR-143). Use `view.pickConversation({ excludeId, placeholder, onPick })` — the same `.p-history` panel the header loupe opens, in pick mode. ADR-107 made it the single in-view conversation search; a `ConversationSuggestModal` is only for command-palette entry points, which can run with no view open
- **Display-only** — a merge never enters the system prompt. Do not add merge content to `ContextBuilder`
- Marks are `<pythia-merge class="p-merge-link">`: a **dashed accent underline**, never a third highlighter fill (yellow favorites and accent fork origins own that treatment). Keep it — since ADR-142 unified the cards, the mark is the ONLY signal of which kind of thing a tap will open
- The anchor `.p-merge-anchor` is `.p-fork-anchor`, solid accent rule included: target name, conversation summary, `N messages · MODEL · date [· outdated]`, regenerate, unlink, `Öffnen →`
- The link reads from **both ends**, like a fork: the conversation a link points at shows a `.pythia-merge-banner` naming every conversation that merged with it. The inbound list is derived on read via `incomingMergeLinks`, never stored as a back-reference
- Regeneration uses `generateSummary`, never `generateSummaryWithTitle` — merging must not rename the target

### Sources row (under an assistant answer)
```
Template: Podcast Summary
Vault: 1 Some Note
Web: 2 🌐 thetransmitter.org  3 🌐 sainsburywellcome.org     (🌐 = the `globe` icon, not an emoji)
```
- Rows always in that order — **from the user outwards**: the template is theirs and framed the answer, the vault notes are their own knowledge, `Answers:` (earlier answers of this conversation it cited, ADR-250) is their own conversation, the web is the outside and the only part that can rot. Also the order in which to trust them, and it puts the longest row last
- The vault row is **always** labelled `VAULT`; it is never relabelled when there is no web row. One label per row type
- **The template carries no number.** The numbers are citation indices matching the superscript chips in the prose, and nothing cites the template
- **Every reference leads with its source icon** (ADR-193, superseding ADR-153's `↗` and bracket rules): `SOURCE_ICONS` in `ui/icons.ts` — **every vault note is `VAULT_NOTE_ICON` (`library`)**, attached, auto-retrieved, cited or saved alike (ADR-212: what a reference *is* outranks how it arrived; an auto-retrieved pill stays distinct by `.p-wikilink--auto` and the missing ×, never by a second glyph) · `layout-template` template · `globe` web · `pencil-line` rewrite target — drawn by `appendSourceIcon`. A `[[Name]]` in a sent user message keeps its text and gains the same icon (`decorateNoteLinks`). **No `[[ ]]`, no `↗`**, in the reference row, the context box and here. The citation number stays first. Name colours are Obsidian's `--link-color` / `--link-external-color`. `tests/linkIcons.test.ts` fails on a bracket, an arrow or a literal icon id outside `ui/icons.ts`
- `.p-sources-label` is a **run-in prefix, never a column** (ADR-153): `Template:` / `Vault:` / `Web:` in the flow ahead of the first entry, colon added in code so a translation cannot drop it. **Do not reintroduce a label column** — `.p-sources-row` wraps, flex wrapping has no hanging indent, so a column aligns only each row's first line while charging its width on every line
- **Words for the row labels** (ADR-140): `Template:` / `Vault:` / `Web:` stay words; the icons (ADR-193) are on the entries
- `VAULT` lists the attached/auto-retrieved notes the model *cited*, not everything in context — it is the model's own claim, unlike `TEMPLATE`, which Pythia records

### Dates and micro-label rows (ADR-139)
- **One date format: `15 Sep 2026`**, one clock format: `04:39`. Both locale-independent — use `formatDate` / `formatClockTime` / `formatSummaryTimestamp` from `services/messageUtils.ts`. Never `toLocaleDateString` or `toLocaleTimeString` in the UI: the locale forms differ in order, punctuation and *width*, and these labels are drawn to a fixed mono rhythm. (`NoteWriter`'s ISO stamps are file data, not display — leave them.)
- An icon button sitting in a row of micro-label text needs `vertical-align: middle` **plus `position: relative; top: -0.09em`**. `middle` centres on x-height; these rows are caps and digits, so the icon otherwise sits ~1px low. Measured, and stable across sans/serif/mono faces

### Utility calls (`callUtility`) — ADR-158
- **A provider response is a list of content blocks.** Collect every `type === "text"` block and join; **never read `content[0]`** and infer from it. With extended thinking the first block is `thinking`, and a server-side tool use can precede the answer — both returned `""` and looked like "the model said nothing"
- `generateSummary`, `generateSummaryWithTitle` and `generateFavoritesSummary` are the only utility calls that run on the **conversation's** model rather than `fastModel`, so they are the ones that meet reasoning models and their leading thinking blocks
- **OpenAI's fast model reasons**, so small budgets send it `reasoning_effort: "none"` (ADR-264); without that a 15-token title comes back empty
- **A Mistral model that always reasons** (`alwaysReasons`) gets `UTILITY_MAX_TOKENS_REASONING` instead. `isThinkingModel` in `models/knownModels.ts` is the ONE rule for "reasoning is paid from max-tokens"
- `callUtility` returns `""` for *both* "no text" and "it failed". **A caller must never treat `""` as a silent no-op** — say something, or the next bug of this kind is unreportable

### Conversation summaries (ADR-141)
- Both summary prompts share ONE `SUMMARY_RULES` block in `services/BaseProvider.ts`. Never edit one prompt's rules without the other — that is why they are shared
- The contract: **substance, never the session** (no narrating what was done, produced, saved or inserted; no file names; no "as requested" — if the conversation produced a document, summarize what it *says*), **at most 5 sentences / 100 words**, **plain prose** (no headings, lists, bold or code)
- Do NOT lower `maxTokens` to force brevity — that truncates rather than shortens, and on a reasoning model the same budget pays for hidden reasoning. The sentence count is the contract; the cap is a safety valve
- `generateFavoritesSummary` is deliberately exempt — its `## Key learnings` structure is the point
- The fork and merge anchors show the summary **in full** (ADR-189, removing ADR-141's five-line fold, from both — they are one component). Do not bring back a fold or a scroll box; the prompt contract is what keeps a summary short, and ↻ regenerates an old long one

### Tables (ADR-131)
- Every rendered markdown table is wrapped in `.p-scroll-frame` by `decorateTables` and scrolls sideways when too wide, like code blocks and diagrams
- The table takes `width: max-content` with `max-width: 32ch` per cell. `max-width: none` alone does NOT widen a table — it sizes itself to its container (ADR-134)
- Cell text **wraps between words but is never split inside one**. `min-width: 8ch` is a floor so short columns are not crushed
- The rules must stay scoped under `.pythia-view` (ADR-065: core and themes load after the plugin and win a tie). What they actually override is Pythia's own `.p-ai-body` inherited into the cells — themes were blamed for the mid-word breaking for three ADRs and were never the cause (ADR-144)
- No sticky first column. The whole table scrolls as one piece
- **Hairline grid** (ADR-145): `1px solid var(--background-modifier-border)` on every cell, `border-collapse: collapse`, `padding: 3px var(--s2)`, and a 2px bottom rule on `th`. A full grid, not row rules — ragged multi-line rows make column tracking the problem, and a sideways-scrolling table needs vertical rules. **No header background**: a tinted row reads as a card (hard rules 3/4)
- Render non-message markdown through `renderRichMarkdown` so it gets this treatment too, never a bare `MarkdownRenderer.render`

### Glossary terms (ADR-136)
- Select a term in an answer and press **Define**. The lookup is a utility call, so it never enters the message list: no new prompt, no fork
- Resolution is **vault first, then the model given the passage**. No web tier, no API key
- The definition lives in the glossary note (`glossaryNote` setting), never on the conversation. **Do not add a `Conversation` field for terms** — the note is the only source of truth and terms are matched, not stored
- Every occurrence is marked in every conversation, via `repaintTerms` and a single alternation from `buildTermIndex`
- An entry also carries `aliases` — inflections and plurals **in the term's own language** (ADR-137). They are **stored, never derived**: a stemmer is language-specific, lossy on German compounds, and cannot be corrected by hand, which the note can
- **A translation is asked for, not waited for** (ADR-206). The lookup asks for the term's established equivalent in **English and the conversation's own language**, whatever the passage contains — ADR-149's "only languages the passage uses" is withdrawn: it made a cross-language form accidental, so "Kartellrecht" was marked and "cartel law" beside it was not. The guard against a form that marks unrelated sentences is a **quality bar in the prompt** (established, domain-specific, never a common everyday word), never a narrower scope. `translateDefinition` asks for the term alongside the definition and records `term_<lang>` in the same write, which backfills entries written before this — **never a person**, whose name is not translated. A recorded form is never overwritten and never goes stale with the definition; `newTranslation` is the ONE decision about whether to record one
- Cross-language equivalents are `translations`, not aliases (ADR-149) — each tagged with its ISO 639-1 code, because a flat list cannot say which language a form belongs to, and ADR-148 made that six languages rather than two. Matched and marked exactly like an alias. An entry also carries `context`: one verbatim sentence from the passage, because `defineTerm` explains "the sense that applies here" and the entry otherwise keeps nothing of the here. The model returns all four in one `DEFINITION:` / `VARIANTS:` / `TRANSLATIONS:` / `CONTEXT:` reply
- **One note per term** (ADR-150), in `<glossaryFolder>/Terms/`. Not a preference — **Bases rows are files** ("each row is a file, and each column is a property of that file") and Dataview inline fields attach to the *page*, so a term inside a shared note is invisible as a row, and a theme-filtered deck is exactly a per-term view. ADR-149's visible `Forms:`/`Translations:`/`Context:` labels are superseded; that format survives only in `parseGlossary`, the migration reader
- **Properties, not our own labels.** `aliases` is Obsidian's native property; translations are flat `term_<lang>` keys (properties have no object type, and a flat key is a Base column); `theme` holds `[[links]]` so the theme note gets backlinks. Never re-introduce a custom label for something a property can carry
- **`Conversation.theme === undefined` means *follow the conversation name*** — never a copy of it. Only the undefined case gets renamed when the LLM titles the conversation. Resolve with `effectiveTheme()`; a fork pins the source's resolved theme, so "inherited but changeable" is true
- **Rename conversations only through `plugin.renameConversation(conv, name)`** — the old name is needed before the assignment, and the theme note moves via `fileManager.renameFile` (which rewrites the `[[links]]`; `vault.rename` does not)
- **Writes merge, never overwrite.** A re-lookup adds themes and contexts and keeps a `manual` definition; only the anchor's regenerate replaces it. This is what makes a term met in several conversations one note
- **People are entries too** (ADR-151): `GlossaryEntry.kind` is `"term" | "person"`, undefined reads as term. One index matches both in a single alternation — never add a second pass or a second painter. People live in `<glossaryFolder>/People/` with `type: person`; only the folder, the resolver and the mark differ
- **The person mark is a solid faint underline; the person anchor is `.p-term-anchor` + `.p-term-anchor--person`** (double left rule, `user` icon, `PERSON` label). Never restate a `.p-term-anchor-*` rule for a person
- **`describePerson` leads with the passage and must decline rather than guess.** A person the model has never met is the normal case in a working vault, and a generated biography reads later as a recorded fact — which is why model-sourced person entries carry `source: model` visibly. Vault-first-then-model is a user decision (ADR-151), not a default to loosen
- **Do not build a flashcard reviewer, a scheduler or an export.** Pythia captures terms; browsing and drilling them is Bases' job. The note format is the integration surface (ADR-149/150)
- **A multi-word form is the normal case, and it is matched as one** (ADR-207). German merges what English separates, so nearly every English equivalent of a German term is a phrase. The gap between two words of a form matches **any run of whitespace or a hyphen** (`cartel law` · `cartel-law` · a soft line break), and `repaintTerms` runs the alternation over the **whole body's text**, not node by node — a phrase split by `**Cartel** law` or by the end of a favorite paints as one mark per node with the same `data-term`. Skipped regions (code · links · citation chips · another term mark) are **masked to a same-length filler**, never omitted, so a match can never straddle one. **A loosened matcher needs `surfaceKey` on both sides** — registration and `canonicalTerm` — or the mark carries a `data-term` no entry answers for and a tap does nothing, silently. The boundary lookarounds are NOT loosened: `Zählerstand` still does not match `Zähler`; German compounds are answered by stored variants (ADR-137)
- A mark records the **canonical** term in `data-term`, not the form that matched, so tapping "Zählern" opens the entry filed under "Zähler". Use `canonicalTerm`; never assume `match[0]` is the term
- Marks are `<pythia-term class="p-term">`: a **dotted faint underline**, the quietest of the four mark types because it is the only one that repeats
- **A mark never wraps the whitespace between two blocks** (`isBetweenBlocks` in `ui/HighlightPainter.ts`): its padding turns the gap into a strip of ink
- **Marks nest, and the innermost one owns the tap** (ADR-157). A term may sit inside a favorite, fork origin or merge link — only term-inside-term is refused. Resolution lives in `ui/markTap.ts`: never reintroduce a fixed type order, because the outer mark stays tappable along the rest of its span while the inner one has nowhere else to be tapped. `resolveMarkTap` matches `.p-term, .p-person` — a person mark opens the same anchor
- `repaintTerms` calls `body.normalize()` after unwrapping: a term is matched **within one text node**, and unwrapping a mark leaves its text split, so a term straddling the seam would silently stop matching
- The anchor opens **immediately after the tapped mark** (`markEl.after(anchor)`), exactly as the fork and merge anchors do (ADR-156) — never after the mark's paragraph. Placement is part of being the same component; a card at the end of a paragraph is a footnote, and a repeating mark makes the distance ambiguous as well as long
- The **anchor** is not quiet: it matches `.p-fork-anchor` exactly (accent left rule, accent icon, `--text-muted` 600 label, 11.5px title, shared `Öffnen →` control). Only the rule's stroke varies across the three — solid fork, dashed merge, dotted term (ADR-138). Quietness belongs to marks, which repeat; not to anchors, which do not
- **A mute definition has two exits, and neither touches the definition's protection** (ADR-208). **"Anderer Sinn"**: a one-line field in the anchor whose text is appended to the lookup prompt as a correction — **never stored**, a one-shot layer like ADR-177's template, and never offered for a person. **"Diskutieren"**: a conversation forked from the ENTRY, not from a conversation — the term note rides as an **attached note** (never copied into prompt text), the passage as `forkedFromSelection`, the composer **prefilled but unsent**, `theme` pinned to the term. The header's *In &lt;Begriff&gt; sichern* then distils it into a `## Discussion` section through `termDiscussionPrompt` — **never `generateSummary`**, which would write the conversation's tangents into the note
- **The anchor shows the discussion under the definition, in full** — no fold and no scroll box (ADR-189), sharing `.p-term-anchor-label` and `.p-term-anchor-body` rather than restating them. **Never translated** (unlike the definition, ADR-166): it is the reader's own prose in a language they chose, so the label names its language when that differs from the anchor's instead of the text changing under them
- **The discussion is a section, never the definition.** The two answer different questions and a re-lookup may replace only the definition; a discussion is dropped by nothing and **replaced outright** by the next one. The heading is English and **comes last**, so an older note parses unchanged and everything after it is the reader's. `saveDiscussion` **hydrates before it writes** — a bare `{ term, discussion }` would let `mergeEntry` replace a model-written definition with an empty one. And **`entryFromFrontmatter` must carry every body field** (#375): `save` merges a fresh lookup into what it returns, so a field it does not read is a field the next re-lookup deletes — test the composition `save` performs, never `mergeEntry` with an `existing` you built yourself. The rule lives in `ui/termDiscussion.ts` behind a host seam, not in the header
- A glossary definition never enters the system prompt, for the same reason a merge link does not
- **The anchor shows the definition in the conversation's language** (ADR-166): the instructed language, or under `auto` the language of the tapped answer (`displayLanguage`). The stored definition is never rewritten for this — a translation is cached in the note as `definition_<lang>`, valid while `translated_from` equals `definitionHash(definition)`; an edit or regenerate makes every cached language stale and the next translation clears them (`applyTranslation`). The anchor never shows the untranslated text first: a faint `Translating to EN…` placeholder, then the translation with `translated from DE` in the meta line — for a hand-written definition too. Term titles and context quotes are never translated: one is the word in the text, the other a verbatim attestation
- Language detection is local and returns `null` rather than guess (`services/languageDetect.ts`, function words, winner needs ≥2 hits and 1.5× the runner-up). A new entry records `language`; an old one is detected when needed

### Output language (ADR-148)
- **One setting, both halves.** `outputLanguage` instructs the chat answer *and* every utility prompt. Adding a new prompt anywhere means routing it through `BaseProvider.languageLabel(conversation?)` — a prompt that skips it is the bug ADR-148 fixed, reintroduced
- Six values: `obsidian` · `auto` · `de` · `en` · `it` · `es`, listed once in `OUTPUT_LANGUAGES` (`models/types.ts`) and labelled once in `ui/languageOptions.ts`. **Never hand-write the option list a second time** — the global setting and the per-conversation override must name the same languages in the same order
- **`auto` adds no instruction at all.** Do not "improve" it into a sentence like "respond in the conversation's language": a model with no language instruction already does that, and one holding a sentence about languages has something to reason about
- **One exception: `defineTerm` and `describePerson`** (ADR-166). Their prompt is English, so silence made the model answer in English whatever the passage said, and the note kept it. Under `auto` they say "write the definition in the language the passage is written in" (`BaseProvider.definitionLanguage`). Do not extend the exception to chat or to other utility prompts without the same reason
- `obsidian` follows Obsidian's UI locale into any of its ~30 languages, not just the four offered — `LANG_LABELS` is deliberately wider than the dropdown. An unknown locale falls back to English, never to `auto`
- Resolution is conversation override → global setting; `Conversation.outputLanguage === undefined` means *inherit*, and the modal's `Standard` option must keep writing `undefined` rather than copying the global value in
- The **prompt optimizer is exempt** — it rewrites the user's own prompt, and translating that would destroy what it was asked to improve

### State fills on touch (ADR-155)
- **Never `transition` a fill that communicates state** — a selected segment, an active toggle, a pressed control. It must be true at the moment of the tap; on iOS WebKit a transitioned `background-color` started from a class toggle in a touch handler may not paint until the next composite, and the user sees the old state until they scroll. Decorative transitions (opacity on a hover-revealed control) are fine
- **`:hover` rules belong in `@media (hover: hover)`.** iOS keeps `:hover` on the last-tapped element, so a hover fill sticks to exactly the control the user just pressed — and `--background-modifier-hover` next to an accent selection reads as a second selection

### Vault context and related conversations — through Schreibstube (ADR-223/224)

- **Pythia runs no model and keeps no index.** Which notes answer a turn and which conversations are related are asked of Schreibstube through `services/schreibstubeLink.ts`, the one reader of `app.plugins`; it asks every time and answers `[]` on any failure. `main.ts` exposes `ownsEmbeddingModel = false`, which Schreibstube reads to stop pausing its own engine on a phone. **Do not bring a model, an index or a similarity floor back into Pythia** — a second engine on a phone is the memory problem ADR-224 removed
- **No fallback.** Without Schreibstube, vault context draws no notes and the related list is empty; the settings row and the toolbar notice say so. That is the designed state, not an error to paper over
- **What Pythia still decides lives in `services/vaultContext.ts`**, pure and tested: the search text (`retrievalQuery`), the scope (folders to draw from; never the conversations or scratch folder) and the opt-out (`pythia: false`, explicit only, read fail-open). `VaultContextService` applies them to what Schreibstube found; a new rule about what may be sent goes there, not into the link
- **An auto-retrieved note is not an attached one** (ADR-183). It gets `AUTO_NOTE_BUDGET_CHARS`, not the manual budget, and none of the attach-a-note warnings — the user cannot remove a path they never added

### Notes sent, and note citations (ADR-265)

- **Vault context changes its notes per turn, and the model is told so.** `<earlier_notes>` in the system prompt names the notes earlier answers had and this request lacks; without it the model calls its own correct citation invented. Never put that list under the answers in the history: the model copies a line it sees under every answer
- **`Message.sentNotes` is what the request carried**, reported by the provider (`onNotesSent`), not what was attached or cited. Absent = unknown, and then nothing is checked; `[]` = none
- **A note citation is checked once, on the text, before it is stored or written** (`checkNoteCitations`: send, comparison, note tools, Ablage), after charts are spliced in, whose offsets count the streamed text. Removed ones get a Notice, never silence

### Conversation search (ADR-168)

- **One matching rule, in `services/tokenMatch.ts`.** `matchStrength` is graded (exact 1 · prefix .9 · infix .6 · reverse .5), never boolean — the caller multiplies IDF by it. The length floors are load-bearing: without them a 2-char stopword reverse-matches every long query and the result set becomes the corpus. **Never hand-roll a second comparison** — `bestMatchSnippet` shares it, or a row surfaces on a compound hit with no snippet to explain it
- **A loosened rule needs a relative floor.** `score > 0` is not a filter once weak matches exist; a floor must be **relative** to the best result — IDF moves with corpus size, so an absolute cut-off means different things in different vaults. (The title search of ADR-223 requires every typed word, so it needs none; `applyRelevanceFloor` was removed as unused in the 2026-09-28 review.)
- **Results are always conversations.** Widening adds a *field* (`notes`), never a second corpus: scores from two corpora are not comparable, and a note row would have to answer to pick mode, the fork indent and the delete control. **Do not add vault notes, glossary entries or templates as result rows** — Obsidian's own search is one keystroke away
- The note dimension is `attachedNotes` + vault `sources` + `templateId`, **deduped, attached and cited weighted the same**, and it costs **no vault I/O** — the paths are already in `data.json`. Note *bodies* are deliberately not searched (engineering-review #266)
- **`Conversation.name` has no special case any more.** The old "title hit ×3" is `FIELD_WEIGHTS.title`; a new field is a weight, not an `if`
- **The chip announces what the user did NOT ask for.** Auto-widening (< 3 hits, non-empty query, not picking, no typed scope) shows the group header, a `via <note>` line per row and the ADR-109 chip; a typed `note:` shows the `via` line only. Never widen silently — a widened row does not contain the query anywhere the user can see
- An unknown `word:` prefix is **literal text, never a failed command** — a colon in ordinary search text must not become a silent filter
- **The snippet is the expensive part, not the ranking** (ADR-170, `scripts/bench-search.mjs`). Ranking the whole corpus costs <1ms; re-tokenizing message lines for every rendered row cost 398ms per keystroke at 500 conversations. Line tokens are cached lazily on `ConversationFields.lines`, and `bestMatchSnippet` **requires** the fields — never add an overload that takes only a conversation, or the uncached path survives
- **`SEARCH_RESULT_LIMIT` caps rendered rows at 20**, applied in `searchConversations` so the panel and the palette modal inherit it together. A short query matches a share of the corpus, so an uncapped list makes cost a function of vault size. The cap is applied AFTER the widen decision and can never change it
- **`ScoredField` names the keys that are scored**; `lines` is a cache and must never join `FIELD_WEIGHTS`. The compiler enforces it

### The search field's boundary (ADR-198)
- **The row IS the control.** There is no box around the field — the panel is already one — so `.p-switcher-search`'s bottom rule is the whole affordance and is held to WCAG's **3:1**. `--background-modifier-border` is a divider between surfaces and drew it at **1.23:1**; never use it here
- **`--p-field-rule` is mixed from `--text-normal`**, never a named colour and never a border token: a plugin does not get to know the theme, so the rule derives from one the theme must define
- **Two percentages, 53% light / 42% dark**, because white sits at the end of the luminance scale and a dark ground does not — one mix lands at 3.1:1 on one and 2.2:1 on the other. `.theme-light`/`.theme-dark` are Obsidian's own body classes
- **Focus thickens the rule to 2px accent and does nothing else**, on the row (the loupe and ✕ are part of the same control), never a ring — `.p-history` clips its top edge. The pixel comes out of the padding so the row never moves, and there is no transition (ADR-155)
- `tests/searchField.test.ts` recomputes the contrast from `tests/fixtures/themeGrounds.ts` (measured grounds for the default theme and Klartext), so lowering a percentage fails. It is evidence for two themes, not a proof for all — the fixture says so

### Conversation panel search row (ADR-152)
- `.p-switcher-clear` (✕) sits after the input and is **hidden until the field has content**. It prevents `mousedown` so it cannot steal focus from the input — on a phone that dismisses the keyboard mid-search
- **Auto-focus the input on desktop only.** On mobile the soft keyboard overlays the webview, so focusing on open hides the last conversations behind it. `Platform.isMobile` gates it
- **A row opens through `attachTap`, never a bare click** (ADR-258). The row closes the panel, and a click would let the rest of an iOS tap act on the chat it uncovered. That was NOT the iPhone freeze and reload ADR-258 was written for: that was a Vizardry canvas in sketch mode, which WebKit took 16–24 s to paint (ADR-258 addendum). A code block that another plugin renders in an answer is part of what Pythia draws.
- Pad `.p-history-list` with `padListAboveKeyboard()` from `ui/keyboardInset.ts` — **never re-derive that arithmetic locally**. The copy that did dropped `MIN_KEYBOARD_INSET` and padded the list at rest (ADR-152)

### Model comparison (ADR-160)
- Entry point is the **long-press on the last user bubble**: the bar reads `✕ Delete · ⇄ Compare · Cancel`. There is no other entry point and it only ever re-runs the **last** user turn — never the input draft
- **The invariant: while a comparison is pending, the conversation ends with the user turn.** `startComparison` moves the existing answer out of `messages` into candidate 0. Never add a "pending" flag to `Message` or filter history at send time — the send path works unchanged *because* the answer is not in `messages`
- Candidates run **sequentially** through `llmRouter.streamMessage` on a `{ ...conv, provider, model, writeMode: "none" }` clone, using the view's normal streaming state (Stop works). Do not add parallel runs without giving `BaseProvider` a per-request abort controller first
- **Keep appends the chosen candidate and keeps the others ON it as tabs** (`Message.alternatives`, ADR-219, revising ADR-160's forks, which hid them). No fork is created; old comparison forks stay forks. `AnswerTabsController` (owned by `ComparisonController`) draws the card's own tab strip above the answer — never a second tab strip. Favorites and merge links on a non-kept answer stay on the conversation under its id and are painted on its tab
- **Only the kept answer is history.** `alternatives` never reach a model, search, the archive or a saved note (D-59); a provider maps history to `{ role, content }` and a test fails if a tab reaches the request
- **"Use this answer" switches only while it is the LAST answer** (`canSwitchAlternative`, the Retry rule of ADR-162) — each answer keeps its id, the tab order stays. No fork from a tab (D-60)
- **A tab is an answer by its own id** (ADR-225): the tab on screen carries `data-msg-id`, so a star, pin or link made in it belongs to it; **no Branch from a tab**. A **jump** to an answer (favorite, pin, merge link, message) goes through `findAnswerEl`, which brings a tab not on screen up first. Anything that removes an answer or asks what points at it reads `answerIds(msg)`; Retry is withheld on an answer with tabs
- **Send is blocked** while `conv.comparison` is set (`comparePending`). Discard restores candidate 0 verbatim
- The card reuses the fork anchor's grammar (accent rule, mono caps label); the active tab's fill is state — no transition (ADR-155). Model picking uses `suggest/ModelSuggest.ts`, never the header popover, which would change the conversation's model

### Token limit support (ADR-162)
- **The stop reason is a fact, not a detail.** Every provider sets `RoundResult.truncated` (`max_tokens` / `length`) and `BaseProvider` passes `StreamFinish` to `onComplete`. A new provider that maps every stop to `"done"` reintroduces the bug: a cut-off reply that looks finished
- **One rule: `maxTokensAdvice` in `services/settingsAdvice.ts`.** The modal's advice line, `SendHintController` and `TruncationController` all read it. Never compare against `DEFAULT_MAX_TOKENS_REASONING` in a controller
- **The fix is offered, never applied.** `clear` (drop the conversation's override so it follows the model again — principle 6) when that is enough; `pin` only when the global setting is the low value. No auto-bump on model switch
- **Actions only on the last answer.** Continue and Retry rewrite what comes next, not history. Retry is withheld when a star or merge link sits on the answer; it goes through `spliceExchange`, the one exchange-removal function
- **An empty reply always says something** (`noticeEmptyReply`). An empty *truncated* reply names the budget — that is the reasoning-model case
- Model rows show `MODEL_PROFILE` tiers (speed · depth · cost, 1–3) — tiers, not prices; the test requires one per catalog entry

### The conversation history limit (ADR-171/172/174)

- **The cost is bytes, not conversations** (ADR-174). The whole `data.json` is rewritten after every message and a synced vault moves all of it again, so a hundred long conversations outweigh a thousand short ones. Thresholds live in `services/storageSize.ts` and are **measured** — re-run `scripts/bench-store.mjs` before changing one, and record the numbers. The settings tab always prints the size under the limit; the `Notice` fires once per load and only at `high`, because a warning repeated after the user has acted on it is how people learn to dismiss warnings
- **The browse listing pages at `BROWSE_PAGE_ROWS = 50`** and `show more` **appends** — search has been capped since ADR-170, and the empty-query listing was the one surface whose length was the whole corpus. A source and its forks are always drawn together, so a page may overshoot; the fork indent means nothing across a page break
- **`forksBySource` is built once per list build** and both readers share it — the ⑂ badge is its `length`. Never re-introduce a `filter` over the corpus inside the row loop: that is what made drawing the list quadratic (528ms at 5 000 conversations)

- **The limit archives before it deletes, and the order is the rule** (ADR-172). `applyCap` writes each removed conversation to a note through `NoteWriter.archiveConversationNote`, and drops **only what was written** — a failed write keeps the conversation and leaves the list over the cap. Never reorder this into drop-then-archive, and never let a failure fall through to the delete
- **`archiveBeforeEviction` is ON by default.** The user this protects is the one who never opens the settings. `createNote` (which refuses an existing path) plus `archiveNotePath`'s suffixing means the archive can never overwrite a note — two conversations may share a name and a day
- **The delete dialog offers it too** (ADR-173): `Archive` (`mod-cta`, leading) · `Delete` · `Cancel`, both one tap. A choice in the dialog, never a remembered setting — `archiveBeforeEviction` is for the automatic path, where nobody is present to be asked. `ConversationService.archiveConversation` returns false when the note could not be written, and the caller then does **not** delete
- **Every eviction outcome speaks**: archived · removed-because-archiving-is-off · could-not-archive, each a `Notice`. Silent eviction is the bug these two ADRs are about
- **"No limit" is an empty field, not 0** (ADR-172). `0` stays the stored form; `capFieldValue` and the field's `read` in `ui/conversationCapSetting.ts` are the only two places that know it. The message cap follows the same convention — never let one pane carry two "unlimited" spellings
- **`maxConversations` deletes conversations. It is not a cache size.** Only `saveConversations()` applies it: `persist({ evict })` defaults to **off**, so a settings write or a secret write can never evict. Never flip that default back
- **Lowering the limit asks first.** `ConversationCapModal` names the count from `countEvictions` — read from `partitionEvictions` itself, never a second copy of its protection rules — and what survives (starred · open in a leaf · merge target). Escape and the outside press are "no"; a cancelled dialog restores the stored number in the field
- **No numeric settings field commits per keystroke.** `onChange` fires per character, so lowering "200" to "0" passes through 20 and 2 — that is what deleted a vault's conversations. Every numeric field goes through `bindNumberSetting` (`ui/numberSetting.ts`), which commits on blur or Enter and restores the stored value on a rejected entry; `PythiaSettingTab.hide()` flushes the field the user is standing in, because closing the tab destroys the input before `blur` fires. `settings.ts` holds no `parseInt`, and a new field is a rule object, not another hand-rolled parse
- A rejected entry never clamps. Storing a number the user did not type is how "0 means unlimited" became "2"

### Templates (ADR-177)

- **Creating a conversation from a template writes its fields onto the conversation** — that conversation *is* the template. Unchanged, and correct
- **Applying a template to a conversation that is already running writes NOTHING.** `armPendingTemplate` snapshots it onto `conv.pendingTemplate`; `applyPendingTemplate` layers it over a clone for one send; the layer clears on a committed answer. Never go back to assigning `conv.model`/`conv.systemPrompt`/… on this path — nine permanent fields for a one-turn instruction is the bug this ADR fixed
- **A snapshot, not the template's path**: an edit to the template file between arming and sending must not change the turn (same reasoning as ADR-163's cost snapshot)
- **Cleared on a committed answer, not at send start** — an errored or empty reply leaves it armed so the retry is the same shape
- `resume_mode` deliberately does **not** apply on this path: history selection is a property of the conversation, not of one answer
- The armed template is visible as the leading `.p-wikilink--template` pill and as the template toolbar button's `.is-active` fill (same state as the research globe), and `Message.templateId` records the template that actually shaped that answer — which is what the field always claimed to mean

### Rewriting a passage (ADR-178)

- **The user picks the target, never the model.** There is no `rewrite_selection` tool and there must not be one: a tool means re-finding the passage by its text at write time, which is how the wrong paragraph gets overwritten. The range is captured from the editor when armed
- **A target is a range PLUS the text that was in it**, and `targetState` compares them **exactly** — no trimming, no whitespace normalization. `stale` and `gone` refuse the write and say which; the answer stays on screen to paste by hand
- **The answer is a proposal.** Nothing is written when it arrives; *Replace in note* is a separate press. A write that can destroy content is its own operation, and here it would destroy the user's own prose
- **Write through the open editor when possible** — `editor.replaceRange` is one undo step, and undo is the real safety net. A closed note is opened first, never written blind
- **Armed until applied or dismissed**, unlike ADR-177's one-shot template: a rewrite is iterated ("shorter"), so every answer while it is armed is another proposal for the same passage
- The passage rides in the **message**, not the system prompt, so a follow-up turn can still see what is being rewritten

### Model suggestion (ADR-181)

- **The model rates, Pythia picks.** The optimizer reply ends with `DIFFICULTY: light | standard | deep` (same call, no second request); `recommendModel` maps it to the cheapest adequate model of `settings.defaultProvider` by `MODEL_PROFILE` + `MODEL_PRICING`. **Never let a model name a model** — it does not know the catalog, the prices or the keys
- **A model tuned for one field (`specialist`) is never suggested**, and one the user chose is never suggested away (ADR-264)
- **Offered, never applied; one send, never written.** `.p-model-hint` beside Send; tap accepts, tap again withdraws. `layer(conv)` clones for the next send and `applyPendingTemplate` runs over it, so a template's model wins. Spent on a committed answer, like ADR-177. Never assign the suggestion to `conv.model`
- **Cost as a tier, never dollars** (ADR-163) — the chip carries `tierDots`, not `≈ $`
- **No suggestion** when a template pins the model, a PDF meets Mistral, the current model is adequate and not dearer, or a downgrade's cold send costs more than staying on the cached model (`sendCost`) — measured from the price table, not guessed
- **The answer names the model that answered**: `turnConv.model`, never `conv.model`, for the message, its cost snapshot and a stream error (#305)

### Fork from favorites (ADR-255)
- **A snapshot, never a live link.** `Conversation.forkedFromFavorites` holds the source's favorites summary as it was; a newer one in the source is OFFERED on the fork's pill (↻, `seedState === "outdated"`) and taken only on the tap (user decision, D-81). Never make the fork follow on its own
- **Never deleted.** The pill's × sets `off` (kept, not sent) and + sends it again: once the source is gone the snapshot is the only copy, and it is what `forkKind` reads. A fork's fields go into `createConversation({ fork })` — complete in the first write, never assigned after it
- **The leaf that shows it.** A fork opens in `viewShowing(sourceId)`, a command acts on `commandView()` — never "the first Pythia leaf" (`activateView`) when a conversation names the leaf. Both reveal the leaf before acting
- **Inherited by a branch, not a kind.** A passage fork of a fork from favorites carries the snapshot (its `fromId` names the original source, read through `seedSourceId`) but stays a passage fork — `forkKind` says "favorites" only for a fork with no passage
- **After the regenerate, check again** (principle 7): the leaf still shows the source, and `needsFreshSummaryToFork` still says no — else stop and say so. One fork in flight per view
- **Its own prompt block, never `forkedFromSummary`.** `ContextBuilder` reads `summaryText ?? forkedFromSummary`, so a carried summary vanishes once the fork is summarized; `<forked_from_favorites>` does not. The fork carries the favorites summary ONLY — not the source's conversation summary, not a passage
- **Action items are optional** (ADR-141): the instruction says "if the block lists action items", and calls them open points, never instructions. Never write a rule that assumes the section
- **Forked from a current summary.** `favoritesSummaryStale` (the favorite-id fingerprint stored on `favoritesSummary.favoriteIds`) is the card's outdated rule; `needsFreshSummaryToFork` is the fork's, stricter: a summary without a fingerprint is regenerated too, because it cannot show a removed favorite. An empty reply stops the fork
- **`forkKind` is the one "is this a fork from favorites?" rule** — the navigator's fork tree (★) and the conversation panel read it

### # Navigator
- Trigger: `#` button, bottom-right, floating above input
- Opens upward as popover, width 260px, max-height 384px
- Sections: **Forks** → **Merged** (only when the conversation has merge links) → **Starred** (bookmarked messages) → **All prompts** (every user message)
- Closes on outside click or item tap
- No separate Favorites row anywhere — fully consolidated here

### Input area
```
[ composer (contenteditable) 2→5 lines, then scrolls ][  → ]
[ attach ][ save ] _____________________ [ ⚠ hint ]   [    ]
```
- **Enter writes a line break; Cmd/Ctrl+Enter sends** (ADR-175). The rule lives once, in `ui/composerKeys.ts` — never re-derive it in a keydown handler, and never let a send fire while `isComposing` is true. The placeholder names the shortcut on desktop only
- **The composer is a `contenteditable`** (`ComposerField`, ADR-213): transparent, no border, `--font-monospace`, 12px, `pre-wrap`. **It reads as the text a textarea held** — `composerText`, where a chip is exactly its `[[Name]]`. Never read `el.textContent` or `innerText` for what is sent: both give the chip's label and lose the link
- **Edit it through `ComposerField`, never the DOM directly** — `replaceRange` / `insertAt` go through `execCommand`, the only edits that enter the native undo stack, and undo is how a deleted chip's note comes back. No JS resize: `min-height`/`max-height` do it
- Toolbar icons: inline SVG, `pb pb-icon` (24×24px)
- **No minimize control** (ADR-263): the input is always shown whole
- **Send is the right end of the input** (ADR-261): `pb pb-primary is-edge`, full height, flush to the edge, a glyph with an `aria-label` and **no caption**. Pale while the field is empty, error-filled with a square while streaming (`.stop`), a spinner while optimizing. Paint it only through `paintSend`; its fills are opaque and never fade
- **The pocket around Obsidian's ✕ is measured** (44px, 8px from the right and above the keyboard): Obsidian reports nothing about it. It applies only on an iPhone with the native interface and the keyboard open, never in the left drawer. Never put a control in that corner
- **Every button's fill and label are set at (0,3,0)+ by its role** (ADR-187/188/190). `tests/buttonRoles.test.ts` and `tests/obsidianCascade.test.ts` fail in the forbidden direction
- **The send shortcut goes through the view's `Scope`** (`ComposerSend`, ADR-187), because Obsidian's keymap sees Cmd+Enter before the composer. Never move it back to a bare keydown handler alone

### The settings tab (ADR-209)

- **One axis: scope.** Nine sections in this order — **Connections** (the four keys) · **New conversations** · **While answering** · **Prompt optimizer** · **Vault context** · **Notes Pythia writes** (+ **Glossary**) · **History and storage** · **Links and shortcuts** (ADR-241) · **Troubleshooting**. `settings.ts` holds the order and nothing else; each section is a module in `ui/settings/` over one `SettingsContext`, except Vault context, in `ui/vaultContextSettings.ts`
- **Adding a setting means deciding which section's one-sentence remit covers it.** If none does, that is the finding — the old tab's answer was "Behaviour" or "Features", which is how ten unrelated rows landed under one heading and how `customInstructions` and Debug mode ended up rendered *inside* the old embedding block by accident
- **Only "New conversations" rows are overridable, and every one of them says so** via `overridable()` — the user-facing half of principle 6. A row there without the sentence, or a row elsewhere with it, fails `tests/settingsIA.test.ts`. A gated row shows `paramUnsupportedSuffix` instead, because a control the model ignores is the more urgent fact
- **Every section opens with one sentence** through `section()`, which is also the ONE place `setHeading()` is called. **Never `createEl("h3")`** in settings code, and never a second heading mechanism — the tab had two and they do not render alike
- **A folder lives with the feature that writes to it.** There is no "Vault folders" section: templates and the default notes folder sit with the notes, the archive folder directly under the toggle that writes to it, the folders to draw from in the Vault context section.
- **One model row, for the provider chosen above it**, rebuilt rather than mutated when the provider changes. Another provider's model is reached by switching the provider, and the row's description says so
- **No search field, tabs, folds or "Advanced" section** (D-44), no price table (ADR-163), and no `h2` title — Obsidian already titles the tab

---

### The `#` note link in the composer (ADR-211)

- **The link is drawn as a chip** (ADR-213): `.p-composer-chip`, the vault-note icon and the name, one atom to Backspace and undo. **It reads as its `[[Basename]]`**, so everything below — the count, the send, the model — is unchanged. Only a token Pythia tracks is a chip; a link the user types stays text. Copy yields the link; paste is text only
- **Dragging notes from the vault onto the composer is a `#` pick** (ADR-214): same `ComposerAttachments.attach`, same chip, placed where it was dropped. `dragManager` is private API — read it only through `itemsFromDraggable`'s `instanceof` checks, with the drag text as the fallback, never trusted raw. **⇧ (macOS) / Alt keeps meaning "open in this tab"** — the composer does not claim that drop
- **Picking a note leaves `[[Basename]]` at the cursor.** Not `#Name`: the user bubble renders markdown and **Obsidian paints `#word` as a tag**, which cannot contain spaces — `#Q3 revenue` would render as a tag chip plus a stray word. A wikilink also renders in the sent turn as a link that opens the note
- **A token is matched by the LITERAL text Pythia inserted, never by a pattern.** A basename may contain spaces and brackets, so no regex can say where `[[Q3 revenue]]` ends in a sentence that continues after it. This is also why the wikilink form is safe — Pythia never has to tell a link you typed from one it wrote
- **Presence is counted, not tested.** Two notes in different folders share a basename and therefore a token; deleting one occurrence detaches one note
- **It is a SYNC, not a one-way detach.** An undo that brings a link back re-attaches its note. Cost is one string scan per note this composition attached — never the vault (principle 5)
- **Tracking clears on send.** The note stays in `contextNotes` (conversation-scoped, unchanged), but its link left with the message — which is what stops an edit three turns later detaching a note earlier answers were built on. Afterwards the pill is the only handle
- **Every surface that detaches a note must call the hook.** The reference pill AND the context inspector; without it the inspector's removal silently undoes itself on the next keystroke
- **`InlineSuggest` stays out of it** — it removes its own `#query` and leaves the cursor there, which is where the link goes

### Charts in an answer (ADR-210)

- **The artifact is a fenced ` ```pythia-chart ` block inside `Message.content`** — never a field on `Message`. That is what makes a chart persist, re-render, copy, and travel verbatim into a saved or archived note. A marker plus a stored field was considered and rejected for exactly that last reason
- **`parseChartSpec` is the ONE validator**, shared by the `render_chart` tool and by the card rendering a block the model wrote itself. Every rejection **names the offending field** — a series/categories mismatch names BOTH lengths — because the string goes to the model and has to be actionable. **Caps are named, never silently applied**, and the spec is **built fresh, never spread**: an unknown key, a hardcoded series `color` above all, must not reach `Message.content`, where it would survive into a vault note and defeat the theme for good
- **The chart replaces a table by DEFAULT, never by decree.** `CHART_WHEN_INSTRUCTION` sits after the conversation's system prompt and after the user's custom instructions, so a flat "never" would be the later and louder voice — the rule carves the user out explicitly (*if they ask for the table as well, give them both*) and says it is about duplication, not about tables. A rule Pythia wrote must not outrank what the user asked for
- **The tool is the validating door, not a second mechanism.** It earns its place by returning a reason the model can act on in the same turn. `render_chart` is gated on **neither `writeMode` nor research** — it writes nothing, and has to reach a comparison run and a conversation with research off
- **A chart lands where the model paused to ask for it.** `BaseProvider`'s `fullText` and the view's token sink consume the same stream and `handleToolCalls` runs BETWEEN rounds, so the characters emitted so far are exactly the text before the call. `ToolCallController.begin()` owns that counter. **Never splice inside `BaseProvider`** — it changes the loop all three providers share, for a worse position
- **The commit path uses `content`, never `fullText`**, and `if (!content)` is the empty check: a turn whose only output is a chart said nothing in words and would otherwise be dropped. The **title prompt keeps `fullText`** on purpose — a title comes from what the answer said
- **The card sets `data-decorated` FIRST.** The code-block processor names its container `.block-language-pythia-chart`, which `decorateCodeBlocks`' diagram branch matches and `stampSvgSize` would pin to a fixed width
- **Responsive, deliberately unlike ADR-004.** A diagram pans because Mermaid decided its size; we decide, so a chart is laid out to the width it is given and re-laid out on resize. Too many categories are thinned, never scrolled
- **The chart is named once on screen** (ADR-236): the card's head row carries the title, the on-screen SVG does not (`renderChartSvg(…, false)`). The exported PNG has no head row, so *Copy image* draws a titled SVG of its own. Never draw the title in both places again
- **A new chart must be worth drawing** (ADR-236): `chartWorthDrawing` refuses, at the `render_chart` door only, fewer than 3 values, a bar chart with fewer than 3 different values, a line or pie that is all one value, an empty bar in a one-series bar chart, and a bar under 2% of the tallest (a sliver — and usually a different measure). One measure and unit per axis is a PROMPT rule: it cannot be read off the numbers. The refusal goes to the model with what to write instead. A block the model writes itself is held to the same rule **at commit**: `commitAnswerCharts` (the ONE commit step, send and comparison) turns a refused block into the table of its data. **Never apply it to the render door or to a stored message**: a rule about taste must not turn a chart already in a note into an error card
- **Every bar keeps a name** (ADR-236): a category label that does not fit is shortened with `…` (`fitLabel`), whole in the SVG `<title>`; labels are thinned only when a slot holds fewer than `MIN_LABEL_CHARS`
- **A bar chart's axis always includes zero.** A bar's length reads as magnitude, so an axis starting at 90 turns a 2% difference into a doubling. A line chart keeps its own range; a `null` breaks the line rather than being bridged
- **Colour lives in `ui/chart/palette.ts` and nowhere else.** Swatches are derived against the live theme ground and published as `--p-chart-cN` on the `<svg>` root; `tests/chartRules.test.ts` fails on a colour literal anywhere else under `ui/chart/`. **Series 1 is not `var(--color-accent)`** — hard rule 6 is about accent-*coloured surfaces*, and a user-chosen accent would collide with whichever neighbour shares its hue
- **The PNG exists because a CSS custom property does not cross the `<img>` boundary.** The export clone is painted by attribute, taking each swatch off the root's inline style rather than through the CSSOM. `ClipboardItem` gets an **unresolved promise** — awaiting the blob first spends the user gesture and the write fails on iOS alone. The text fallback ships and is never hidden on mobile
- **One clipboard helper**: `ui/clipboard.ts`. Four legacy sites are grandfathered in `tests/chartRules.test.ts` and that list may only shrink
- **A card shows its data as a chart or as a table, and the switch writes nothing** (ADR-254). The table is `chartTableRows` — the ONE reading of a spec as a table, which `chartAsTable` is built on — drawn as text, never Markdown, and framed by `decorateTables` itself (no pin), so the answer's sweep never frames it twice. The session remembers a switch by **place and data** (`msg:<id>` or `note:<path>`, plus the block); where neither is known it is not remembered. **An ancestor with `data-chart-view` (`CHART_VIEW_OWNER`) owns the view** of cards inside it: the card is drawn in that view, keeps the attribute current, and never touches the memory — the pin strip is the one owner. `CHART_VIEW_EVENT` informs, it decides nothing. Never store the view in the block or on the message
- **A chart's body is redrawn text** (`REDRAWN` in `ui/HighlightPainter.ts`): masked in every painter's text model, so a favorite, fork, link or pin is never found or counted there and its occurrence does not depend on the view; never marked (an HTML mark inside SVG `<text>` is not drawn); and `selectedAnswer` refuses a selection that touches it. The card's head and footer are stable text and stay in

### Pins (ADR-216)

- **A pin is a snapshot**, not a reference: `Pin.source` is what the block's Copy copies at the moment of pinning. It outlives its message (retry, delete, comparison); ↗ then says `pinGone`. **A pin never reaches the model** (D-55)
- **Copy and Pin read one builder** (`ui/pinSources.ts`, `chartSourceOf`) — never a second way to turn a rendered block into text
- **Pin buttons only in answers**: `decorateCodeBlocks(…, onPin)` is passed `onPin` by the answer render ONLY. A pin's body, a summary card and a vault note get none; a test fails if one appears
- **Collapsed = one line, and the chat is padded by its measured height.** An expanded pin floats; every jump goes through `scrollChatTo`, which measures what floats over the top. **Never hand-roll `offsetTop - 8` again**
- **Limits are refused with a Notice, never truncated or rotated** (5 pins, 20 000 chars); a load never enforces them
- Collapsed shows ‹ n/m › and ↗ only; copy and ✕ come with the open pin (the title needs the room)
- **Open/closed is per conversation, for the session — never written**; a new pin does not open the strip (user decisions, ADR-216 addendum 2)
- **A chart is named by `chartLabel`** (`services/chartSpec.ts`) — the card and the strip; never read a chart field with a regex beside the parser
- **A pin body renders into its own child `Component`**, released on the next render — never straight into the view
- **A pinned chart is the whole card, both views** (ADR-254): it stores the block, opens in the view it was pinned from, keeps its own view per pin for the session, and its switch never reaches the answer — the pin body owns the view (`data-chart-view`, set before the render) and listens through its own child component. The strip's Copy copies what the pin shows

### Web citations (ADR-226)

- **The model cites a result by its number**: `⟦cite:web:<n>⟧`, n printed before each result or page and running on across the whole answer (`firstN`). The chip opens that result's **full URL**, never a homepage
- **Results travel as data** (`WebToolResult.sources`). Never parse sources back out of the tool text — a page's content could plant one. `ToolHandler.executeWeb` is the web tools' one door
- **`resolveWebCitations` is the ONE resolver** (send, both commit sites, and every comparison run): number → that result; a domain marker → the first result on that domain; nothing fetched → dropped, no chip. Deduplicate by URL, never domain. `MessageSource.cite` keeps what the marker said so the chip finds its source
- **Research never runs without a key** (`researchForSend`, ADR-228): the ONE rule for the send and comparisons; with the globe on and no key the send says so
- **Auto-search arms on a time-sensitive question OR a link** (`wantsWeb` = `looksTimeSensitive` || `containsWebUrl`, ADR-229 — the user's decision; ADR-226's link-only reading was wrong). A date or cue word inside a `[[note link]]` does not count; `www.…` and `host/path` links do, a bare domain in prose does not
- **An answer's web source addresses ride in its history** (`historyContent`, ADR-227) and the read allow-list admits them, so "read source 2" works. Only Tavily's stored addresses are admitted — never a URL the model built. A Tavily call times out at 30 s
- **A favorite is a highlight in every note Pythia writes** (ADR-239): Save to note, the archive and the note tools wrap it in `==…==` through `services/favoriteHighlights.ts`, before citations become footnotes. A favorite stores RENDERED text, so it is found by projecting the source onto what it shows — never by a raw `indexOf` in the Markdown, and never wrap `==` so it half-overlaps `**`/links (Obsidian then renders neither)
- **A note Pythia writes cites as footnotes** (ADR-238): `create_note` / `rewrite_note` / `prepend_note` content goes through `citationsToFootnotes` in `ToolHandler`, web markers resolved against the answer's fetched results (`execute`'s fifth argument). Save to note and the archive footnote each message against its own `sources` (`messageSourcesResolver`), one numbering per note. Never leave a raw marker in the vault, never strip one (the source is lost), and never let the model write its own sources list
- **Five searches and five page reads per answer** (`WebReadScope`). A rejected key (`auth`) or used-up plan (`quota`) is a Notice once per send — the model's paraphrase is not a report

### Note anchors (ADR-249)

- **Which links are anchors is ONE rule, `isNoteAnchor`** (ADR-249 addendum, ADR-253): a Pythia resume link (`obsidian://pythia?…cmd=resume&id=…`) that points at a chapter (`msg=`), carries `anchor=1`, or is wrapped in `==` exactly. **Pythia writes no `==`** (ADR-253): `anchorMarkup` is the link alone and a started conversation's link is `anchorDeepLink` (the one builder of the flag); the ink comes from the link. An older `==` anchor still counts and is never rewritten; the print copy still highlights the passage. A plain `[↗ Name](…)` backlink to a whole conversation — what *Save to inbox* writes — is an ordinary link: no ink, no footnote, and it protects nothing from the history limit. Reading view, Live Preview and `findAnchors` all read the same rule; never add a second one
- **A chapter link points at the USER message** that opens the chapter (`resumeDeepLink(id, vault, msgId)`, the one builder). A chapter that is gone opens its conversation and says so
- **Every write into a note goes through the editor after an exact check**, as one undo step (ADR-178). An await between reading the selection and writing re-checks the range (`startLinkedConversation`). A selection that is not inline plain text on one line is refused, never repaired
- **`[^pythia-…]` labels are reserved**: Pythia rewrites or removes every footnote with that prefix and nothing else — the author's footnotes, orphans included, are never touched. One label per target (`anchorLabel`); `footnoteText` is the ONE place the format is written (a test fails on `(Pythia` elsewhere)
- **A chapter summary is a snapshot with a fingerprint** (`Message.chapterSummary`); a retry makes it outdated, never silently wrong. After an await, re-read the chapter by id and compare the fingerprint before storing (principle 7). An empty reply is a failure
- **A print never writes the note.** `plugin.api` (`PythiaApi` v1) returns a copy; refresh changes Pythia's store only. Keep the API free of anything specific to one caller
- **A conversation a note links to is never evicted** (`partitionEvictions` reads `noteAnchors`), and `noteAnchors[].path` follows renames (`tests/pathFields.test.ts`)
- **Summary footnotes in the note are opt-in** (`anchorFootnotes`, off): the summary would travel wherever the note goes

### Answer citations (ADR-250)

- **Pythia numbers the answers, never the model.** Only with `citeAnswers` (a template's `cite_answers: true`; for one send when the template is armed) does each answer go out labelled `⟦answer:n⟧` — its place among the conversation's answers, stable across sends so the prompt cache holds. A cited `⟦cite:answer:n⟧` is resolved by `resolveAnswerCitations` (send commit AND every comparison run) against the messages the model saw; a number naming nothing is dropped. Never trust an id or a number the model wrote
- **A copied label is noise**: `stripAnswerLabels`, through `stripForeignCitations` — never render or write one
- **The footnote is `answerFootnoteText`'s, the one builder**, beside `footnoteText`: name, date, link — no model call. An archive names the answer without a link. Its link has `msg=`, so it is a note anchor; a footnote's own link never gets a footnote and prints as its text
- **Record when written, forget when deleted.** A note Pythia writes with answer citations is recorded at once (`recordFromPath`); a deleted note or folder drops its records (`forget`). A cited answer is not removed from under its note: Retry and deleting its exchange are withheld (`isAnswerCited`). A manual conversation delete stays the user's, and the dialog names the linking notes

### Notes an answer wrote (ADR-218)

- **A note is opened by what resolves, never by a name that might not.** `openLinkText` on an unresolved name CREATES that note. Use `openNotePath` (exact path, or a "renamed or deleted" notice) or `onNoteLinkClick` — never a bare `openLinkText(name)`; `tests/noteOpenRule.test.ts` fails on a new call site
- **The ✓ chip is drawn from `Message.noteWrites`**, not left in the DOM: the live chip and the redrawn one are both `fillNoteWriteChip`. The path comes from the tool RESULT (`parseNoteWrite`), which is the path the vault used, never from the call's arguments
- **Every stored vault path is listed in `services/renameVaultPath.ts`**: the conversation fields in `renameVaultPaths`, the settings in `SETTINGS_PATH_KEYS`. **`tests/pathFields.test.ts` classifies every field of every stored record** — a new field does not compile until it is classified, and a field classified as a path must follow a rename. It mutates in place, is idempotent, and `markChanged` never bumps `updatedAt`
- **A rename burst is one scan** (`RenameFollower`, 12.0 s → 39 ms for a 500-note folder). Never call the renamer per event
- **The rename log is replayed after every load, with its guard**: an entry only when nothing is at its old path, and a path moves only to a place that exists. Never replay without the guard — it would move a note the user made later at the old path
- **A turn that only wrote a note is kept** (`Wrote [[…]].`) — on no text, on Stop and on an error after the write — because the note exists
- **Message text is never rewritten on a rename** (D-58): a `[[link]]` in what was said is history

## What not to build

- No Favorites row in the header — merged into `#` navigator
- No avatar or "Pythia" label per AI message
- No turn divider lines
- No blockquote for the summary — it is a sticky panel
- No sparkle in the toolbar — sparkle is in the summary bar only
- No card shadows on summary or reference rows
- No framework mount (no React root, no Svelte component, no shadow DOM)
- No search field, tabs, collapsible sections or "Advanced" fold in the settings tab — Obsidian's settings pane is a single scroll (D-44)

