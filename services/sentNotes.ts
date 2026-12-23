import type { Conversation, Message } from "../models/types";

/**
 * Which notes the model was really given (ADR-265).
 *
 * Notes found by vault context are chosen anew for every turn, so a note an
 * earlier answer cited is often gone from the next request. Two things follow,
 * and both read the record kept here (`Message.sentNotes`): the model is told
 * which notes it had before (`earlierNotes`), or it takes its own correct
 * citation for an invention and apologizes for it; and a note citation is held
 * against what was sent (`checkNoteCitations`), or an invented one looks real.
 *
 * Pure: strings and records in, answers out.
 */

/** At most this many earlier notes are named in a request, the newest first. */
export const MAX_EARLIER_NOTES = 20;

const NOTE_MARKER = /([ \t]*)⟦cite:note:([^⟧]+)⟧/g;

/**
 * The notes earlier answers were given, newest first, each once.
 *
 * An answer from before the record existed names what was attached to its
 * question and what it cited; those are the model's word or may since be gone,
 * so they count only when `exists` says the note is in the vault.
 */
export function earlierNotes(messages: readonly Message[], exists: (path: string) => boolean): string[] {
	const out = new Set<string>();
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i];
		if (m.role !== "assistant") continue;
		if (m.sentNotes) {
			for (const p of m.sentNotes) out.add(p);
			continue;
		}
		const question = messages[i - 1]?.role === "user" ? messages[i - 1] : undefined;
		const cited = (Array.isArray(m.sources) ? m.sources : []).filter((s) => s?.kind === "vault").map((s) => s.ref);
		for (const p of [...(question?.attachedNotes ?? []), ...cited]) {
			if (typeof p === "string" && exists(p)) out.add(p);
		}
	}
	return [...out];
}

/**
 * Every note an answer may cite: sent with this turn, sent with an earlier one,
 * the note whose passage is being rewritten, and notes Pythia wrote here — the
 * model wrote their text, so it knows it.
 */
export function citableNotes(
	conv: Pick<Conversation, "messages" | "pendingRewrite">,
	sent: readonly string[],
	exists: (path: string) => boolean,
	written: readonly string[] = [],
): string[] {
	const out = new Set<string>([...sent, ...written, ...earlierNotes(conv.messages, exists)]);
	if (conv.pendingRewrite) out.add(conv.pendingRewrite.path);
	for (const m of conv.messages) {
		if (m.rewriteTarget) out.add(m.rewriteTarget.path);
		for (const w of m.noteWrites ?? []) out.add(w.path);
	}
	return [...out];
}

/** A path as compared: one Unicode form (macOS and iOS differ on an umlaut),
 *  no case, no `.md`, and `&amp;` read back — the prompt's attribute escapes it. */
function comparable(path: string): string {
	return path
		.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
		.normalize("NFC").trim().toLowerCase().replace(/\.md$/, "");
}

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** The note a marker means: by path, else by a file name only one of them has. */
function findNote(ref: string, citable: readonly string[]): string | null {
	if (citable.includes(ref)) return ref;
	const wanted = comparable(ref);
	const byPath = citable.filter((p) => comparable(p) === wanted);
	if (byPath.length > 0) return byPath[0];
	const byName = citable.filter((p) => nameOf(comparable(p)) === nameOf(wanted));
	return byName.length === 1 ? byName[0] : null;
}

/**
 * `text` with every note marker checked: one that names a citable note is
 * written with that note's exact path, one that names none is removed.
 * `dropped` lists the removed ones, each once.
 */
export function checkNoteCitations(text: string, citable: readonly string[]): { text: string; dropped: string[] } {
	if (!text.includes("⟦cite:note:")) return { text, dropped: [] };
	const dropped = new Set<string>();
	const checked = text.replace(NOTE_MARKER, (_whole, space: string, raw: string) => {
		const ref = raw.trim();
		const note = findNote(ref, citable);
		if (note) return `${space}⟦cite:note:${note}⟧`;
		dropped.add(ref);
		return "";
	});
	return { text: checked, dropped: [...dropped] };
}
