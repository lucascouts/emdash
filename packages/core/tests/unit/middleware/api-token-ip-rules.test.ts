import type { Kysely } from "kysely";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { handleApiTokenCreate } from "../../../src/api/handlers/api-tokens.js";
import type { Database } from "../../../src/database/types.js";
import { setupTestDatabase } from "../../utils/test-db.js";

vi.mock("virtual:emdash/auth", () => ({ authenticate: vi.fn() }));
vi.mock("virtual:emdash/config", () => ({ default: {} }));
vi.mock("astro:middleware", () => ({
	defineMiddleware: (handler: unknown) => handler,
}));
vi.mock("@emdash-cms/auth/adapters/kysely", () => ({
	createKyselyAdapter: vi.fn(() => ({
		getUserById: vi.fn(async (id: string) => ({ id, role: 50, disabled: false })),
		getUserByEmail: vi.fn(),
	})),
}));

type AuthMiddlewareModule = typeof import("../../../src/astro/middleware/auth.js");

let onRequest: AuthMiddlewareModule["onRequest"];
let db: Kysely<Database>;

beforeAll(async () => {
	({ onRequest } = await import("../../../src/astro/middleware/auth.js"));
});

beforeEach(async () => {
	db = await setupTestDatabase();
	await db
		.insertInto("users")
		.values({ id: "user_1", email: "admin@test.com", name: "Admin", role: 50, email_verified: 1 })
		.execute();
});

afterEach(async () => {
	await db.destroy();
});

async function callWithToken(token: string, headers: Record<string, string>, trusted: string[]) {
	const url = new URL("/_emdash/api/content/posts", "https://site.example.com");
	const next = vi.fn(async () => new Response("ok"));
	const response = await onRequest(
		{
			url,
			request: new Request(url, { headers: { Authorization: `Bearer ${token}`, ...headers } }),
			locals: { emdash: { db, config: { trustedProxyHeaders: trusted } } },
			session: { get: vi.fn(), set: vi.fn(), destroy: vi.fn() },
			redirect: (location: string) =>
				new Response(null, { status: 302, headers: { Location: location } }),
		} as unknown as Parameters<AuthMiddlewareModule["onRequest"]>[0],
		next,
	);
	return { response, next };
}

describe("API token IP rules in the auth middleware", () => {
	it("uses the trusted proxy header to allow or refuse the client", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Office",
			scopes: ["content:read"],
			allowedIps: ["203.0.113.0/24"],
		});
		const token = created.data!.token;

		const allowed = await callWithToken(token, { "X-Real-IP": "203.0.113.9" }, ["x-real-ip"]);
		expect(allowed.next).toHaveBeenCalledOnce();

		const refused = await callWithToken(token, { "X-Real-IP": "198.51.100.9" }, ["x-real-ip"]);
		expect(refused.next).not.toHaveBeenCalled();
		expect(refused.response.status).toBe(401);
	});

	it("ignores an untrusted header and refuses when the client IP is unknown", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Office",
			scopes: ["content:read"],
			allowedIps: ["203.0.113.0/24"],
		});

		const { response, next } = await callWithToken(
			created.data!.token,
			{ "X-Real-IP": "203.0.113.9" },
			[],
		);
		expect(next).not.toHaveBeenCalled();
		expect(response.status).toBe(401);
	});

	it("keeps tokens without IP rules working when the client IP is unknown", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Anywhere",
			scopes: ["content:read"],
		});

		const { next } = await callWithToken(created.data!.token, {}, []);
		expect(next).toHaveBeenCalledOnce();
	});
});
