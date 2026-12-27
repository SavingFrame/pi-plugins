// This Pi's key pair for push services (VAPID, RFC 8292): a browser subscribes with the public key, and each request is
// signed with the private one.
import { createECDH, createPrivateKey, sign } from "node:crypto";

/** The key pair as raw bytes in base64url: the public point uncompressed (65 bytes), the private scalar (32 bytes). */
export type Keys = { readonly publicKey: string; readonly privateKey: string };

/** How long a signature lasts: at most a day is allowed. */
const LASTS_S = 12 * 60 * 60;

export function generateKeys(): Keys {
	const pair = createECDH("prime256v1");
	pair.generateKeys();
	// The private scalar comes without its leading zeros.
	const scalar = Buffer.alloc(32);
	const bytes = pair.getPrivateKey();
	bytes.copy(scalar, 32 - bytes.length);
	return { publicKey: pair.getPublicKey("base64url"), privateKey: scalar.toString("base64url") };
}

/** The `Authorization` header of a request to `endpoint`, from the Pi whose https address is `contact`. */
export function authorization(endpoint: string, contact: string, { publicKey, privateKey }: Keys): string {
	const point = Buffer.from(publicKey, "base64url");
	const key = createPrivateKey({
		format: "jwk",
		key: {
			kty: "EC",
			crv: "P-256",
			x: point.subarray(1, 33).toString("base64url"),
			y: point.subarray(33).toString("base64url"),
			d: privateKey,
		},
	});
	const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + LASTS_S, sub: contact };
	const text = [{ typ: "JWT", alg: "ES256" }, claims]
		.map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
		.join(".");
	const signature = sign("sha256", Buffer.from(text), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
	return `vapid t=${text}.${signature}, k=${publicKey}`;
}
