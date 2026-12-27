// A message's HTML as the page of its frame. The route's CSP is what keeps it in: an origin of its own, no scripts but
// the one below, no forms or frames, and nothing from the web unless the owner asked for the pictures. Tags that act
// without a script (a refresh, a prefetch, a base address) are renamed, so they mean nothing.
import { randomBytes } from "node:crypto";

const ACTING = /<(?=(?:meta|link|base)\b)/gi;

/** Tells the page how high the message is, and has every link open in a tab of its own. */
const SCRIPT = `(() => {
	const tell = () => parent.postMessage({ mailHeight: document.documentElement.offsetHeight }, "*");
	new ResizeObserver(tell).observe(document.documentElement);
	addEventListener("load", tell);
	addEventListener("click", (event) => {
		const link = event.target instanceof Element ? event.target.closest("a, area") : null;
		if (link === null) return;
		link.setAttribute("target", "_blank");
		link.setAttribute("rel", "noopener noreferrer");
	}, true);
})();`;

const STYLE = `html { background: #fff; color: #1a1a1a; color-scheme: light; font: 15px/1.5 system-ui, sans-serif; }
body { margin: 0; padding: 12px; overflow-wrap: anywhere; }
img { max-width: 100%; }`;

export function framePage(html: string, images: boolean, framer: string | undefined) {
	const nonce = randomBytes(18).toString("base64");
	const csp = [
		"default-src 'none'",
		`script-src 'nonce-${nonce}'`,
		"style-src 'unsafe-inline'",
		`img-src data:${images ? " https:" : ""}`,
		"font-src data:",
		"base-uri 'none'",
		"form-action 'none'",
		"sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox",
		...(images ? ["upgrade-insecure-requests"] : []),
		`frame-ancestors 'self'${framer === undefined ? "" : ` ${framer}`}`,
	].join("; ");
	return {
		body:
			`<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>${STYLE}</style>` +
			`<script nonce="${nonce}">${SCRIPT}</script></head><body>${html.replace(ACTING, "<x-")}</body></html>`,
		headers: {
			"Content-Security-Policy": csp,
			"Referrer-Policy": "no-referrer",
			"Cache-Control": "no-store",
			...(framer === undefined ? { "X-Frame-Options": "SAMEORIGIN" } : {}),
		},
	};
}
