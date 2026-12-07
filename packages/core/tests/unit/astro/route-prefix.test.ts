import { afterEach, describe, expect, it, vi } from "vitest";

import { emdashPath, stripBasePath } from "../../../src/api/public-url.js";
import {
	applyRoutePrefix,
	normalizeRoutePrefix,
	routePrefixPageNames,
} from "../../../src/astro/integration/route-prefix.js";
import { buildRenderMediaUrl } from "../../../src/media/url.js";
import { roomIdFromPath } from "../../../src/rooms/types.js";

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("normalizeRoutePrefix()", () => {
	it.each([
		["/cms", "/cms"],
		["/cms/", "/cms"],
		[" /cms/panel ", "/cms/panel"],
		["/_emdash", "/_emdash"],
		["/", ""],
		[" / ", ""],
	])("accepts %j as %j", (raw, expected) => {
		expect(normalizeRoutePrefix(raw)).toBe(expected);
	});

	it.each([
		"",
		"//",
		"cms",
		"//cms",
		"/cms//panel",
		"/../cms",
		"/cms/..",
		"/cms?x",
		"/c ms",
		"/über",
	])("rejects %j", (raw) => {
		expect(() => normalizeRoutePrefix(raw)).toThrow(/routePrefix/);
	});

	it.each(["/_astro", "/_image", "/_actions/emdash", "/_server-islands"])(
		"rejects %j, which Astro serves itself",
		(raw) => {
			expect(() => normalizeRoutePrefix(raw)).toThrow(/Astro serves itself/);
		},
	);
});

describe("applyRoutePrefix()", () => {
	it("moves EmDash routes into the configured namespace", () => {
		expect(applyRoutePrefix("/_emdash/admin/[...path]", "/cms")).toBe("/cms/admin/[...path]");
		expect(applyRoutePrefix("/_emdash/api/media/file/[...key]", "/cms/panel")).toBe(
			"/cms/panel/api/media/file/[...key]",
		);
	});

	it("leaves routes outside the namespace alone", () => {
		expect(applyRoutePrefix("/sitemap.xml", "/cms")).toBe("/sitemap.xml");
		expect(applyRoutePrefix("/_emdashx/api", "/cms")).toBe("/_emdashx/api");
	});
});

describe("emdashPath()", () => {
	it("keeps the default namespace at the root", () => {
		expect(emdashPath("/_emdash/admin/login")).toBe("/_emdash/admin/login");
	});

	it("adds Astro's base and the configured prefix", () => {
		vi.stubEnv("BASE_URL", "/blog/");
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "/cms");
		expect(emdashPath("/_emdash/admin/login")).toBe("/blog/cms/admin/login");
		expect(emdashPath("/_emdash")).toBe("/blog/cms");
	});
});

describe("buildRenderMediaUrl() with a route prefix", () => {
	it("serves a stored canonical media URL under the site's base and prefix", () => {
		vi.stubEnv("BASE_URL", "/blog/");
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "/cms");
		expect(buildRenderMediaUrl(undefined, { url: "/_emdash/api/media/file/abc.jpg" })).toBe(
			"/blog/cms/api/media/file/abc.jpg",
		);
		expect(buildRenderMediaUrl(undefined, { storageKey: "abc.jpg" })).toBe(
			"/blog/cms/api/media/file/abc.jpg",
		);
	});

	it("leaves external media URLs alone", () => {
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "/cms");
		expect(buildRenderMediaUrl(undefined, { url: "https://cdn.example.com/a.jpg" })).toBe(
			"https://cdn.example.com/a.jpg",
		);
	});
});

describe("roomIdFromPath() with a route prefix", () => {
	it("finds the room under Astro's base and the configured prefix", () => {
		vi.stubEnv("BASE_URL", "/blog/");
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "/cms");
		expect(roomIdFromPath("/blog/cms/api/content/posts/01ABC/room")).toBe(
			roomIdFromPath("/_emdash/api/content/posts/01ABC/room"),
		);
		expect(roomIdFromPath("/blog/cms/api/content/posts/01ABC/room")).not.toBeNull();
	});

	it("ignores a path that only shares the prefix's leading characters", () => {
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "/cms");
		expect(roomIdFromPath("/cmsx/api/content/posts/01ABC/room")).toBeNull();
	});
});

describe('routePrefix "/" (EmDash at the site root)', () => {
	it("injects EmDash routes at the root", () => {
		expect(applyRoutePrefix("/_emdash/admin/[...path]", "")).toBe("/admin/[...path]");
		expect(applyRoutePrefix("/_emdash/api/manifest", "")).toBe("/api/manifest");
		expect(applyRoutePrefix("/_emdash/.well-known/auth", "")).toBe("/.well-known/auth");
		expect(applyRoutePrefix("/sitemap.xml", "")).toBe("/sitemap.xml");
	});

	it("builds browser paths without a namespace, under Astro's base", () => {
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "");
		expect(emdashPath("/_emdash/admin/login")).toBe("/admin/login");
		expect(emdashPath("/_emdash")).toBe("/");
		vi.stubEnv("BASE_URL", "/blog/");
		expect(emdashPath("/_emdash/api/content/posts")).toBe("/blog/api/content/posts");
	});

	it("maps only EmDash's own top-level paths back to /_emdash", () => {
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "");
		expect(stripBasePath("/admin")).toBe("/_emdash/admin");
		expect(stripBasePath("/admin/content/posts")).toBe("/_emdash/admin/content/posts");
		expect(stripBasePath("/api/content/posts")).toBe("/_emdash/api/content/posts");
		expect(stripBasePath("/oauth/authorize")).toBe("/_emdash/oauth/authorize");
		expect(stripBasePath("/.well-known/auth")).toBe("/_emdash/.well-known/auth");

		for (const page of [
			"/",
			"/about",
			"/administrator",
			"/api-docs",
			"/posts/api",
			"/.well-known/oauth-protected-resource",
			"/.well-known/authx",
			"/sitemap.xml",
		]) {
			expect(stripBasePath(page)).toBe(page);
		}
	});

	it("lists every root path as a page name it would take over", () => {
		expect(routePrefixPageNames("")).toEqual(["admin", "api", "oauth", "visual-editing"]);
		expect(routePrefixPageNames("/cms/panel")).toEqual(["cms/panel"]);
		expect(routePrefixPageNames("/_emdash")).toEqual([]);
	});
});
