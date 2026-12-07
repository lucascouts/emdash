const TRAILING_SLASH_RE = /\/$/;

declare const __EMDASH_ROUTE_PREFIX__: string | undefined;
declare const __EMDASH_ADMIN_PATH__: string | undefined;

const DEFAULT_ROUTE_PREFIX = "/_emdash";
const DEFAULT_ADMIN_PATH = "/admin";
const NON_ADMIN_ROOT_PATHS = ["/api", "/oauth", "/visual-editing"];
const ROOT_PREFIX_EXACT_PATHS = new Set(["/.well-known/auth"]);

function isUnderPath(pathname: string, path: string): boolean {
	return pathname === path || pathname.startsWith(`${path}/`);
}

/** Mirrors `toCanonicalAdminPath` in `emdash`'s `api/public-url.ts`. */
function toCanonicalAdminPath(rest: string, adminPath: string): string | undefined {
	if (adminPath === DEFAULT_ADMIN_PATH) return rest;
	if (isUnderPath(rest, adminPath)) return `${DEFAULT_ADMIN_PATH}${rest.slice(adminPath.length)}`;
	if (isUnderPath(rest, DEFAULT_ADMIN_PATH)) return undefined;
	return rest;
}

/**
 * `pathname` without Astro's base and with the configured route prefix mapped
 * back to `/_emdash`, for comparing with canonical route paths such as
 * `/_emdash/api`. Mirrors `stripBasePath` in `emdash`'s `api/public-url.ts`.
 */
export function stripBasePath(pathname: string): string {
	const path = stripAstroBase(pathname);
	const prefix =
		typeof __EMDASH_ROUTE_PREFIX__ !== "undefined" ? __EMDASH_ROUTE_PREFIX__ : DEFAULT_ROUTE_PREFIX;
	const adminPath =
		typeof __EMDASH_ADMIN_PATH__ !== "undefined" && __EMDASH_ADMIN_PATH__
			? __EMDASH_ADMIN_PATH__
			: DEFAULT_ADMIN_PATH;
	let rest: string | undefined;
	if (prefix === "") {
		const isEmDashPath =
			ROOT_PREFIX_EXACT_PATHS.has(path) ||
			[adminPath, ...NON_ADMIN_ROOT_PATHS].some((root) => isUnderPath(path, root));
		rest = isEmDashPath ? path : undefined;
	} else if (path === prefix) rest = "";
	else if (path.startsWith(`${prefix}/`)) rest = path.slice(prefix.length);
	if (rest === undefined) return path;
	const canonical = toCanonicalAdminPath(rest, adminPath);
	return canonical === undefined ? path : `${DEFAULT_ROUTE_PREFIX}${canonical}`;
}

/**
 * `pathname` without Astro's base, for comparing with base-free route paths
 * such as `/_emdash/api`. Astro also serves routes without the base, so a
 * pathname that does not start with it is returned unchanged.
 *
 * Astro serves a base such as `/über` at its percent-encoded form, so the base
 * is compared with the decoded leading segments. The rest of the pathname
 * keeps its original encoding.
 */
function stripAstroBase(pathname: string): string {
	// Code that Vite leaves external loads this module natively, where
	// `import.meta.env` is undefined.
	const base = (import.meta.env?.BASE_URL ?? "/").replace(TRAILING_SLASH_RE, "");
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
