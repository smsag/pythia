/**
 * The window an element is really in (ADR-260).
 *
 * The panel is not always in the main window. Since Obsidian 1.16 a phone's
 * sidebars live in a web view of their own, with their own document, and a
 * desktop popout always did. All of them share one JS context, so a bare
 * `document` or `window` still works — it just names the wrong one: the main
 * window's selection is empty while the reader selects text in the panel.
 *
 * Obsidian moves the element after it was built, and moves it back when the
 * reader switches *Native interface* off, so the document is read when it is
 * needed, never captured.
 */

type Register = (el: Document | HTMLElement, type: string, callback: (ev: Event) => void, options?: AddEventListenerOptions) => void;

/** The selection of the window `el` is in. */
export function selectionIn(el: Node): Selection | null {
	return el.ownerDocument?.getSelection() ?? null;
}

/**
 * The element at `node`: itself, or the one its text sits in. By `nodeType`, not
 * `instanceof Element`: before Obsidian 1.16 that is false for a node of another
 * window, and Pythia still supports those versions.
 */
export function elementAt(node: EventTarget | Node | null | undefined): Element | null {
	const n = node as Node | null | undefined;
	if (!n) return null;
	return n.nodeType === 1 ? (n as Element) : (n.parentElement ?? null);
}

/**
 * Listen on the document `el` is in, wherever it is moved to. Each document gets
 * one listener, owned by `register` (so it ends with the view), and an event from
 * a document `el` has left is ignored. A touch inside `el` is checked too: on a
 * phone every selection starts with one.
 */
export function listenOnOwnerDocument(el: HTMLElement, type: string, callback: (ev: Event) => void, register: Register): void {
	const bound = new WeakSet<Document>();
	const bind = (): void => {
		const doc = el.ownerDocument;
		if (bound.has(doc)) return;
		bound.add(doc);
		register(doc, type, (ev) => { if (el.ownerDocument === doc) callback(ev); });
	};
	bind();
	el.onWindowMigrated(bind);
	register(el, "touchstart", bind, { passive: true });
}
