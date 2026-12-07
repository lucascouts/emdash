declare const __EMDASH_ROUTE_BASE__: string | undefined;
declare const __EMDASH_ROUTE_PREFIX__: string | undefined;
declare const __EMDASH_ASTRO_BASE__: string | undefined;

const CANONICAL_PREFIX = "/_emdash";
const ROOT_PREFIX_PATHS = ["/api", "/oauth", "/visual-editing", "/.well-known/auth"];

/**
 * Astro's base plus the configured route prefix, e.g. `/blog/cms`; `/_emdash`
 * by default. With `routePrefix: "/"` it is just the base, `""` at the root.
 */
export const EMDASH_BASE =
	typeof __EMDASH_ROUTE_BASE__ !== "undefined" ? __EMDASH_ROUTE_BASE__ : CANONICAL_PREFIX;

/** Whether EmDash routes sit at the site root (`routePrefix: "/"`). */
const ROOT_PREFIX =
	typeof __EMDASH_ROUTE_PREFIX__ !== "undefined" && __EMDASH_ROUTE_PREFIX__ === "";

export const ADMIN_BASEPATH = `${EMDASH_BASE}/admin`;

/** Astro's `base` without its trailing slash; `""` at the root. */
export const ASTRO_BASE =
	typeof __EMDASH_ASTRO_BASE__ !== "undefined" && __EMDASH_ASTRO_BASE__
		? __EMDASH_ASTRO_BASE__
		: "";

/**
 * Served path for a canonical `/_emdash/...` path. Other paths, including ones
 * already under {@link EMDASH_BASE}, are returned unchanged, so applying it twice
 * is harmless.
 */
export function emdashPath(path: string): string {
	if (EMDASH_BASE === CANONICAL_PREFIX) return path;
	if (path === CANONICAL_PREFIX) return EMDASH_BASE;
	if (path.startsWith(`${CANONICAL_PREFIX}/`)) {
		return `${EMDASH_BASE}${path.slice(CANONICAL_PREFIX.length)}`;
	}
	return path;
}

/**
 * Whether a served path is a non-admin EmDash route (API, OAuth, visual
 * editing). With a root prefix only those paths count, so site pages under
 * the same base are not mistaken for EmDash routes.
 */
export function isEmDashServedPath(path: string): boolean {
	if (path.startsWith(`${CANONICAL_PREFIX}/`)) return true;
	if (!ROOT_PREFIX) return path.startsWith(`${EMDASH_BASE}/`);
	if (!path.startsWith(`${EMDASH_BASE}/`)) return false;
	const rest = path.slice(EMDASH_BASE.length);
	return ROOT_PREFIX_PATHS.some(
		(root) => rest === root || rest.startsWith(`${root}/`) || rest.startsWith(`${root}?`),
	);
}
