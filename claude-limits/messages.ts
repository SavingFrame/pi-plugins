// The plugin's texts people read.
import { formatNumber, formatTime } from "@earendil-works/pi-roam/v1";
import { claudeLimitsPlugin } from "./plugin.ts";

const PERCENT: Intl.NumberFormatOptions = { style: "percent", maximumFractionDigits: 0 };
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };
const DAY: Intl.DateTimeFormatOptions = {
	weekday: "short",
	month: "short",
	day: "numeric",
	hour: "numeric",
	minute: "2-digit",
};

const percent = (value: number) => formatNumber(value / 100, PERCENT);

/** A length of time in its two largest units, as each language shortens them. */
const lasting = (ms: number, [d, h, m]: readonly [string, string, string]): string => {
	const minutes = Math.max(1, Math.ceil(ms / 60_000));
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	if (days > 0) return `${days}${d} ${hours}${h}`;
	return hours > 0 ? `${hours}${h} ${minutes % 60}${m}` : `${minutes}${m}`;
};
const EN = ["d", "h", "m"] as const;
const DE = [" T", " Std.", " Min."] as const;

export const messages = claudeLimitsPlugin.messages({
	en: {
		title: "Claude limits",
		plan: (name: string) => `${name} plan`,
		session: "5-hour limit",
		weekly: "Weekly limit",
		model: (name: string) => `Weekly limit · ${name}`,
		percent,
		resets: (left: number, at: number, today: boolean) =>
			`Resets in ${lasting(left, EN)} · ${formatTime(at, today ? CLOCK : DAY)}`,
		resetDue: "Resetting now",
		noReset: "Starts with your next message",
		close: "Close to the limit",
		critical: "Almost used up",
		reached: "Limit reached",
		shares: "This week's usage",
		creditsOn: "Usage credits are on: Claude keeps working past these limits and bills the extra usage.",
		updatedNow: "Updated just now",
		updated: (ago: number) => `Updated ${lasting(ago, EN)} ago`,
		refresh: "Refresh",
		loading: "Reading your limits…",
		usualAccount: "Personal",
		missing: "Claude Code isn't installed on this Pi's machine, or Pi can't find it.",
		signedOut: "This account isn't signed in with a Claude subscription. Start it in a terminal and use /login.",
		failed: "Claude Code didn't give your limits.",
		stale: "The numbers below are from the last time it worked.",
		ownersOnly: "Only an owner of this Pi can see its Claude limits.",
		chip: (session: string, weekly: string) => `5h ${session} · 7d ${weekly}`,
		chipLabel: (session: string, weekly: string) => `Claude limits: 5-hour ${session} used, weekly ${weekly} used`,
		chipOf: (name: string, limits: string) => `${name} · ${limits}`,
		chipStale: (label: string) => `${label}. Out of date`,
		unknown: "–",
	},
	de: {
		title: "Claude-Limits",
		plan: (name: string) => `${name}-Tarif`,
		session: "5-Stunden-Limit",
		weekly: "Wochenlimit",
		model: (name: string) => `Wochenlimit · ${name}`,
		percent,
		resets: (left: number, at: number, today: boolean) =>
			`Zurückgesetzt in ${lasting(left, DE)} · ${formatTime(at, today ? CLOCK : DAY)}`,
		resetDue: "Wird gerade zurückgesetzt",
		noReset: "Beginnt mit deiner nächsten Nachricht",
		close: "Fast am Limit",
		critical: "Fast aufgebraucht",
		reached: "Limit erreicht",
		shares: "Nutzung in dieser Woche",
		creditsOn:
			"Nutzungsguthaben ist an: Claude arbeitet über diese Limits hinaus weiter und berechnet die Mehrnutzung.",
		updatedNow: "Gerade aktualisiert",
		updated: (ago: number) => `Vor ${lasting(ago, DE)} aktualisiert`,
		refresh: "Aktualisieren",
		loading: "Deine Limits werden gelesen…",
		usualAccount: "Privat",
		missing: "Claude Code ist auf dem Rechner dieses Pi nicht installiert, oder Pi findet es nicht.",
		signedOut: "Dieses Konto ist nicht mit einem Claude-Abo angemeldet. Starte es im Terminal und nutze /login.",
		failed: "Claude Code hat deine Limits nicht geliefert.",
		stale: "Die Zahlen unten stammen vom letzten erfolgreichen Abruf.",
		ownersOnly: "Nur Eigentümer dieses Pi sehen seine Claude-Limits.",
		chip: (session: string, weekly: string) => `5 Std. ${session} · 7 T ${weekly}`,
		chipLabel: (session: string, weekly: string) =>
			`Claude-Limits: 5 Stunden ${session} genutzt, Woche ${weekly} genutzt`,
		chipOf: (name: string, limits: string) => `${name} · ${limits}`,
		chipStale: (label: string) => `${label}. Veraltet`,
		unknown: "–",
	},
});
