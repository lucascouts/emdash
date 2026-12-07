/**
 * Base-path helpers and the passkey origin allow-list. The site's origin is
 * decided in `site-origin.ts`.
 *
 * Workers-safe: no Node.js imports.
 */

import { _resetEnvSiteUrlCache, getSiteOrigin, type SiteUrlConfig } from "./site-origin.js";

export {
	getConfiguredOrigin,
	getEnvSiteUrl,
	getSiteOrigin,
	type SiteUrlConfig,
} from "./site-origin.js";

const TRAILING_SLASH_RE = /\/$/;

/** @internal Reset cached env values — test-only. */
export function _resetEnvCache(): void {
	_resetEnvSiteUrlCache();
	_envAllowedOrigins = null;
}

/**
 * The configured origin, else the request's. The same as `getSiteOrigin`
 * without stored values; auth provider routes import it from
 * `emdash/api/route-utils`.
 */
export function getPublicOrigin(url: URL, config?: SiteUrlConfig): string {
	return getSiteOrigin(url, config);
}

/**
 * Resolve additional accepted passkey origins from runtime environment.
 *
 * Reads `EMDASH_ALLOWED_ORIGINS` (comma-separated list of origins) for
 * multi-origin deployments where the same RP is reachable under several
 * hostnames sharing the registrable parent domain (e.g. apex + preview).
 *
 * Each entry is parsed via `new URL()` and reduced to its `origin`. Unlike
 * `getEnvSiteUrl` (which silently falls back to `url.origin` on bad input),
 * this throws on any unparseable or non-http(s) entry — `EMDASH_ALLOWED_ORIGINS`
 * is an allowlist for passkey verification, so silently dropping a typo would
 * surface as "I can't authenticate on this origin" with no diagnostic. Fail
 * loud at first read.
 *
 * Uses `process.env` (Vite leaves it untouched at runtime). Result is cached
 * on success.
 */
let _envAllowedOrigins: string[] | null = null;

export function getEnvAllowedOrigins(): string[] {
	if (_envAllowedOrigins !== null) return _envAllowedOrigins;
	const raw = typeof process !== "undefined" ? process.env?.EMDASH_ALLOWED_ORIGINS || "" : "";
	const parsed: string[] = [];
	for (const entry of raw.split(",")) {
		const trimmed = entry.trim();
		if (!trimmed) continue;
		let u: URL;
		try {
			u = new URL(trimmed);
		} catch (e) {
			throw new Error(`EmDash config error in EMDASH_ALLOWED_ORIGINS: invalid URL: "${trimmed}"`, {
				cause: e,
			});
		}
		if (u.protocol !== "http:" && u.protocol !== "https:") {
			throw new Error(
				`EmDash config error in EMDASH_ALLOWED_ORIGINS: origin must be http or https: "${trimmed}" (got ${u.protocol})`,
			);
		}
		parsed.push(u.origin);
	}
	_envAllowedOrigins = parsed;
	return parsed;
}

/** Public site root including Astro's base, without duplicating a stored base path. */
export function getPublicSiteUrl(
	url: URL,
	config: SiteUrlConfig | undefined,
	storedUrl: string | undefined,
	base: string,
): string {
	return withBasePath(storedUrl || getSiteOrigin(url, config), base);
}

/** Astro's base without its trailing slash: `""` at the root, `"/blog"` under a base. */
export function getBasePath(): string {
	// Packages that Vite leaves external, such as the workerd plugin bridge,
	// load this module natively, where `import.meta.env` is undefined.
	return (import.meta.env?.BASE_URL ?? "/").replace(TRAILING_SLASH_RE, "");
}

declare const __EMDASH_ROUTE_PREFIX__: string | undefined;
declare const __EMDASH_ADMIN_PATH__: string | undefined;

/** The canonical namespace that route checks and `emdashPath()` inputs are written against. */
export const DEFAULT_ROUTE_PREFIX = "/_emdash";

/** The admin's path under the route prefix, unless `adminPath` chooses another one. */
export const DEFAULT_ADMIN_PATH = "/admin";

/** Paths under the route prefix that belong to EmDash besides the admin. */
export const EMDASH_NON_ADMIN_PATHS = ["/api", "/oauth", "/visual-editing"] as const;
const ROOT_PREFIX_EXACT_PATHS = ["/.well-known/auth"] as const;

function isUnderPath(pathname: string, path: string): boolean {
	return pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * With `routePrefix: "/"` the prefix is empty and EmDash routes sit at the
 * site root. Only these paths, matched on whole segments, belong to EmDash
 * then; every other path stays a site page.
 */
export function rootPrefixPaths(adminPath: string = getAdminPath()): string[] {
	return [adminPath, ...EMDASH_NON_ADMIN_PATHS];
}

/** Whether a base-free `pathname` is an EmDash route when the prefix is the site root. */
export function isRootPrefixedPath(pathname: string): boolean {
	return (
		ROOT_PREFIX_EXACT_PATHS.some((path) => pathname === path) ||
		rootPrefixPaths().some((path) => isUnderPath(pathname, path))
	);
}

/** The configured `adminPath`, `/admin` unless the site chose another one. */
export function getAdminPath(): string {
	return typeof __EMDASH_ADMIN_PATH__ !== "undefined" && __EMDASH_ADMIN_PATH__
		? __EMDASH_ADMIN_PATH__
		: DEFAULT_ADMIN_PATH;
}

/** A canonical path under `/_emdash` (`/admin/login`) as served under the prefix (`/panel/login`). */
export function toServedAdminPath(rest: string, adminPath: string): string {
	if (adminPath === DEFAULT_ADMIN_PATH || !isUnderPath(rest, DEFAULT_ADMIN_PATH)) return rest;
	return `${adminPath}${rest.slice(DEFAULT_ADMIN_PATH.length)}`;
}

/**
 * The reverse of {@link toServedAdminPath}. Returns `undefined` for the
 * default `/admin` when `adminPath` moved the admin elsewhere: that path no
 * longer belongs to EmDash.
 */
export function toCanonicalAdminPath(rest: string, adminPath: string): string | undefined {
	if (adminPath === DEFAULT_ADMIN_PATH) return rest;
	if (isUnderPath(rest, adminPath)) return `${DEFAULT_ADMIN_PATH}${rest.slice(adminPath.length)}`;
	if (isUnderPath(rest, DEFAULT_ADMIN_PATH)) return undefined;
	return rest;
}

/**
 * The configured `routePrefix`: `/_emdash` unless the site chose another one,
 * and `""` when the site chose the root.
 */
export function getRoutePrefix(): string {
	return typeof __EMDASH_ROUTE_PREFIX__ !== "undefined"
		? __EMDASH_ROUTE_PREFIX__
		: DEFAULT_ROUTE_PREFIX;
}

/**
 * Browser-facing path of an EmDash route, under Astro's base and the configured
 * route prefix. Takes the canonical `/_emdash/...` form so call sites stay
 * greppable: `emdashPath("/_emdash/admin/login")` -> `/blog/cms/admin/login`.
 */
export function emdashPath(canonicalPath: string): string {
	const rest = canonicalPath.startsWith(`${DEFAULT_ROUTE_PREFIX}/`)
		? canonicalPath.slice(DEFAULT_ROUTE_PREFIX.length)
		: canonicalPath === DEFAULT_ROUTE_PREFIX
			? ""
			: undefined;
	if (rest === undefined) return withBase(canonicalPath);
	return `${getBasePath()}${getRoutePrefix()}${toServedAdminPath(rest, getAdminPath())}` || "/";
}

/**
 * A redirect whose `Location` names a canonical `/_emdash/...` path on this
 * site, rewritten to the served path. Route handlers redirect to canonical
 * paths; without this, a custom `routePrefix`, `adminPath`, or Astro base
 * would send the browser to a path that does not exist. Other responses are
 * returned unchanged. `siteOrigin` is the origin handlers redirect to, from
 * `getSiteOrigin()`.
 */
export function toServedRedirect(
	response: Response,
	requestUrl: URL,
	siteOrigin: string,
): Response {
	if (response.status < 300 || response.status > 399) return response;
	const location = response.headers.get("Location");
	if (!location) return response;
	let target: URL;
	try {
		target = new URL(location, new URL(`${requestUrl.pathname}${requestUrl.search}`, siteOrigin));
	} catch {
		return response;
	}
	if (target.origin !== siteOrigin) return response;
	if (
		target.pathname !== DEFAULT_ROUTE_PREFIX &&
		!target.pathname.startsWith(`${DEFAULT_ROUTE_PREFIX}/`)
	) {
		return response;
	}
	const servedPath = emdashPath(target.pathname);
	if (servedPath === target.pathname) return response;
	const isAbsolute = location.startsWith(`${siteOrigin}/`) || location.startsWith("//");
	const served = `${servedPath}${target.search}${target.hash}`;
	const headers = new Headers(response.headers);
	headers.set("Location", isAbsolute ? `${target.origin}${served}` : served);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

/** Map a base-free pathname under the configured prefix to its canonical `/_emdash` form. */
function canonicalizeRoutePrefix(pathname: string): string {
	const prefix = getRoutePrefix();
	let rest: string | undefined;
	if (prefix === "") rest = isRootPrefixedPath(pathname) ? pathname : undefined;
	else if (pathname === prefix) rest = "";
	else if (pathname.startsWith(`${prefix}/`)) rest = pathname.slice(prefix.length);
	if (rest === undefined) return pathname;
	const canonical = toCanonicalAdminPath(rest, getAdminPath());
	return canonical === undefined ? pathname : `${DEFAULT_ROUTE_PREFIX}${canonical}`;
}

/**
 * `pathname` without Astro's base and with the configured route prefix mapped
 * back to `/_emdash`, for comparing with canonical route paths such as
 * `/_emdash/api`. Astro also serves routes without the base, so a pathname
 * that does not start with it keeps its leading segments.
 *
 * Astro serves a base such as `/über` at its percent-encoded form, so the base
 * is compared with the decoded leading segments. The rest of the pathname
 * keeps its original encoding.
 */
export function stripBasePath(pathname: string): string {
	return canonicalizeRoutePrefix(stripAstroBase(pathname));
}

function stripAstroBase(pathname: string): string {
	const base = getBasePath();
	if (!base) return pathname;
	if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length);

	const baseSegments = base.slice(1).split("/");
	const segments = pathname.slice(1).split("/");
	if (!pathname.startsWith("/") || segments.length <= baseSegments.length) return pathname;
	for (const [index, baseSegment] of baseSegments.entries()) {
		const segment = decodePathSegment(segments[index] ?? "");
		if (segment === undefined || segment !== (decodePathSegment(baseSegment) ?? baseSegment)) {
			return pathname;
		}
	}
	return `/${segments.slice(baseSegments.length).join("/")}`;
}

function decodePathSegment(segment: string): string | undefined {
	try {
		return decodeURIComponent(segment);
	} catch {
		return undefined;
	}
}

/** Prefix a root-relative site path with Astro's base. */
export function withBase(path: string): string {
	return `${getBasePath()}${path}`;
}

/** Append Astro's base to an absolute site URL unless its pathname already ends with it. */
export function withBasePath(siteUrl: string, base: string): string {
	const trimmed = siteUrl.replace(TRAILING_SLASH_RE, "");
	const basePath = base.replace(TRAILING_SLASH_RE, "");
	if (!basePath) return trimmed;
	const pathname = new URL(trimmed).pathname.replace(TRAILING_SLASH_RE, "");
	return pathname.endsWith(basePath) ? trimmed : `${trimmed}${basePath}`;
}
