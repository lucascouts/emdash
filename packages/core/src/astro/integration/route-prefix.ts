import {
	DEFAULT_ADMIN_PATH,
	DEFAULT_ROUTE_PREFIX,
	EMDASH_NON_ADMIN_PATHS,
	rootPrefixPaths,
	toServedAdminPath,
} from "../../api/public-url.js";

const ROUTE_PREFIX_PATTERN = /^(?:\/[A-Za-z0-9._~-]+)+$/;
const TRAILING_SLASHES = /\/+$/;
const DOT_SEGMENT = /\/\.{1,2}(?:\/|$)/;

/** Path namespaces Astro serves itself; an EmDash prefix there would shadow or be shadowed. */
const ASTRO_RESERVED_PREFIXES = ["/_astro", "/_image", "/_server-islands", "/_actions"];

/**
 * Validate and normalize the `routePrefix` option. `"/"` puts EmDash at the
 * site root and normalizes to `""`.
 *
 * @internal Exported for unit testing.
 */
export function normalizeRoutePrefix(raw: string): string {
	if (raw.trim() === "/") return "";
	const prefix = raw.trim().replace(TRAILING_SLASHES, "");
	if (!ROUTE_PREFIX_PATTERN.test(prefix) || DOT_SEGMENT.test(prefix)) {
		throw new Error(
			`EmDash config error: routePrefix must be "/" or a path such as "/cms" (one or more segments of letters, digits, ".", "_", "~" or "-", no "." or ".." segments), got "${raw}".`,
		);
	}
	const reserved = ASTRO_RESERVED_PREFIXES.find(
		(astroPrefix) => prefix === astroPrefix || prefix.startsWith(`${astroPrefix}/`),
	);
	if (reserved) {
		throw new Error(
			`EmDash config error: routePrefix "${raw}" is inside "${reserved}", which Astro serves itself.`,
		);
	}
	return prefix;
}

/**
 * Validate and normalize the `adminPath` option: the admin's path under the
 * route prefix, `/admin` by default.
 *
 * @internal Exported for unit testing.
 */
export function normalizeAdminPath(raw: string): string {
	const adminPath = raw.trim().replace(TRAILING_SLASHES, "");
	if (!ROUTE_PREFIX_PATTERN.test(adminPath) || DOT_SEGMENT.test(adminPath)) {
		throw new Error(
			`EmDash config error: adminPath must be a path such as "/panel" (one or more segments of letters, digits, ".", "_", "~" or "-", no "." or ".." segments), got "${raw}".`,
		);
	}
	const taken = [...EMDASH_NON_ADMIN_PATHS, "/.well-known", ...ASTRO_RESERVED_PREFIXES].find(
		(path) =>
			adminPath === path || adminPath.startsWith(`${path}/`) || path.startsWith(`${adminPath}/`),
	);
	if (taken) {
		throw new Error(
			`EmDash config error: adminPath "${raw}" overlaps "${taken}", which EmDash or Astro already serves.`,
		);
	}
	return adminPath;
}

/**
 * Rewrite an injected route pattern from the canonical `/_emdash` namespace
 * to `prefix`, with the admin moved to `adminPath`.
 */
export function applyRoutePrefix(
	pattern: string,
	prefix: string,
	adminPath: string = DEFAULT_ADMIN_PATH,
): string {
	if (pattern === DEFAULT_ROUTE_PREFIX) return prefix || "/";
	if (pattern.startsWith(`${DEFAULT_ROUTE_PREFIX}/`)) {
		return `${prefix}${toServedAdminPath(pattern.slice(DEFAULT_ROUTE_PREFIX.length), adminPath)}`;
	}
	return pattern;
}

/**
 * Top-level `src/pages` names a prefix would take over: the prefix's first
 * segment, or every root EmDash path when the prefix is the site root.
 */
export function routePrefixPageNames(
	prefix: string,
	adminPath: string = DEFAULT_ADMIN_PATH,
): string[] {
	if (prefix === DEFAULT_ROUTE_PREFIX) return [];
	if (prefix === "") return rootPrefixPaths(adminPath).map((path) => path.slice(1));
	return [prefix.slice(1)];
}
