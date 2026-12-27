// What a device is called and how long it waits at first, from its sign-in's label ("Chrome · Linux").
import type { Device } from "./store.ts";

/** A device kept before delays were, or on a system nobody named, waits this long. */
const PHONE_DELAY = 30;

/** Seconds at first: a computer hears right away; a phone gives the person time to read on the computer. */
export function firstDelay(label: string): number {
	return /\b(Linux|Mac|Windows|ChromeOS)\b/.test(label) ? 0 : PHONE_DELAY;
}

export function delayOf(device: Device): number {
	return device.delay ?? PHONE_DELAY;
}

/** Helium says it is Chrome; its push service tells them apart. */
export function shownLabel(label: string, endpoint: string): string {
	return new URL(endpoint).hostname.endsWith("push.helium.computer") ? label.replace("Chrome", "Helium") : label;
}
