// The signed-out page's paste box, as plain script. It takes a device link or an owner link, posts its token to this
// Pi as the link's own page does, keeps the sign-in it answers and loads the page again. The link's host is ignored:
// the token only ever goes to the origin the page is on. Styles are set through the CSSOM: the page's CSP refuses
// inline `<style>` and `style` attributes. The box sits beside React's root, never in it.

import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";

/** The script (an IIFE: head scripts share the page's globals). */
export const PASTE_BOX_SCRIPT = String.raw`(() => {
	const LINK = /\/_pi-roam\/sign-in\/(link|owner)\/#([\w.~-]+)/;
	const make = (tag, props, style) => {
		const element = Object.assign(document.createElement(tag), props);
		Object.assign(element.style, style);
		return element;
	};
	const mount = () => {
		const form = make("form", { id: "sign-in-paste", noValidate: true }, {
			position: "fixed", insetInline: "0", bottom: "0", zIndex: "1", boxSizing: "border-box",
			maxInlineSize: "30rem", marginInline: "auto", display: "grid", gap: "0.5rem",
			padding: "1rem 1rem calc(1rem + env(safe-area-inset-bottom))",
			color: "var(--semantic-color-text-primary)", font: "var(--semantic-typography-ui-primary)",
		});
		const control = {
			boxSizing: "border-box", inlineSize: "100%", minBlockSize: "48px", paddingInline: "0.75rem",
			borderRadius: "var(--semantic-dimension-radius-small)", font: "inherit", fontSize: "16px",
			border: "1px solid var(--semantic-color-border-edge)", color: "inherit",
			background: "var(--semantic-color-background-fill-secondary)",
		};
		const label = make("label", { htmlFor: "sign-in-paste-link", textContent: "Paste a sign-in link" }, {});
		const input = make("input", {
			id: "sign-in-paste-link", type: "url", autocomplete: "off", autocapitalize: "off", spellcheck: false,
			placeholder: "https://…/sign-in/link/#…",
		}, control);
		const button = make("button", { type: "submit", textContent: "Sign in" }, { ...control, cursor: "pointer" });
		const status = make("p", { id: "sign-in-paste-status" }, { margin: "0", minBlockSize: "1.5em" });
		status.setAttribute("role", "status");
		form.append(label, input, button, status);
		form.addEventListener("submit", async (event) => {
			event.preventDefault();
			if (button.disabled) return;
			const link = LINK.exec(input.value);
			if (link === null) {
				status.textContent = "That isn't a sign-in link. Copy the whole link, including the part after #.";
				return;
			}
			button.disabled = true;
			status.textContent = "Signing in…";
			try {
				const response = await fetch("/_pi-roam/sign-in/" + link[1] + "/", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ token: link[2] }),
				});
				const answer = response.ok ? await response.json() : undefined;
				if (typeof answer?.token === "string") {
					localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, answer.token);
					location.reload();
					return;
				}
				status.textContent = response.status === 403
					? "This link was already used or has expired. Make a new one."
					: "Pi couldn't sign you in. Try again.";
			} catch {
				status.textContent = "Couldn't reach Pi. Check your connection, then try again.";
			}
			button.disabled = false;
		});
		document.body.append(form);
	};
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
	else mount();
})();`;
