import { DEFAULT_ROUTE_PREFIX, ROOT_PREFIX_PATHS } from "../../api/public-url.js";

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

/** Rewrite an injected route pattern from the canonical `/_emdash` namespace to `prefix`. */
export function applyRoutePrefix(pattern: string, prefix: string): string {
	if (prefix === DEFAULT_ROUTE_PREFIX) return pattern;
	if (pattern === DEFAULT_ROUTE_PREFIX) return prefix || "/";
	if (pattern.startsWith(`${DEFAULT_ROUTE_PREFIX}/`)) {
		return `${prefix}${pattern.slice(DEFAULT_ROUTE_PREFIX.length)}`;
	}
	return pattern;
}

/**
 * Top-level `src/pages` names a prefix would take over: the prefix's first
 * segment, or every root EmDash path when the prefix is the site root.
 */
export function routePrefixPageNames(prefix: string): string[] {
	if (prefix === DEFAULT_ROUTE_PREFIX) return [];
	if (prefix === "") return ROOT_PREFIX_PATHS.map((path) => path.slice(1));
	return [prefix.slice(1)];
}
