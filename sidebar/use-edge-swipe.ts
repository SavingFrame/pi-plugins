// A swipe from the screen's left edge opens the sidebar in the iPhone's home screen app, where iOS would go back. The
// coding app's own swipe leaves that edge alone (`EDGE` in its drawer-swipe.ts).
//
// iOS decides on its back gesture as the finger lands, so the touch is claimed there (`preventDefault` on touchstart).
// Apple documents no way to turn the gesture off: an iOS update may end this, and the swipe goes back again.
import { useEffect } from "react";

/** Where a claimed touch starts, px from the left edge. */
const STRIP = 30;
/** How far right the finger goes before the sidebar opens, px. */
const OPENS = 40;

/** The coding app's ☰, there on a phone alone. */
const OPENER = "[data-coding-rail-open]";
/** What is open over the page: going back closes it, so the edge stays iOS's. */
const OVERLAY = "[data-coding-drawer], :is([role=dialog], [role=alertdialog], [role=menu], [role=listbox])[data-open]";
/** A claimed touch makes no click, so these keep theirs. Not all that takes the focus: a whole chat does. */
const PRESSED = "a, button, input, textarea, select, summary, [contenteditable], [role=button]";

const QUIET = "data-sidebar-swiped";

/** Whether this is a page opened from the home screen on iOS; no other system has `standalone`. */
const isHomeScreenApp = () => (navigator as { readonly standalone?: boolean }).standalone === true;

/**
 * Marks the drawer until it next loses the focus, for `sidebar.module.css` to leave out its focus ring: opening moves
 * the focus to it, and after a press made by a script the browser takes that for the keyboard's.
 */
function quiet(): void {
	const drawer = document.querySelector("[data-coding-drawer-kept]");
	drawer?.setAttribute(QUIET, "");
	drawer?.addEventListener("blur", () => drawer.removeAttribute(QUIET), { once: true });
}

export function useEdgeSwipe(): void {
	useEffect(() => {
		if (!isHomeScreenApp()) return;
		let from: { readonly id: number; readonly x: number; readonly y: number } | undefined;
		const start = (event: TouchEvent) => {
			from = undefined;
			const [touch] = event.touches;
			if (touch === undefined || event.touches.length > 1 || touch.clientX > STRIP) return;
			// Not the event's target: for a touch beside a control that may be the control, such as the message box.
			const under = document.elementFromPoint(touch.clientX, touch.clientY);
			if (under === null || under.closest(PRESSED) !== null) return;
			if (document.querySelector(OPENER) === null || document.querySelector(OVERLAY) !== null) return;
			event.preventDefault();
			from = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
		};
		const move = (event: TouchEvent) => {
			const start = from;
			const touch = [...event.touches].find(({ identifier }) => identifier === start?.id);
			if (start === undefined || touch === undefined) return;
			if (event.cancelable) event.preventDefault();
			const right = touch.clientX - start.x;
			if (right < OPENS || right < Math.abs(touch.clientY - start.y)) return;
			from = undefined;
			document.querySelector<HTMLElement>(OPENER)?.click();
			quiet();
		};
		const end = () => {
			from = undefined;
		};
		const blocking = { capture: true, passive: false };
		document.addEventListener("touchstart", start, blocking);
		document.addEventListener("touchmove", move, blocking);
		document.addEventListener("touchend", end, true);
		document.addEventListener("touchcancel", end, true);
		return () => {
			document.removeEventListener("touchstart", start, true);
			document.removeEventListener("touchmove", move, true);
			document.removeEventListener("touchend", end, true);
			document.removeEventListener("touchcancel", end, true);
		};
	}, []);
}
