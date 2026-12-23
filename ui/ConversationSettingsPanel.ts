import { DropdownComponent, Notice, Setting, SliderComponent, setIcon } from "obsidian";
import type { Conversation, Provider, EffortLevel, OutputLanguage } from "../models/types";
import type { PythiaSettings } from "../models/settings";
import { noticeFailure } from "./failureNotice";
import { t } from "../i18n";
import {
	KNOWN_MODELS as MODELS_BY_PROVIDER,
	parameterSupport,
	resolveDefaultModelForProvider,
} from "../models/knownModels";
import { resolveDefaultMaxTokens } from "../services/promptConstants";
import { maxTokensAdvice } from "../services/settingsAdvice";
import { languageOptions, languageOptionLabel } from "./languageOptions";
import { attachOutsideDismiss } from "./outsideDismiss";
import { attachTap } from "./tapActivate";
import { attachSwipeDown } from "./swipeDown";
import { padListAboveKeyboard } from "./keyboardInset";

export interface ConversationSettingsHost {
	/** The view's content pane, which the panel covers. */
	getContainer(): HTMLElement;
	/** The conversation the view shows NOW: read again on Save. */
	getConversation(): Conversation | null;
	/** The global values this conversation follows where it sets none of its own. */
	getDefaults(): PythiaSettings;
	save(conversation: Conversation): Promise<void>;
	/** Focus goes back where the panel was opened from. */
	onClosed(): void;
}

/** How long the panel slides down before it is gone; `.is-leaving` in styles.css. */
export const LEAVE_MS = 180;

/**
 * A conversation's settings, drawn over the chat inside the panel (ADR-262).
 *
 * Not a dialog: on a phone Obsidian 1.16 opens a dialog in the main window,
 * closes the sidebar for it and leaves its own sidebar button on the dialog's ✕.
 * Inside the panel nothing of Obsidian's lies over the controls. Values are a
 * draft until Save. The chevron at the top, Escape and sliding the top down close
 * without saving; the slide alone refuses while something is unsaved, because it
 * is the one of the three that happens by accident.
 */
export class ConversationSettingsPanel {
	private cleanup: (() => void) | null = null;
	private openFor: string | null = null;
	private isDirty: () => boolean = () => false;

	constructor(private readonly host: ConversationSettingsHost) {}

	/** Close at once, without saving. Safe when nothing is open. */
	close(): void { this.cleanup?.(); }

	/** The view shows another conversation now: a draft for the old one must not outlive it. */
	closeUnlessFor(conversationId: string | undefined): void {
		if (this.openFor !== conversationId) this.close();
	}

	/**
	 * Something is about to happen in the chat this panel covers: a jump to a
	 * message, the cursor put in the composer. Closes, unless that would discard
	 * a draft; then it stays and says so. True when the chat is in view.
	 */
	uncover(): boolean {
		if (!this.cleanup) return true;
		if (this.isDirty()) { new Notice(t("convSettingsUnsaved")); return false; }
		this.close();
		return true;
	}

	open(): void {
		this.close();
		const conversation = this.host.getConversation();
		if (!conversation) return;
		const defaults = this.host.getDefaults();

		const panel = this.host.getContainer().createDiv({
			cls: "p-conv-settings",
			attr: { role: "region", tabindex: "-1", "aria-label": t("convSettingsTitle") },
		});
		const head = panel.createDiv({ cls: "p-conv-settings-head" });
		// Obsidian reads a vertical swipe as its own gesture unless told not to.
		head.dataset.ignoreSwipe = "true";
		const closeBtn = head.createEl("button", {
			cls: "pb pb-icon is-nav p-conv-settings-close",
			attr: { type: "button", "aria-label": t("convSettingsClose"), title: t("convSettingsClose") },
		});
		setIcon(closeBtn, "chevron-down");
		const titleRow = head.createDiv({ cls: "p-conv-settings-title-row" });
		titleRow.createDiv({
			cls: "p-conv-settings-title",
			text: t("convSettingsTitle"),
			attr: { role: "heading", "aria-level": "2" },
		});
		const saveBtn = titleRow.createEl("button", { cls: "pb pb-primary p-conv-settings-save", text: t("saveBtn"), attr: { type: "button" } });
		const contentEl = panel.createDiv({ cls: "p-conv-settings-body" });

		const detachEscape = attachOutsideDismiss(() => true, () => leave(), { escape: true, pointer: false, escapeWithin: panel });
		const keyboardInset = padListAboveKeyboard(panel, contentEl);
		// Measured again once the panel has slid up: until then its foot is elsewhere.
		// No motion, no `animationend`: the class must not be left on.
		const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		panel.toggleClass("is-entering", !still);
		const entered = (): void => { panel.removeClass("is-entering"); keyboardInset.apply(); };
		panel.addEventListener("animationend", entered);
		let leaving: number | undefined;
		/** Slide down, then close. */
		const leave = (): void => {
			if (leaving !== undefined || !panel.isConnected) return;
			panel.removeClass("is-entering");
			if (still) { this.close(); return; }
			panel.addClass("is-leaving");
			leaving = window.setTimeout(() => this.close(), LEAVE_MS);
		};
		const detachSwipe = attachSwipeDown(panel, {
			zone: head,
			// A finger or a pen; a mouse has the chevron.
			canStart: (e) => e.pointerType !== "mouse" && leaving === undefined && !saving && !panel.hasClass("is-entering"),
			onClose: () => {
				if (!this.isDirty()) { leave(); return; }
				panel.style.transform = "";
				new Notice(t("convSettingsUnsaved"));
			},
		});
		this.openFor = conversation.id;
		this.cleanup = () => {
			this.cleanup = null;
			this.openFor = null;
			this.isDirty = () => false;
			window.clearTimeout(leaving);
			detachEscape();
			detachSwipe();
			keyboardInset.detach();
			// Only if focus was in here: a panel closed by a conversation switch
			// must not pull it out of the note being written.
			const hadFocus = panel.contains(panel.ownerDocument.activeElement);
			panel.remove();
			if (hadFocus) this.host.onClosed();
		};
		attachTap(closeBtn, leave);

		let selectedProvider = conversation.provider;
		let selectedModel = conversation.model;
		let customInput: HTMLInputElement | null = null;
		let modelDropdown: DropdownComponent | null = null;
		// Reassigned once the temperature/effort Settings exist below; referenced
		// from the provider/model handlers registered before that point — safe
		// because those handlers only fire later, on user interaction.
		let updateParamAvailability: () => void = () => {};

		const rebuildModelOptions = (
			drop: DropdownComponent,
			provider: Provider,
			currentModel: string
		): void => {
			const selectEl = drop.selectEl;
			selectEl.empty();
			const knownModels = MODELS_BY_PROVIDER[provider];
			for (const m of knownModels) {
				const opt = selectEl.createEl("option", { text: m });
				opt.value = m;
			}
			const customOpt = selectEl.createEl("option", { text: t("customModelOption") });
			customOpt.value = "__custom__";

			const isKnown = knownModels.includes(currentModel);
			selectEl.value = isKnown ? currentModel : "__custom__";
			if (customInput) {
				customInput.value = isKnown ? "" : currentModel;
				customInput.style.display = isKnown ? "none" : "";
			}
		};

		// Provider toggle
		new Setting(contentEl)
			.setName(t("providerLabel"))
			.setDesc(t("providerDesc"))
			.addDropdown((drop) => {
				drop.addOption("anthropic", t("providerAnthropic"));
				drop.addOption("openai", t("providerOpenAI"));
				drop.addOption("mistral", t("providerMistral"));
				drop.setValue(selectedProvider);
				drop.onChange((value) => {
					selectedProvider = value as Provider;
					// Back on the conversation's own provider is no change at all.
					selectedModel = selectedProvider === conversation.provider
						? conversation.model
						: resolveDefaultModelForProvider(selectedProvider, defaults);
					if (modelDropdown) {
						rebuildModelOptions(modelDropdown, selectedProvider, selectedModel);
					}
					updateParamAvailability();
				});
			});

		// Model selection
		const modelSetting = new Setting(contentEl)
			.setName(t("modelLabel"))
			.setDesc(t("modelDesc"));
		modelSetting.addDropdown((drop) => {
			modelDropdown = drop;
			rebuildModelOptions(drop, selectedProvider, selectedModel);
			drop.onChange((value) => {
				if (value === "__custom__") {
					if (customInput) customInput.style.display = "";
				} else {
					selectedModel = value;
					if (customInput) customInput.style.display = "none";
				}
				updateParamAvailability();
			});
		});

		// Custom model text field
		customInput = modelSetting.controlEl.createEl("input", {
			type: "text",
			placeholder: "model-id",
		} as DomElementInfo & { type: string; placeholder: string });
		const knownModels = MODELS_BY_PROVIDER[selectedProvider];
		const isKnown = knownModels.includes(selectedModel);
		customInput.value = isKnown ? "" : selectedModel;
		customInput.style.display = isKnown ? "none" : "";
		customInput.addEventListener("input", () => {
			if (customInput && customInput.value.trim()) {
				selectedModel = customInput.value.trim();
			}
			updateParamAvailability();
		});

		// Temperature override — defaults to the effective value (conversation override, else global default)
		let temperatureValue =
			conversation.temperature ?? defaults.temperature ?? 1.0;
		// True until the user actually moves the slider, so the readout can say
		// whether the number shown is this conversation's own value or the
		// inherited default.
		let temperatureIsDefault = conversation.temperature === undefined;
		const temperatureSetting = new Setting(contentEl)
			.setName(t("convTemperatureLabel"))
			.setDesc(t("convTemperatureDesc"));
		let temperatureSlider: SliderComponent | null = null;
		temperatureSetting.addSlider((slider) => {
			temperatureSlider = slider;
			slider
				.setLimits(0, 1, 0.05)
				.setValue(temperatureValue)
				.setDynamicTooltip()
				.onChange((value) => {
					temperatureValue = value;
					temperatureIsDefault = false;
					paintTemperature();
				});
			// The dynamic tooltip only exists mid-drag — and on touch it sits under
			// the finger — so the value is otherwise invisible. Mirror it into a
			// permanent readout, updated from the raw `input` event so it tracks the
			// drag on builds where `onChange` fires on release.
			slider.sliderEl.addEventListener("input", () => {
				temperatureValue = slider.getValue();
				temperatureIsDefault = false;
				paintTemperature();
			});
		});
		const temperatureReadout = temperatureSetting.controlEl.createSpan({ cls: "p-param-readout" });
		function paintTemperature(): void {
			const v = temperatureValue.toFixed(2);
			temperatureReadout.setText(temperatureIsDefault ? t("paramValueDefault", { v }) : v);
		}
		paintTemperature();

		// Effort override — unlike temperature, defaults to "unset" (not the effective
		// value): a dropdown can represent "no override", so opening/closing this panel
		// without touching effort should not silently pin the current default in place.
		let effortValue: EffortLevel | "" = conversation.effort ?? "";
		const effortSetting = new Setting(contentEl)
			.setName(t("convEffortLabel"))
			.setDesc(t("convEffortDesc"));
		// Segmented control (F8). Keeps a "Standard" segment for "no override"
		// (the reason the old dropdown carried an empty option).
		// The "no override" segment names the effort that will actually apply, so the
		// control never leaves the user guessing: "Standard · Mittel" when a default
		// exists, plain "Standard" when none is configured. (The long parenthetical
		// `effortUnsetOption` label is a dropdown string — it stays in the settings
		// tab, where a select can carry it, but it does not fit a 4-way segment.)
		const levelLabel: Record<EffortLevel, string> = {
			low: t("effortLevelLow"),
			medium: t("effortLevelMedium"),
			high: t("effortLevelHigh"),
		};
		const defaultSegLabel = defaults.effort
			? t("effortSegmentDefaultWith", { v: levelLabel[defaults.effort] })
			: t("effortSegmentDefault");
		const effortOptions: { value: EffortLevel | ""; label: string }[] = [
			{ value: "",       label: defaultSegLabel },
			{ value: "low",    label: levelLabel.low },
			{ value: "medium", label: levelLabel.medium },
			{ value: "high",   label: levelLabel.high },
		];
		const effortSeg = effortSetting.controlEl.createDiv({ cls: "p-effort-seg" });
		effortSeg.setAttribute("role", "group");
		const effortBtns: HTMLButtonElement[] = [];
		const paintEffort = () =>
			effortBtns.forEach((b, i) => {
				const on = effortOptions[i].value === effortValue;
				b.toggleClass("active", on);
				b.setAttribute("aria-pressed", String(on));
			});
		for (const opt of effortOptions) {
			const b = effortSeg.createEl("button", { cls: "pb pb-seg is-wrap p-effort-seg-btn", text: opt.label });
			b.type = "button";
			b.addEventListener("click", () => { effortValue = opt.value; paintEffort(); });
			effortBtns.push(b);
		}
		paintEffort();

		// Max tokens override — like temperature, defaults to the effective value
		// (conversation override, else global default, else the model-aware
		// resolved default); unlike temperature's slider, this is a text field so
		// it can also represent "no override" by being cleared.
		// The default this field falls back to is model-aware, so it has to be read
		// fresh whenever the model changes — not frozen at open.
		const resolvedMaxTokens = (): number =>
			defaults.maxTokens ?? resolveDefaultMaxTokens(selectedModel);
		let maxTokensValue: number | undefined = conversation.maxTokens ?? resolvedMaxTokens();
		let maxTokensIsDefault = conversation.maxTokens === undefined;
		const maxTokensSetting = new Setting(contentEl)
			.setName(t("convMaxTokensLabel"))
			.setDesc(t("convMaxTokensDesc"));
		let maxTokensInput!: HTMLInputElement;
		maxTokensSetting.addText((text) => {
			maxTokensInput = text.inputEl;
			// Numeric keypad on touch without the desktop spinner arrows; keeping
			// type="text" also keeps invalid input visible so it can be flagged
			// (a number input silently reports "" for it).
			maxTokensInput.inputMode = "numeric";
			maxTokensInput.setAttribute("pattern", "[0-9]*");
			text
				.setValue(maxTokensValue !== undefined ? String(maxTokensValue) : "")
				.onChange((value) => {
					const trimmed = value.trim();
					if (trimmed === "") {
						maxTokensValue = undefined;
						maxTokensIsDefault = false;
						paintMaxTokens(false);
						return;
					}
					const n = parseInt(trimmed, 10);
					const valid = !isNaN(n) && n > 0;
					if (valid) {
						maxTokensValue = n;
						maxTokensIsDefault = false;
					}
					// Invalid text was silently ignored before: the field kept showing
					// it while Save committed the last good value.
					paintMaxTokens(!valid);
				});
			maxTokensInput.addEventListener("blur", () => {
				// Leaving the field restores what Save will actually store, so the
				// field can never disagree with the committed value.
				maxTokensInput.value = maxTokensValue !== undefined ? String(maxTokensValue) : "";
				paintMaxTokens(false);
			});
		});
		const maxTokensReadout = maxTokensSetting.controlEl.createSpan({ cls: "p-param-readout" });
		// Advice under the field (ADR-162): the one case a user cannot see coming
		// — a reasoning model whose budget is spent on thinking before it writes.
		// Fires on open when the conflict already exists and follows every model
		// change. The fix is offered, never applied: "use the default" clears the
		// override so it follows the model again (principle 6); only when the
		// global setting itself is the low value does it pin a number.
		const globalMaxTokens = defaults.maxTokens;
		const adviceEl = contentEl.createDiv({ cls: "p-param-advice" });
		const adviceText = adviceEl.createSpan({ cls: "p-param-advice-text" });
		const adviceBtn = adviceEl.createEl("button", { cls: "pb pb-secondary p-param-advice-btn" });
		adviceBtn.type = "button";
		adviceBtn.addEventListener("click", () => {
			const advice = maxTokensAdvice(selectedModel, maxTokensIsDefault ? undefined : maxTokensValue, globalMaxTokens);
			if (!advice) return;
			if (advice.kind === "clear") {
				maxTokensIsDefault = true;
				maxTokensValue = resolvedMaxTokens();
			} else {
				maxTokensIsDefault = false;
				maxTokensValue = advice.recommended;
			}
			maxTokensInput.value = String(maxTokensValue);
			paintMaxTokens(false);
		});
		function paintAdvice(): void {
			const advice = maxTokensAdvice(selectedModel, maxTokensIsDefault ? undefined : maxTokensValue, globalMaxTokens);
			adviceEl.style.display = advice ? "" : "none";
			if (!advice) return;
			adviceText.setText(t("convTokensAdvice", { max: String(advice.effective), recommended: String(advice.recommended) }));
			adviceBtn.setText(
				advice.kind === "clear"
					? t("convTokensAdviceClearBtn", { recommended: String(advice.recommended) })
					: t("convTokensAdvicePinBtn", { recommended: String(advice.recommended) })
			);
		}
		function paintMaxTokens(invalid: boolean): void {
			maxTokensInput.toggleClass("p-field-invalid", invalid);
			maxTokensReadout.toggleClass("is-error", invalid);
			maxTokensInput.placeholder = String(resolvedMaxTokens());
			const showsDefault = maxTokensValue === undefined || maxTokensIsDefault;
			maxTokensReadout.setText(
				invalid
					? t("paramInvalidNumber")
					: showsDefault
						? t("paramValueDefault", { v: String(maxTokensValue ?? resolvedMaxTokens()) })
						: ""
			);
			paintAdvice();
		}
		paintMaxTokens(false);

		updateParamAvailability = (): void => {
			const { temperature: tempSupported, effort: effortSupported } = parameterSupport(selectedProvider, selectedModel);

			// `Setting.setDisabled` only marks the row — the control underneath stays
			// draggable — so the slider is disabled directly and the whole control
			// area is dimmed, the same treatment the effort segments get.
			temperatureSetting.setDisabled(!tempSupported);
			temperatureSlider?.setDisabled(!tempSupported);
			temperatureSetting.controlEl.toggleClass("p-param-off", !tempSupported);
			temperatureSetting.setDesc(tempSupported ? t("convTemperatureDesc") : `${t("convTemperatureDesc")} ${t("paramUnsupportedSuffix")}`);

			// An untouched field still shows the model's default, so it has to follow
			// the model: reasoning models resolve to a different max-output default,
			// and the stale number would otherwise be pinned on Save.
			if (maxTokensIsDefault) {
				maxTokensValue = resolvedMaxTokens();
				maxTokensInput.value = String(maxTokensValue);
			}
			paintMaxTokens(false);

			effortSetting.setDisabled(!effortSupported);
			effortSetting.setDesc(effortSupported ? t("convEffortDesc") : `${t("convEffortDesc")} ${t("paramUnsupportedSuffix")}`);
			effortSeg.toggleClass("disabled", !effortSupported);
			effortBtns.forEach((b) => { b.disabled = !effortSupported; });
		};
		updateParamAvailability();

		// Output language override (ADR-148). "Default" is a distinct value, not
		// the global setting pre-selected: a conversation that inherits has to keep
		// inheriting when the global setting later changes.
		const DEFAULT_LANGUAGE_VALUE = "__default__";
		let languageValue: OutputLanguage | undefined = conversation.outputLanguage;
		new Setting(contentEl)
			.setName(t("convLanguageLabel"))
			.setDesc(t("convLanguageDesc"))
			.addDropdown((drop) => {
				drop.addOption(
					DEFAULT_LANGUAGE_VALUE,
					t("convLanguageDefault", { v: languageOptionLabel(defaults.outputLanguage) })
				);
				for (const [value, label] of languageOptions()) drop.addOption(value, label);
				drop.setValue(languageValue ?? DEFAULT_LANGUAGE_VALUE);
				drop.onChange((value) => {
					languageValue = value === DEFAULT_LANGUAGE_VALUE ? undefined : (value as OutputLanguage);
				});
			});

		// Theme override (ADR-150). The placeholder carries the conversation name
		// because that is what applies when the field is left empty — the same
		// "state the inherited value where the override goes" convention the
		// temperature and max-tokens readouts use.
		let themeValue: string | undefined = conversation.theme;
		new Setting(contentEl)
			.setName(t("convThemeLabel"))
			.setDesc(t("convThemeDesc"))
			.addText((text) => {
				text
					.setPlaceholder(conversation.name)
					.setValue(themeValue ?? "")
					.onChange((value) => {
						// Empty means "follow the conversation name", which is a distinct
						// state from a theme that happens to equal the name today: only the
						// former keeps following after a rename.
						themeValue = value.trim() || undefined;
					});
			});

		let saving = false;
		/** What Save would store now. An untouched field stays "inherit": the
		 *  readout said `· Standard`, and Save must not quietly turn that into a
		 *  pinned override that stops following the global default. */
		const draft = () => ({
			provider: selectedProvider,
			model: (customInput && customInput.style.display !== "none" && customInput.value.trim()) || selectedModel,
			temperature: temperatureIsDefault ? undefined : temperatureValue,
			effort: effortValue === "" ? undefined : effortValue,
			maxTokens: maxTokensIsDefault ? undefined : maxTokensValue,
			outputLanguage: languageValue,
			theme: themeValue,
		});
		const untouched = draft();
		/** Only what was changed here. Another device or leaf may have changed the
		 *  rest meanwhile, and writing it back would undo that everywhere. A model
		 *  belongs to its provider, so the two travel together. */
		const changes = (): Partial<ReturnType<typeof draft>> => {
			const now = draft();
			const changed = (Object.keys(now) as (keyof typeof now)[]).filter((k) => now[k] !== untouched[k]);
			if (changed.includes("provider") || changed.includes("model")) changed.push("provider", "model");
			return Object.fromEntries(changed.map((k) => [k, now[k]]));
		};
		this.isDirty = () => Object.keys(changes()).length > 0;
		const save = async (): Promise<void> => {
			if (saving) return;
			// Read again, not the object from open(): a sync may have replaced it
			// while the panel was open (principle 7).
			const c = this.host.getConversation();
			if (!c || c.id !== conversation.id) { this.close(); return; }
			// What Save changes, kept so a failed save does not leave the
			// in-memory conversation holding values the disk never saw.
			const before = {
				provider: c.provider, model: c.model, temperature: c.temperature,
				effort: c.effort, maxTokens: c.maxTokens,
				outputLanguage: c.outputLanguage, theme: c.theme,
			};
			const changed = changes();
			if (!Object.keys(changed).length) { leave(); return; }
			Object.assign(c, changed);
			const closeThis = this.cleanup;
			saving = saveBtn.disabled = true;
			try {
				await this.host.save(c);
			} catch (err) {
				Object.assign(c, before);
				noticeFailure("conversation settings: save failed", err, "saveFailed");
				saving = saveBtn.disabled = false;
				return; // stay open: the choices are still on screen to retry
			}
			// Only this opening: one closed and opened again meanwhile is a new draft.
			if (this.cleanup === closeThis) leave();
		};
		attachTap(saveBtn, () => void save());
		panel.focus({ preventScroll: true });
	}
}
