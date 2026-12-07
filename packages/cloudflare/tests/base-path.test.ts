import { afterEach, describe, expect, it, vi } from "vitest";

import { stripBasePath } from "../src/base-path.js";
import { isBlockedInPreview } from "../src/db/do-preview-routes.js";

describe("stripBasePath", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it.each([
		["/", "/_emdash/api/settings", "/_emdash/api/settings"],
		["/cms/", "/cms/_emdash/api/settings", "/_emdash/api/settings"],
		["/cms/", "/cms__emdash/api/settings", "/cms__emdash/api/settings"],
		["/über/", "/%C3%BCber/_emdash/api/settings", "/_emdash/api/settings"],
		["/über/", "/%c3%bcber/_emdash/api/settings", "/_emdash/api/settings"],
		["/über/", "/%C3%BCber/_emdash/api/content/a%2Fb", "/_emdash/api/content/a%2Fb"],
		["/über/", "/%C3%BCber%2F_emdash/api/settings", "/%C3%BCber%2F_emdash/api/settings"],
		["/über/", "/%C3%BC%ZZber/_emdash/api/settings", "/%C3%BC%ZZber/_emdash/api/settings"],
		["/my blog/", "/my%20blog/_emdash/admin", "/_emdash/admin"],
		["/sites/über/", "/sites/%C3%BCber/_emdash/admin", "/_emdash/admin"],
	])("with base %s maps %s to %s", (base, pathname, expected) => {
		vi.stubEnv("BASE_URL", base);
		expect(stripBasePath(pathname)).toBe(expected);
	});

	it("blocks the admin in preview mode under a non-ASCII base", () => {
		vi.stubEnv("BASE_URL", "/über/");
		expect(isBlockedInPreview(new URL("https://example.com/über/_emdash/admin").pathname)).toBe(
			true,
		);
	});
});

describe("stripBasePath with adminPath", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it("maps the admin path back to /_emdash/admin and leaves /admin to the site", () => {
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "");
		vi.stubGlobal("__EMDASH_ADMIN_PATH__", "/panel");
		expect(stripBasePath("/panel/settings")).toBe("/_emdash/admin/settings");
		expect(stripBasePath("/api/settings")).toBe("/_emdash/api/settings");
		expect(stripBasePath("/admin")).toBe("/admin");
		expect(isBlockedInPreview("/panel")).toBe(true);
		expect(isBlockedInPreview("/admin")).toBe(false);
	});

	it("works under a named prefix", () => {
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "/cms");
		vi.stubGlobal("__EMDASH_ADMIN_PATH__", "/panel");
		expect(stripBasePath("/cms/panel")).toBe("/_emdash/admin");
		expect(stripBasePath("/cms/admin")).toBe("/cms/admin");
	});
});
