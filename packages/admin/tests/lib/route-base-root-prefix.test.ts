import { afterEach, describe, expect, it, vi } from "vitest";

let loads = 0;

/** route-base reads the build-time globals once, so each case loads a fresh copy. */
async function loadRouteBase(
	routeBase: string,
	routePrefix: string,
	adminPath = "/admin",
): Promise<typeof import("../../src/lib/route-base.js")> {
	vi.stubGlobal("__EMDASH_ROUTE_BASE__", routeBase);
	vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", routePrefix);
	vi.stubGlobal("__EMDASH_ADMIN_PATH__", adminPath);
	loads += 1;
	return import(/* @vite-ignore */ `../../src/lib/route-base.js?case=${loads}`);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('route base with routePrefix "/"', () => {
	it("serves the admin at /admin and EmDash paths at the root", async () => {
		const routeBase = await loadRouteBase("", "");
		expect(routeBase.ADMIN_BASEPATH).toBe("/admin");
		expect(routeBase.emdashPath("/_emdash/api/content/posts")).toBe("/api/content/posts");
	});

	it("counts only EmDash's root paths as EmDash routes, not site pages", async () => {
		const { isEmDashServedPath } = await loadRouteBase("", "");
		expect(isEmDashServedPath("/api/content/posts")).toBe(true);
		expect(isEmDashServedPath("/oauth/authorize?x=1")).toBe(true);
		expect(isEmDashServedPath("/_emdash/api/settings")).toBe(true);
		expect(isEmDashServedPath("/about")).toBe(false);
		expect(isEmDashServedPath("/api-docs")).toBe(false);
		expect(isEmDashServedPath("/blog/hello")).toBe(false);
	});

	it("applies the same rule under Astro's base", async () => {
		const { ADMIN_BASEPATH, isEmDashServedPath } = await loadRouteBase("/blog", "");
		expect(ADMIN_BASEPATH).toBe("/blog/admin");
		expect(isEmDashServedPath("/blog/api/media/file/a.png")).toBe(true);
		expect(isEmDashServedPath("/blog/posts/hello")).toBe(false);
	});

	it("keeps treating everything under a named prefix as EmDash", async () => {
		const { isEmDashServedPath } = await loadRouteBase("/cms", "/cms");
		expect(isEmDashServedPath("/cms/anything")).toBe(true);
		expect(isEmDashServedPath("/about")).toBe(false);
	});
});

describe("route base with adminPath", () => {
	it("serves the admin at the admin path and leaves other EmDash paths alone", async () => {
		const routeBase = await loadRouteBase("/blog", "", "/panel");
		expect(routeBase.ADMIN_BASEPATH).toBe("/blog/panel");
		expect(routeBase.emdashPath("/_emdash/admin/settings")).toBe("/blog/panel/settings");
		expect(routeBase.emdashPath("/_emdash/api/settings")).toBe("/blog/api/settings");
		expect(routeBase.emdashPath("/_emdash/administrator")).toBe("/blog/administrator");
	});

	it("moves the admin under the default prefix too", async () => {
		const routeBase = await loadRouteBase("/_emdash", "/_emdash", "/panel");
		expect(routeBase.ADMIN_BASEPATH).toBe("/_emdash/panel");
		expect(routeBase.emdashPath("/_emdash/admin")).toBe("/_emdash/panel");
	});
});
