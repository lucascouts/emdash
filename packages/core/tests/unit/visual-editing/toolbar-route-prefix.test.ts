import { runInNewContext } from "node:vm";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
	renderToolbarBootstrap,
	TOOLBAR_BOOTSTRAP_SCRIPT,
} from "../../../src/visual-editing/toolbar-bootstrap.js";

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("toolbar bootstrap under a route prefix", () => {
	it("fetches the served API path while its script stays the hashed one", () => {
		vi.stubEnv("BASE_URL", "/blog/");
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "/cms");
		const html = renderToolbarBootstrap();
		expect(html).toContain(
			`<script data-route-base="/blog/cms" data-admin-base="/blog/cms/admin">${TOOLBAR_BOOTSTRAP_SCRIPT}</script>`,
		);

		const attributes: Record<string, string> = {
			"data-route-base": "/blog/cms",
			"data-admin-base": "/blog/cms/admin",
		};
		const fetched: string[] = [];
		runInNewContext(TOOLBAR_BOOTSTRAP_SCRIPT, {
			document: {
				currentScript: { getAttribute: (name: string) => attributes[name] ?? null },
				getElementById: () => null,
			},
			localStorage: {
				getItem: (key: string) => (key === "emdash-editor" ? "1" : null),
				setItem: () => {},
				removeItem: () => {},
			},
			fetch: (url: string) => {
				fetched.push(url);
				return new Promise(() => {});
			},
		});
		expect(fetched).toEqual(["/blog/cms/api/visual-editing/toolbar-labels"]);
	});

	it("adds no attributes at the default /_emdash", () => {
		expect(renderToolbarBootstrap()).toContain(`<script>${TOOLBAR_BOOTSTRAP_SCRIPT}</script>`);
	});
});
