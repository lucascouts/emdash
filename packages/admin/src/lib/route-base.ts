declare const __EMDASH_ROUTE_BASE__: string | undefined;
declare const __EMDASH_ROUTE_PREFIX__: string | undefined;
declare const __EMDASH_ADMIN_PATH__: string | undefined;
declare const __EMDASH_ASTRO_BASE__: string | undefined;

const CANONICAL_PREFIX = "/_emdash";
const CANONICAL_ADMIN_PATH = "/admin";

/** The admin's path under the route prefix: `/admin` unless `adminPath` chose another one. */
export const ADMIN_PATH =
	typeof __EMDASH_ADMIN_PATH__ !== "undefined" && __EMDASH_ADMIN_PATH__
		? __EMDASH_ADMIN_PATH__
		: CANONICAL_ADMIN_PATH;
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

export const ADMIN_BASEPATH = `${EMDASH_BASE}${ADMIN_PATH}`;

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
	if (EMDASH_BASE === CANONICAL_PREFIX && ADMIN_PATH === CANONICAL_ADMIN_PATH) return path;
	if (path === CANONICAL_PREFIX) return EMDASH_BASE;
	if (path.startsWith(`${CANONICAL_PREFIX}/`)) {
		const rest = path.slice(CANONICAL_PREFIX.length);
		const isAdmin = rest === CANONICAL_ADMIN_PATH || rest.startsWith(`${CANONICAL_ADMIN_PATH}/`);
		return `${EMDASH_BASE}${isAdmin ? `${ADMIN_PATH}${rest.slice(CANONICAL_ADMIN_PATH.length)}` : rest}`;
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
