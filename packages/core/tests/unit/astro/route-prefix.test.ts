import { afterEach, describe, expect, it, vi } from "vitest";

import { emdashPath } from "../../../src/api/public-url.js";
import {
	applyRoutePrefix,
	normalizeRoutePrefix,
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
	])("accepts %j as %j", (raw, expected) => {
		expect(normalizeRoutePrefix(raw)).toBe(expected);
	});

	it.each([
		"",
		"/",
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
