declare const __EMDASH_ROUTE_BASE__: string | undefined;
declare const __EMDASH_ASTRO_BASE__: string | undefined;

const CANONICAL_PREFIX = "/_emdash";

/** Astro's base plus the configured route prefix, e.g. `/blog/cms`; `/_emdash` by default. */
export const EMDASH_BASE =
	typeof __EMDASH_ROUTE_BASE__ !== "undefined" && __EMDASH_ROUTE_BASE__
		? __EMDASH_ROUTE_BASE__
		: CANONICAL_PREFIX;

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
