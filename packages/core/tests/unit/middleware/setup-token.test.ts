import type { Kysely } from "kysely";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { clearSetupComplete } from "../../../src/api/setup-state.js";
import type { Database } from "../../../src/database/types.js";
import { setupTestDatabase, teardownTestDatabase } from "../../utils/test-db.js";

vi.mock("astro:middleware", () => ({
	defineMiddleware: (handler: unknown) => handler,
}));

type Middleware = (context: unknown, next: () => Promise<Response>) => Promise<Response>;

const TOKEN = "s3tup-token-0123456789-abcdefghijklmnop";
const ORIGIN = "https://site.example.com";

let setupOnRequest: Middleware;
let db: Kysely<Database>;

beforeAll(async () => {
	({ onRequest: setupOnRequest } = (await import("../../../src/astro/middleware/setup.js")) as {
		onRequest: Middleware;
	});
});

beforeEach(async () => {
	clearSetupComplete();
	vi.spyOn(console, "warn").mockImplementation(() => {});
	db = await setupTestDatabase();
});

afterEach(async () => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	await teardownTestDatabase(db);
});

interface CallOptions {
	method?: string;
	headers?: Record<string, string>;
	cookie?: string;
	config?: Record<string, unknown>;
}

async function call(path: string, opts: CallOptions = {}) {
	const url = new URL(path, ORIGIN);
	const setCookies: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
	const next = vi.fn(async () => new Response("ok"));
	const response = await setupOnRequest(
		{
			url,
			request: new Request(url, { method: opts.method ?? "GET", headers: opts.headers }),
			cookies: {
				get: (name: string) =>
					name === "__Host-emdash_setup_token" && opts.cookie !== undefined
						? { value: opts.cookie }
						: undefined,
				set: (name: string, value: string, options: Record<string, unknown>) =>
					setCookies.push({ name, value, options }),
			},
			locals: { emdash: { db, config: opts.config ?? {} } },
			redirect: (location: string, status = 302) =>
				new Response(null, { status, headers: { Location: location } }),
		},
		next,
	);
	return { response, next, setCookies };
}

async function completeSetup() {
	await db.insertInto("options").values({ name: "emdash:setup_complete", value: "true" }).execute();
	await db
		.insertInto("users")
		.values({ id: "u1", email: "a@example.com", name: "A", role: 50, email_verified: 1 })
		.execute();
}

describe("setup token gate", () => {
	it("changes nothing when EMDASH_SETUP_TOKEN is not set", async () => {
		const { next } = await call("/_emdash/api/setup", { method: "POST" });
		expect(next).toHaveBeenCalledOnce();
	});

	describe("with EMDASH_SETUP_TOKEN set and setup not complete", () => {
		beforeEach(() => {
			vi.stubEnv("EMDASH_SETUP_TOKEN", TOKEN);
		});

		it.each([
			["POST", "/_emdash/api/setup"],
			["POST", "/_emdash/api/setup/admin"],
			["POST", "/_emdash/api/setup/admin-verify"],
			["GET", "/_emdash/api/auth/oauth/github"],
			["GET", "/_emdash/api/auth/oauth/github/callback?code=x&state=y"],
			["GET", "/_emdash/api/manifest"],
		])("refuses %s %s without the token", async (method, path) => {
			const { response, next } = await call(path, { method });
			expect(next).not.toHaveBeenCalled();
			expect(response.status).toBe(403);
			expect(await response.json()).toMatchObject({ error: { code: "SETUP_TOKEN_REQUIRED" } });
		});

		it("refuses the setup wizard page without the token", async () => {
			const { response, next } = await call("/_emdash/admin/setup");
			expect(next).not.toHaveBeenCalled();
			expect(response.status).toBe(403);
			expect(response.headers.get("Cache-Control")).toContain("no-store");
		});

		it("refuses a wrong token in the header, the cookie, or the link", async () => {
			const wrong = `${TOKEN}x`;
			expect(
				(
					await call("/_emdash/api/setup", {
						method: "POST",
						headers: { "X-EmDash-Setup-Token": wrong },
					})
				).response.status,
			).toBe(403);
			expect((await call("/_emdash/admin/setup", { cookie: wrong })).response.status).toBe(403);
			const viaLink = await call(`/_emdash/admin/setup?setup_token=${wrong}`);
			expect(viaLink.response.status).toBe(403);
			expect(viaLink.setCookies).toHaveLength(0);
		});

		it("accepts the token in the header or the cookie", async () => {
			const header = await call("/_emdash/api/setup", {
				method: "POST",
				headers: { "X-EmDash-Setup-Token": TOKEN },
			});
			expect(header.next).toHaveBeenCalledOnce();
			const cookie = await call("/_emdash/api/auth/oauth/github/callback?code=x", {
				cookie: TOKEN,
			});
			expect(cookie.next).toHaveBeenCalledOnce();
		});

		it("turns a setup link into a cookie and drops the token from the URL", async () => {
			const { response, next, setCookies } = await call(
				`/_emdash/admin/setup?step=admin&setup_token=${encodeURIComponent(TOKEN)}`,
			);
			expect(next).not.toHaveBeenCalled();
			expect(response.status).toBe(303);
			expect(response.headers.get("Location")).toBe("/_emdash/admin/setup?step=admin");
			expect(setCookies).toEqual([
				{
					name: "__Host-emdash_setup_token",
					value: TOKEN,
					options: expect.objectContaining({
						httpOnly: true,
						secure: true,
						sameSite: "lax",
						path: "/",
					}),
				},
			]);
		});

		it("keeps read-only probes, media and public pages open", async () => {
			for (const path of [
				"/_emdash/api/setup/status",
				"/_emdash/api/health",
				"/_emdash/api/media/file/abc.png",
				"/_emdash/.well-known/auth",
				"/",
				"/posts/hello",
			]) {
				const { next } = await call(path);
				expect(next, path).toHaveBeenCalledOnce();
			}
		});

		describe("after repeated wrong tokens", () => {
			const config = { trustedProxyHeaders: ["x-forwarded-for"] };
			const from = (ip: string, token?: string): CallOptions => ({
				method: "POST",
				config,
				headers: {
					"X-Forwarded-For": ip,
					...(token === undefined ? {} : { "X-EmDash-Setup-Token": token }),
				},
			});

			beforeEach(() => {
				vi.useFakeTimers({ toFake: ["Date"] });
				vi.setSystemTime(new Date("2026-12-10T12:05:00Z"));
			});

			afterEach(() => {
				vi.useRealTimers();
			});

			it("answers 429 even to the right token, and only for that network", async () => {
				for (let i = 0; i < 10; i++) {
					const { response } = await call("/_emdash/api/setup", from("203.0.113.7", "wrong"));
					expect(response.status).toBe(403);
				}
				const limited = await call("/_emdash/api/setup", from("203.0.113.7", TOKEN));
				expect(limited.next).not.toHaveBeenCalled();
				expect(limited.response.status).toBe(429);
				expect(Number(limited.response.headers.get("Retry-After"))).toBe(600);
				expect(limited.response.headers.get("Cache-Control")).toContain("no-store");

				const otherNetwork = await call("/_emdash/api/setup", from("198.51.100.9", TOKEN));
				expect(otherNetwork.next).toHaveBeenCalledOnce();

				vi.setSystemTime(new Date("2026-12-10T12:15:00Z"));
				const nextWindow = await call("/_emdash/api/setup", from("203.0.113.7", TOKEN));
				expect(nextWindow.next).toHaveBeenCalledOnce();
			});

			it("does not count requests that carry the right token or none", async () => {
				for (let i = 0; i < 12; i++) {
					expect((await call("/_emdash/api/setup", from("203.0.113.7"))).response.status).toBe(403);
					const { next } = await call("/_emdash/api/setup", from("203.0.113.7", TOKEN));
					expect(next).toHaveBeenCalledOnce();
				}
			});
		});

		it("stops asking for the token once setup is complete", async () => {
			await completeSetup();
			const { next } = await call("/_emdash/api/manifest");
			expect(next).toHaveBeenCalledOnce();
		});

		it("still asks while setup is flagged complete but no user exists", async () => {
			await db
				.insertInto("options")
				.values({ name: "emdash:setup_complete", value: "true" })
				.execute();
			const { response } = await call("/_emdash/api/setup/admin", { method: "POST" });
			expect(response.status).toBe(403);
		});
	});

	describe("with an EMDASH_SETUP_TOKEN shorter than 32 characters", () => {
		beforeEach(() => {
			vi.stubEnv("EMDASH_SETUP_TOKEN", "short-token");
			vi.spyOn(console, "error").mockImplementation(() => {});
		});

		it("keeps setup closed even for that token, and leaves public pages open", async () => {
			const api = await call("/_emdash/api/setup", {
				method: "POST",
				headers: { "X-EmDash-Setup-Token": "short-token" },
			});
			expect(api.next).not.toHaveBeenCalled();
			expect(api.response.status).toBe(503);
			expect(await api.response.json()).toMatchObject({ error: { code: "SETUP_TOKEN_TOO_SHORT" } });

			const wizard = await call("/_emdash/admin/setup?setup_token=short-token");
			expect(wizard.response.status).toBe(503);
			expect(wizard.setCookies).toHaveLength(0);

			expect((await call("/")).next).toHaveBeenCalledOnce();
			expect((await call("/_emdash/api/setup/status")).next).toHaveBeenCalledOnce();
		});
	});
});
