// The part of `http_ece` (no types of its own) the plugin and its test use: a push message's encryption, RFC 8188/8291.
declare module "http_ece" {
	import type { ECDH } from "node:crypto";

	export function encrypt(
		body: Buffer,
		params: { version: "aes128gcm"; dh: string; privateKey: ECDH; salt: string; authSecret: string },
	): Buffer;
	export function decrypt(
		body: Buffer,
		params: { version: "aes128gcm"; privateKey: ECDH; authSecret: string },
	): Buffer;
}
