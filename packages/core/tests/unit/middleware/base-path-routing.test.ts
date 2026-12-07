import { Role } from "@emdash-cms/auth";
import { createKyselyAdapter } from "@emdash-cms/auth/adapters/kysely";
import type { Kysely } from "kysely";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { stripBasePath } from "../../../src/api/public-url.js";
import type { Database } from "../../../src/database/types.js";
import { setupTestDatabase, teardownTestDatabase } from "../../utils/test-db.js";

const { authenticate, resolveApiToken } = vi.hoisted(() => ({
	authenticate: vi.fn(),
	resolveApiToken: vi.fn<() => Promise<{ userId: string; scopes: string[] } | null>>(),
}));

vi.mock("virtual:emdash/auth", () => ({ authenticate }));
vi.mock("virtual:emdash/config", () => ({ default: {} }));
vi.mock("astro:middleware", () => ({
	defineMiddleware: (handler: unknown) => handler,
}));
vi.mock("../../../src/api/handlers/api-tokens.js", () => ({
	resolveApiToken,
	resolveOAuthToken: vi.fn(async () => null),
}));

type Middleware = (
	context: Parameters<typeof import("../../../src/astro/middleware/auth.js").onRequest>[0],
	next: () => Promise<Response>,
) => Promise<Response>;

let authOnRequest: Middleware;
let setupOnRequest: Middleware;
let db: Kysely<Database>;
let userId: string;

const ORIGIN = "https://site.example.com";
const EXTERNAL_AUTH = { type: "test-external", entrypoint: "test-auth", config: {} };

beforeAll(async () => {
	({ onRequest: authOnRequest } = (await import("../../../src/astro/middleware/auth.js")) as {
		onRequest: Middleware;
	});
	({ onRequest: setupOnRequest } = (await import("../../../src/astro/middleware/setup.js")) as {
		onRequest: Middleware;
	});
});

beforeEach(async () => {
	vi.stubEnv("DEV", false);
	authenticate.mockReset();
	resolveApiToken.mockReset();
	authenticate.mockRejectedValue(new Error("no identity"));
	vi.spyOn(console, "error").mockImplementation(() => {});
	db = await setupTestDatabase();
	const user = await createKyselyAdapter(db).createUser({
		email: "admin@example.com",
		name: "Admin",
		role: Role.ADMIN,
		emailVerified: true,
	});
	userId = user.id;
});

afterEach(async () => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	await teardownTestDatabase(db);
});

interface RequestOptions {
	method?: string;
	headers?: Record<string, string>;
	withSession?: boolean;
	auth?: typeof EXTERNAL_AUTH;
}

function buildContext(pathname: string, opts: RequestOptions = {}) {
	const url = new URL(pathname, ORIGIN);
	const method = opts.method ?? "GET";
	const withSession = opts.withSession ?? true;
	return {
		url,
		isPrerendered: false,
		request: new Request(url, {
			method,
			headers: opts.headers,
			body: method === "GET" || method === "HEAD" ? undefined : '{"title":"x"}',
		}),
		cookies: {
			get: (name: string) => (withSession && name === "astro-session" ? { value: "s" } : undefined),
		},
		session: {
			get: vi.fn(async () => (withSession ? { id: userId } : undefined)),
			set: vi.fn(),
			destroy: vi.fn(),
		},
		locals: {
			emdash: { db, config: opts.auth ? { auth: opts.auth } : {} },
		},
		redirect: (location: string) =>
			new Response(null, { status: 302, headers: { Location: location } }),
	} as unknown as Parameters<Middleware>[0];
}

async function runAuth(pathname: string, opts?: RequestOptions) {
	const next = vi.fn(async () => new Response("ok"));
	const response = await authOnRequest(buildContext(pathname, opts), next);
	return { response, next };
}

const SITES = [
	{ name: "root site", base: "/", prefix: "", ns: "/_emdash" },
	{ name: "site with base /cms", base: "/cms/", prefix: "/cms", ns: "/_emdash" },
	{ name: "site with base /cms, unprefixed path", base: "/cms/", prefix: "", ns: "/_emdash" },
	{ name: "site with base /über", base: "/über/", prefix: "/über", ns: "/_emdash" },
	{
		name: "site with base /über, lowercase escapes",
		base: "/über/",
		prefix: "/%c3%bcber",
		ns: "/_emdash",
	},
	{ name: "site with base /my blog", base: "/my blog/", prefix: "/my blog", ns: "/_emdash" },
	{
		name: "root site with routePrefix /cms",
		base: "/",
		prefix: "",
		ns: "/cms",
		routePrefix: "/cms",
	},
	{
		name: "root site with routePrefix /",
		base: "/",
		prefix: "",
		ns: "",
		routePrefix: "",
	},
	{
		name: "site with base /blog and routePrefix /",
		base: "/blog/",
		prefix: "/blog",
		ns: "",
		routePrefix: "",
	},
	{
		name: "site with base /blog and routePrefix /cms/panel",
		base: "/blog/",
		prefix: "/blog",
		ns: "/cms/panel",
		routePrefix: "/cms/panel",
	},
];

describe.each(SITES)("$name", ({ base, prefix, ns, routePrefix }) => {
	beforeEach(() => {
		vi.stubEnv("BASE_URL", base);
		if (routePrefix !== undefined) vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", routePrefix);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("rejects a signed-in API write without the request header", async () => {
		const { response, next } = await runAuth(`${prefix}${ns}/api/settings`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
		});

		expect(next).not.toHaveBeenCalled();
		expect(response.status).toBe(403);
	});

	it("rejects a signed-in cross-origin text/plain write", async () => {
		const { response, next } = await runAuth(`${prefix}${ns}/api/settings`, {
			method: "POST",
			headers: { "Content-Type": "text/plain", Origin: "https://other.example.com" },
		});

		expect(next).not.toHaveBeenCalled();
		expect(response.status).toBe(403);
	});

	it("accepts a signed-in API write with the request header", async () => {
		const { response, next } = await runAuth(`${prefix}${ns}/api/settings`, {
			method: "POST",
			headers: { "Content-Type": "application/json", "X-EmDash-Request": "1" },
		});

		expect(next).toHaveBeenCalledOnce();
		expect(response.status).toBe(200);
	});

	it("asks the external provider even when a session exists", async () => {
		const { response, next } = await runAuth(`${prefix}${ns}/api/settings`, {
			auth: EXTERNAL_AUTH,
		});

		expect(authenticate).toHaveBeenCalledOnce();
		expect(next).not.toHaveBeenCalled();
		expect(response.status).toBe(401);
	});

	it("sends the admin Content-Security-Policy on admin pages", async () => {
		const { response } = await runAuth(`${prefix}${ns}/admin`);

		expect(response.status).toBe(200);
		expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
	});

	it("redirects an anonymous admin page to login", async () => {
		const { response } = await runAuth(`${prefix}${ns}/admin`, { withSession: false });

		expect(response.status).toBe(302);
		expect(response.headers.get("Location")).toContain(`${ns}/admin/login`);
	});

	it("applies the Origin check to plugin route writes", async () => {
		const { response, next } = await runAuth(`${prefix}${ns}/api/plugins/example/action`, {
			method: "POST",
			headers: { "Content-Type": "text/plain", Origin: "https://other.example.com" },
		});

		expect(next).not.toHaveBeenCalled();
		expect(response.status).toBe(403);
	});

	it("still applies the Origin check to public API writes", async () => {
		const { response, next } = await runAuth(`${prefix}${ns}/api/auth/passkey/options`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Origin: "https://other.example.com" },
			withSession: false,
		});

		expect(next).not.toHaveBeenCalled();
		expect(response.status).toBe(403);
	});

	it("checks API token scopes", async () => {
		const headers = { "Content-Type": "application/json", Authorization: "Bearer ec_pat_example" };

		resolveApiToken.mockResolvedValue({ userId, scopes: ["content:read"] });
		const denied = await runAuth(`${prefix}${ns}/api/settings`, {
			method: "POST",
			headers,
			withSession: false,
		});
		resolveApiToken.mockResolvedValue({ userId, scopes: ["admin"] });
		const allowed = await runAuth(`${prefix}${ns}/api/settings`, {
			method: "POST",
			headers,
			withSession: false,
		});

		expect(denied.next).not.toHaveBeenCalled();
		expect(denied.response.status).toBe(403);
		expect(allowed.next).toHaveBeenCalledOnce();
		expect(allowed.response.status).toBe(200);
	});

	it("redirects admin pages to setup until setup is complete", async () => {
		const next = vi.fn(async () => new Response("ok"));
		const response = await setupOnRequest(buildContext(`${prefix}${ns}/admin`), next);

		expect(next).not.toHaveBeenCalled();
		expect(response.status).toBe(302);
		expect(response.headers.get("Location")).toBe(`${base.slice(0, -1)}${ns}/admin/setup`);
	});

	it("leaves public pages to the site", async () => {
		const { response, next } = await runAuth(`${prefix}/posts/hello`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
		});

		expect(next).toHaveBeenCalledOnce();
		expect(response.status).toBe(200);
	});
});

describe("a path that only starts with the base characters", () => {
	it("is not treated as an EmDash route", async () => {
		vi.stubEnv("BASE_URL", "/cms/");

		expect(stripBasePath("/cms__emdash/api/settings")).toBe("/cms__emdash/api/settings");
		const { response, next } = await runAuth("/cms__emdash/api/settings", { withSession: false });
		expect(next).toHaveBeenCalledOnce();
		expect(response.status).toBe(200);
		expect(response.headers.get("Content-Security-Policy")).toBeNull();
	});

	it("is not matched through a malformed escape", async () => {
		vi.stubEnv("BASE_URL", "/über/");

		const { response, next } = await runAuth("/%C3%BC%ZZber/_emdash/api/settings", {
			withSession: false,
		});
		expect(next).toHaveBeenCalledOnce();
		expect(response.status).toBe(200);
	});
});

describe("a configured routePrefix", () => {
	beforeEach(() => {
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "/cms");
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("does not claim a page that only starts with the prefix characters", async () => {
		expect(stripBasePath("/cmsx/api/settings")).toBe("/cmsx/api/settings");
		const { response, next } = await runAuth("/cmsx/api/settings", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
		});
		expect(next).toHaveBeenCalledOnce();
		expect(response.status).toBe(200);
	});
});

describe('routePrefix "/"', () => {
	beforeEach(() => {
		vi.stubGlobal("__EMDASH_ROUTE_PREFIX__", "");
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it.each(["/api-docs/settings", "/administrator", "/posts/api/x"])(
		"leaves the site page %s to the site",
		async (pathname) => {
			const { response, next } = await runAuth(pathname, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				withSession: false,
			});
			expect(next).toHaveBeenCalledOnce();
			expect(response.status).toBe(200);
		},
	);
});
