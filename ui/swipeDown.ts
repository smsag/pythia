/**
 * Slide a surface down to close it (ADR-262): the one drag-to-dismiss, shared
 * by the mobile action sheet and the conversation settings.
 *
 * The surface follows the finger. Let go past the threshold, or with a flick,
 * and it closes; otherwise it springs back. A gesture the system takes over
 * (`pointercancel`) always springs back: it was not a decision to close.
 */

/** Movement before the surface starts to follow: less is a tap. */
export const SWIPE_SLOP_PX = 6;
/** Let go this far down and it closes. */
export const SWIPE_CLOSE_PX = 80;
/** A flick closes earlier: this fast (px per ms), and at least this far. */
export const SWIPE_FLICK_SPEED = 0.5;
export const SWIPE_FLICK_MIN_PX = 24;

/** Pure: does letting go here close the surface? */
export function swipeCloses(distance: number, speed: number): boolean {
	return distance > SWIPE_CLOSE_PX || (distance >= SWIPE_FLICK_MIN_PX && speed >= SWIPE_FLICK_SPEED);
}

export interface SwipeDownOptions {
	/** Where a drag may start; default anywhere on the surface. */
	zone?: HTMLElement;
	/** Asked at the start; false leaves the gesture alone. */
	canStart?: (e: PointerEvent) => boolean;
	/** The surface is still where the finger left it. */
	onClose: () => void;
}

/** Returns a disposer. The surface carries `is-dragging` while it follows the finger. */
export function attachSwipeDown(surface: HTMLElement, { zone = surface, canStart, onClose }: SwipeDownOptions): () => void {
	let pointer: number | null = null;
	let startY = 0;
	let distance = 0;
	let last = { y: 0, at: 0 };
	let speed = 0;

	const onDown = (e: PointerEvent): void => {
		if (pointer !== null || (canStart && !canStart(e))) return;
		pointer = e.pointerId;
		startY = e.clientY;
		distance = speed = 0;
		last = { y: e.clientY, at: e.timeStamp };
	};
	const onMove = (e: PointerEvent): void => {
		if (e.pointerId !== pointer) return;
		const elapsed = e.timeStamp - last.at;
		if (elapsed > 0) speed = (e.clientY - last.y) / elapsed;
		last = { y: e.clientY, at: e.timeStamp };
		distance = Math.max(0, e.clientY - startY - SWIPE_SLOP_PX);
		if (distance > 0) surface.classList.add("is-dragging");
		surface.style.transform = distance > 0 ? `translateY(${distance}px)` : "";
	};
	const settle = (): void => {
		pointer = null;
		surface.classList.remove("is-dragging");
		surface.style.transform = "";
	};
	const onUp = (e: PointerEvent): void => {
		if (e.pointerId !== pointer) return;
		if (swipeCloses(distance, speed)) {
			pointer = null;
			surface.classList.remove("is-dragging");
			onClose();
		} else settle();
	};
	const onCancel = (e: PointerEvent): void => { if (e.pointerId === pointer) settle(); };

	zone.addEventListener("pointerdown", onDown);
	zone.addEventListener("pointermove", onMove);
	zone.addEventListener("pointerup", onUp);
	zone.addEventListener("pointercancel", onCancel);
	return () => {
		zone.removeEventListener("pointerdown", onDown);
		zone.removeEventListener("pointermove", onMove);
		zone.removeEventListener("pointerup", onUp);
		zone.removeEventListener("pointercancel", onCancel);
	};
}
