/**
 * Optional first-run setup token.
 *
 * When `EMDASH_SETUP_TOKEN` is set, a site whose setup is not complete serves
 * its EmDash routes only to requests that carry the token. Without it, the
 * first visitor to reach the setup wizard, or the first sign-in through an
 * OAuth provider, would become the site's Admin.
 */

import type { AuthCookie } from "./auth-cookie.js";

export const SETUP_TOKEN_ENV = "EMDASH_SETUP_TOKEN";
export const SETUP_TOKEN_HEADER = "x-emdash-setup-token";
/** Set from a setup link; `__Host-` prefixed on HTTPS like the other auth cookies. */
export const SETUP_TOKEN_COOKIE: AuthCookie = {
	name: "emdash_setup_token",
	sameSite: "lax",
};
export const SETUP_TOKEN_QUERY_PARAM = "setup_token";
/** How long the cookie set from a setup link keeps the browser authorized. */
export const SETUP_TOKEN_COOKIE_MAX_AGE_SECONDS = 60 * 60;
/** A shorter token is a configuration error: setup stays closed until it is replaced. */
export const MIN_SETUP_TOKEN_LENGTH = 32;
/** Wrong tokens allowed per client network in each window before setup answers 429. */
export const SETUP_TOKEN_MAX_FAILURES = 10;
export const SETUP_TOKEN_FAILURE_WINDOW_SECONDS = 15 * 60;

/** The configured setup token, or null when the gate is off. */
export function getConfiguredSetupToken(): string | null {
	const value = typeof process !== "undefined" ? process.env[SETUP_TOKEN_ENV] : undefined;
	const token = value?.trim();
	return token ? token : null;
}

async function sha256(value: string): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

/**
 * Compare a presented token with the configured one in constant time. Both
 * are hashed first, so neither the length nor the content of the configured
 * token shows in the timing.
 */
export async function setupTokenMatches(
	candidate: string | null | undefined,
	expected: string,
): Promise<boolean> {
	if (!candidate) return false;
	const [a, b] = await Promise.all([sha256(candidate.trim()), sha256(expected)]);
	let difference = 0;
	for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
	return difference === 0;
}
