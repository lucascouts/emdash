import type { APIContext } from "astro";
import type { Kysely } from "kysely";

import { apiError } from "../../api/error.js";
import { isSetupKnownComplete, markSetupComplete } from "../../api/setup-state.js";
import { getAuthCookie, publicOriginIsHttps, setAuthCookie } from "../../auth/auth-cookie.js";
import {
	checkRateLimit,
	getClientNetwork,
	peekRateLimit,
	rateLimitResponse,
} from "../../auth/rate-limit.js";
import {
	getConfiguredSetupToken,
	MIN_SETUP_TOKEN_LENGTH,
	SETUP_TOKEN_FAILURE_WINDOW_SECONDS,
	SETUP_TOKEN_MAX_FAILURES,
	SETUP_TOKEN_COOKIE,
	SETUP_TOKEN_COOKIE_MAX_AGE_SECONDS,
	SETUP_TOKEN_HEADER,
	SETUP_TOKEN_QUERY_PARAM,
	setupTokenMatches,
} from "../../auth/setup-token.js";
import { getTrustedProxyHeaders } from "../../auth/trusted-proxy.js";
import type { Database } from "../../database/types.js";
import { isMissingTableError } from "../../utils/db-errors.js";

/** EmDash paths that stay open before setup: read-only, and needed by public pages or probes. */
const OPEN_BEFORE_SETUP = new Set([
	"/_emdash/api/setup/status",
	"/_emdash/api/health",
	"/_emdash/.well-known/auth",
]);
const OPEN_BEFORE_SETUP_PREFIXES = ["/_emdash/api/media/file/"];

const NO_STORE = { "Cache-Control": "private, no-store" };

const FAILURE_ENDPOINT = "setup/token";

let loggedShortToken = false;

function isEmDashPath(pathname: string): boolean {
	return pathname === "/_emdash" || pathname.startsWith("/_emdash/");
}

function isOpenBeforeSetup(pathname: string): boolean {
	return (
		OPEN_BEFORE_SETUP.has(pathname) ||
		OPEN_BEFORE_SETUP_PREFIXES.some((prefix) => pathname.startsWith(prefix))
	);
}

async function isSetupComplete(db: Kysely<Database>): Promise<boolean> {
	try {
		const row = await db
			.selectFrom("options")
			.select((eb) => [
				"value",
				eb
					.selectFrom("users")
					.select((u) => u.fn.countAll<number>().as("n"))
					.as("users"),
			])
			.where("name", "=", "emdash:setup_complete")
			.executeTakeFirst();
		if (!row || Number(row.users ?? 0) === 0) return false;
		const parsed: unknown = JSON.parse(row.value);
		return parsed === true || parsed === "true";
	} catch (error) {
		if (isMissingTableError(error) || error instanceof SyntaxError) return false;
		throw error;
	}
}

function withNoStore(response: Response): Response {
	for (const [name, value] of Object.entries(NO_STORE)) response.headers.set(name, value);
	return response;
}

function refusal(pathname: string): Response {
	if (pathname.startsWith("/_emdash/admin")) {
		return new Response(
			"This site is waiting for its first-run setup. Open the setup link that includes the setup token.\n",
			{ status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE } },
		);
	}
	return withNoStore(
		apiError(
			"SETUP_TOKEN_REQUIRED",
			"Setup is protected by a setup token. Send it in the X-EmDash-Setup-Token header.",
			403,
		),
	);
}

function misconfigured(pathname: string): Response {
	if (pathname.startsWith("/_emdash/admin")) {
		return new Response(
			"Setup is closed: EMDASH_SETUP_TOKEN is too short. Replace it with a long random value.\n",
			{ status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE } },
		);
	}
	return withNoStore(
		apiError(
			"SETUP_TOKEN_TOO_SHORT",
			`Setup is closed: EMDASH_SETUP_TOKEN must be at least ${MIN_SETUP_TOKEN_LENGTH} characters.`,
			503,
		),
	);
}

function secondsLeftInFailureWindow(): number {
	const windowMs = SETUP_TOKEN_FAILURE_WINDOW_SECONDS * 1000;
	return Math.ceil((windowMs - (Date.now() % windowMs)) / 1000);
}

/**
 * Require `EMDASH_SETUP_TOKEN` on EmDash routes until setup is complete.
 *
 * Returns a response to send instead of the route, or null to continue. The
 * token is accepted in the `X-EmDash-Setup-Token` header, in a cookie, or as
 * `?setup_token=` on a GET; the query form sets the cookie and redirects to
 * the same URL without the token, so it doesn't stay in history or a Referer.
 *
 * `pathname` is the canonical, base-free path (`stripBasePath`).
 */
export async function enforceSetupToken(
	context: Pick<APIContext, "request" | "url" | "cookies" | "locals" | "redirect">,
	pathname: string,
): Promise<Response | null> {
	const token = getConfiguredSetupToken();
	if (!token || !isEmDashPath(pathname) || isOpenBeforeSetup(pathname)) return null;
	if (isSetupKnownComplete()) return null;

	const db = context.locals.emdash?.db;
	if (!db) return null;

	if (await isSetupComplete(db)) {
		markSetupComplete();
		return null;
	}

	if (token.length < MIN_SETUP_TOKEN_LENGTH) {
		if (!loggedShortToken) {
			loggedShortToken = true;
			console.error(
				`[setup-token] EMDASH_SETUP_TOKEN is shorter than ${MIN_SETUP_TOKEN_LENGTH} characters, so setup stays closed. Set a long random value, for example from \`openssl rand -base64 32\`.`,
			);
		}
		return misconfigured(pathname);
	}

	const secure = publicOriginIsHttps(context.url, context.locals.emdash?.config);
	const fromQuery =
		context.request.method === "GET" ? context.url.searchParams.get(SETUP_TOKEN_QUERY_PARAM) : null;
	const presented =
		fromQuery ??
		context.request.headers.get(SETUP_TOKEN_HEADER) ??
		getAuthCookie(context.cookies, SETUP_TOKEN_COOKIE, secure);
	if (!presented) return refusal(pathname);

	// Checked before comparing, so a client over the limit learns nothing from a correct guess.
	const client = getClientNetwork(
		context.request,
		getTrustedProxyHeaders(context.locals.emdash?.config),
	);
	const failures = await peekRateLimit(
		db,
		client,
		FAILURE_ENDPOINT,
		SETUP_TOKEN_FAILURE_WINDOW_SECONDS,
	);
	if (failures >= SETUP_TOKEN_MAX_FAILURES) {
		return withNoStore(rateLimitResponse(secondsLeftInFailureWindow()));
	}

	if (!(await setupTokenMatches(presented, token))) {
		await checkRateLimit(
			db,
			client,
			FAILURE_ENDPOINT,
			SETUP_TOKEN_MAX_FAILURES,
			SETUP_TOKEN_FAILURE_WINDOW_SECONDS,
		);
		return refusal(pathname);
	}

	if (fromQuery !== null) {
		setAuthCookie(
			context.cookies,
			SETUP_TOKEN_COOKIE,
			secure,
			fromQuery.trim(),
			SETUP_TOKEN_COOKIE_MAX_AGE_SECONDS,
		);
		const clean = new URL(context.url);
		clean.searchParams.delete(SETUP_TOKEN_QUERY_PARAM);
		return withNoStore(context.redirect(`${clean.pathname}${clean.search}`, 303));
	}

	return null;
}
