/**
 * Integration tests for API token handlers.
 *
 * Tests token CRUD and resolution against a real in-memory SQLite database.
 */

import type { Kysely } from "kysely";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

import {
	handleApiTokenCreate,
	handleApiTokenList,
	handleApiTokenRevoke,
	handleApiTokenRoll,
	handleApiTokenUpdate,
	resolveApiToken,
	resolveOAuthToken,
} from "../../../src/api/handlers/api-tokens.js";
import { handleTokenRefresh } from "../../../src/api/handlers/device-flow.js";
import { generatePrefixedToken, TOKEN_PREFIXES } from "../../../src/auth/api-tokens.js";
import type { Database } from "../../../src/database/types.js";
import { setupTestDatabase } from "../../utils/test-db.js";

// Regex patterns for token validation
const PAT_PREFIX_REGEX = /^ec_pat_/;

let db: Kysely<Database>;

beforeEach(async () => {
	db = await setupTestDatabase();

	// Create a test user
	await db
		.insertInto("users")
		.values({
			id: "user_1",
			email: "admin@test.com",
			name: "Admin",
			role: 50, // ADMIN
			email_verified: 1,
		})
		.execute();
});

afterEach(async () => {
	await db.destroy();
});

describe("handleApiTokenCreate", () => {
	it("creates a token and returns the raw value", async () => {
		const result = await handleApiTokenCreate(db, "user_1", {
			name: "Test Token",
			scopes: ["content:read", "content:write"],
		});

		expect(result.success).toBe(true);
		expect(result.data).toBeDefined();
		expect(result.data!.token).toMatch(PAT_PREFIX_REGEX);
		expect(result.data!.info.name).toBe("Test Token");
		expect(result.data!.info.scopes).toEqual(["content:read", "content:write"]);
		expect(result.data!.info.userId).toBe("user_1");
		expect(result.data!.info.prefix).toMatch(PAT_PREFIX_REGEX);
	});

	it("creates tokens with different hashes", async () => {
		const result1 = await handleApiTokenCreate(db, "user_1", {
			name: "Token 1",
			scopes: ["content:read"],
		});
		const result2 = await handleApiTokenCreate(db, "user_1", {
			name: "Token 2",
			scopes: ["content:read"],
		});

		expect(result1.data!.token).not.toBe(result2.data!.token);
	});

	it("stores expiry date when provided", async () => {
		const expiresAt = new Date(Date.now() + 86400000).toISOString();
		const result = await handleApiTokenCreate(db, "user_1", {
			name: "Expiring Token",
			scopes: ["content:read"],
			expiresAt,
		});

		expect(result.data!.info.expiresAt).toBe(expiresAt);
	});
});

describe("handleApiTokenList", () => {
	it("lists tokens for a user", async () => {
		await handleApiTokenCreate(db, "user_1", {
			name: "Token A",
			scopes: ["content:read"],
		});
		await handleApiTokenCreate(db, "user_1", {
			name: "Token B",
			scopes: ["admin"],
		});

		const result = await handleApiTokenList(db, "user_1");

		expect(result.success).toBe(true);
		expect(result.data!.items).toHaveLength(2);
		const names = result.data!.items.map((t) => t.name).toSorted();
		expect(names).toEqual(["Token A", "Token B"]);
	});

	it("does not return tokens for other users", async () => {
		await db
			.insertInto("users")
			.values({
				id: "user_2",
				email: "other@test.com",
				name: "Other",
				role: 50,
				email_verified: 1,
			})
			.execute();

		await handleApiTokenCreate(db, "user_1", {
			name: "User 1 Token",
			scopes: ["content:read"],
		});
		await handleApiTokenCreate(db, "user_2", {
			name: "User 2 Token",
			scopes: ["content:read"],
		});

		const result = await handleApiTokenList(db, "user_1");
		expect(result.data!.items).toHaveLength(1);
		expect(result.data!.items[0].name).toBe("User 1 Token");
	});

	it("never returns the token hash", async () => {
		await handleApiTokenCreate(db, "user_1", {
			name: "Test",
			scopes: ["content:read"],
		});

		const result = await handleApiTokenList(db, "user_1");
		const item = result.data!.items[0];

		// Ensure no hash or raw token is exposed
		expect(item).not.toHaveProperty("token_hash");
		expect(item).not.toHaveProperty("tokenHash");
		expect(item).not.toHaveProperty("token");
	});
});

describe("handleApiTokenRevoke", () => {
	it("revokes a token", async () => {
		const createResult = await handleApiTokenCreate(db, "user_1", {
			name: "To Revoke",
			scopes: ["content:read"],
		});
		const tokenId = createResult.data!.info.id;

		const result = await handleApiTokenRevoke(db, tokenId, "user_1");
		expect(result.success).toBe(true);

		// Should be gone from the list
		const list = await handleApiTokenList(db, "user_1");
		expect(list.data!.items).toHaveLength(0);
	});

	it("returns error for non-existent token", async () => {
		const result = await handleApiTokenRevoke(db, "nonexistent", "user_1");
		expect(result.success).toBe(false);
		expect(result.error!.code).toBe("NOT_FOUND");
	});

	it("cannot revoke another user's token", async () => {
		await db
			.insertInto("users")
			.values({
				id: "user_2",
				email: "other@test.com",
				name: "Other",
				role: 50,
				email_verified: 1,
			})
			.execute();

		const createResult = await handleApiTokenCreate(db, "user_1", {
			name: "User 1 Token",
			scopes: ["content:read"],
		});
		const tokenId = createResult.data!.info.id;

		// User 2 tries to revoke user 1's token
		const result = await handleApiTokenRevoke(db, tokenId, "user_2");
		expect(result.success).toBe(false);
		expect(result.error!.code).toBe("NOT_FOUND");

		// Token should still exist
		const list = await handleApiTokenList(db, "user_1");
		expect(list.data!.items).toHaveLength(1);
	});
});

describe("resolveApiToken", () => {
	it("resolves a valid token to user and scopes", async () => {
		const createResult = await handleApiTokenCreate(db, "user_1", {
			name: "Test",
			scopes: ["content:read", "media:write"],
		});
		const rawToken = createResult.data!.token;

		const resolved = await resolveApiToken(db, rawToken);
		expect(resolved).not.toBeNull();
		expect(resolved!.userId).toBe("user_1");
		expect(resolved!.scopes).toEqual(["content:read", "media:write"]);
		expect(resolved!.tokenId).toBe(createResult.data!.info.id);
	});

	it("returns null for invalid token", async () => {
		const resolved = await resolveApiToken(db, "ec_pat_invalidtoken123");
		expect(resolved).toBeNull();
	});

	it("returns null for expired token", async () => {
		const pastDate = new Date(Date.now() - 86400000).toISOString(); // Yesterday
		const createResult = await handleApiTokenCreate(db, "user_1", {
			name: "Expired",
			scopes: ["content:read"],
			expiresAt: pastDate,
		});
		const rawToken = createResult.data!.token;

		const resolved = await resolveApiToken(db, rawToken);
		expect(resolved).toBeNull();
	});

	it("resolves non-expired token", async () => {
		const futureDate = new Date(Date.now() + 86400000).toISOString(); // Tomorrow
		const createResult = await handleApiTokenCreate(db, "user_1", {
			name: "Future",
			scopes: ["admin"],
			expiresAt: futureDate,
		});
		const rawToken = createResult.data!.token;

		const resolved = await resolveApiToken(db, rawToken);
		expect(resolved).not.toBeNull();
		expect(resolved!.scopes).toEqual(["admin"]);
	});
});

describe("API token IP rules", () => {
	it("stores normalized IP lists and returns them in the token info", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Office",
			scopes: ["content:read"],
			allowedIps: [" 203.0.113.0/24 ", "203.0.113.0/24", "2001:db8::/32"],
			deniedIps: [],
		});

		expect(created.data!.info.allowedIps).toEqual(["203.0.113.0/24", "2001:db8::/32"]);
		expect(created.data!.info.deniedIps).toEqual([]);

		const list = await handleApiTokenList(db, "user_1");
		expect(list.data!.items[0]!.allowedIps).toEqual(["203.0.113.0/24", "2001:db8::/32"]);
	});

	it("refuses a client outside the allow list or inside the deny list", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Office",
			scopes: ["content:read"],
			allowedIps: ["203.0.113.0/24"],
			deniedIps: ["203.0.113.66"],
		});
		const raw = created.data!.token;

		expect(await resolveApiToken(db, raw, { clientIp: "203.0.113.10" })).not.toBeNull();
		expect(await resolveApiToken(db, raw, { clientIp: "198.51.100.1" })).toBeNull();
		expect(await resolveApiToken(db, raw, { clientIp: "203.0.113.66" })).toBeNull();
	});

	it("refuses a token with IP rules when the client IP is unknown", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Office",
			scopes: ["content:read"],
			deniedIps: ["10.0.0.0/8"],
		});

		expect(await resolveApiToken(db, created.data!.token)).toBeNull();
		expect(await resolveApiToken(db, created.data!.token, { clientIp: null })).toBeNull();
	});
});

describe("handleApiTokenUpdate", () => {
	it("changes name, expiry, and IP rules, and leaves omitted fields alone", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "CI",
			scopes: ["content:read"],
			expiresAt: new Date(Date.now() + 86400000).toISOString(),
			allowedIps: ["203.0.113.0/24"],
		});
		const id = created.data!.info.id;

		const renamed = await handleApiTokenUpdate(db, id, "user_1", { name: "CI runner" });
		expect(renamed.data!.name).toBe("CI runner");
		expect(renamed.data!.expiresAt).toBe(created.data!.info.expiresAt);
		expect(renamed.data!.allowedIps).toEqual(["203.0.113.0/24"]);

		const cleared = await handleApiTokenUpdate(db, id, "user_1", {
			expiresAt: null,
			allowedIps: [],
			deniedIps: ["198.51.100.0/24"],
		});
		expect(cleared.data!.expiresAt).toBeNull();
		expect(cleared.data!.allowedIps).toEqual([]);
		expect(cleared.data!.deniedIps).toEqual(["198.51.100.0/24"]);

		const raw = created.data!.token;
		expect(await resolveApiToken(db, raw, { clientIp: "192.0.2.1" })).not.toBeNull();
		expect(await resolveApiToken(db, raw, { clientIp: "198.51.100.7" })).toBeNull();
	});

	it("changes scopes, and the token then resolves with the new scopes", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "CI",
			scopes: ["content:read"],
		});

		const updated = await handleApiTokenUpdate(db, created.data!.info.id, "user_1", {
			scopes: ["content:read", "media:write", "content:read"],
		});
		expect(updated.data!.scopes).toEqual(["content:read", "media:write"]);

		const resolved = await resolveApiToken(db, created.data!.token);
		expect(resolved!.scopes).toEqual(["content:read", "media:write"]);
	});

	it("cannot update another user's token", async () => {
		await db
			.insertInto("users")
			.values({ id: "user_2", email: "other@test.com", name: "Other", role: 50, email_verified: 1 })
			.execute();
		const created = await handleApiTokenCreate(db, "user_2", {
			name: "Theirs",
			scopes: ["content:read"],
		});

		const result = await handleApiTokenUpdate(db, created.data!.info.id, "user_1", {
			name: "Mine now",
		});
		expect(result.success).toBe(false);
		expect(result.error?.code).toBe("NOT_FOUND");

		const theirs = await handleApiTokenList(db, "user_2");
		expect(theirs.data!.items[0]!.name).toBe("Theirs");
	});
});

describe("handleApiTokenRoll", () => {
	it("issues a new secret for the same token and keeps its settings", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Deploy",
			scopes: ["content:read", "media:write"],
			allowedIps: ["203.0.113.0/24"],
		});
		const id = created.data!.info.id;

		const rolled = await handleApiTokenRoll(db, id, "user_1", { gracePeriodSeconds: 0 });
		expect(rolled.success).toBe(true);
		expect(rolled.data!.token).not.toBe(created.data!.token);
		expect(rolled.data!.info.id).toBe(id);
		expect(rolled.data!.info.scopes).toEqual(["content:read", "media:write"]);
		expect(rolled.data!.info.allowedIps).toEqual(["203.0.113.0/24"]);
		expect(rolled.data!.info.previousTokenExpiresAt).toBeNull();

		const clientIp = "203.0.113.5";
		expect(await resolveApiToken(db, created.data!.token, { clientIp })).toBeNull();
		const resolved = await resolveApiToken(db, rolled.data!.token, { clientIp });
		expect(resolved?.tokenId).toBe(id);
	});

	it("keeps the old secret working until the grace period ends", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Deploy",
			scopes: ["content:read"],
		});
		const id = created.data!.info.id;

		const rolled = await handleApiTokenRoll(db, id, "user_1", { gracePeriodSeconds: 3600 });
		expect(rolled.data!.info.previousTokenExpiresAt).not.toBeNull();

		const old = await resolveApiToken(db, created.data!.token);
		expect(old?.tokenId).toBe(id);
		expect(await resolveApiToken(db, rolled.data!.token)).not.toBeNull();

		await db
			.updateTable("_emdash_api_tokens")
			.set({ previous_token_expires_at: new Date(Date.now() - 1000).toISOString() })
			.where("id", "=", id)
			.execute();

		expect(await resolveApiToken(db, created.data!.token)).toBeNull();
		expect(await resolveApiToken(db, rolled.data!.token)).not.toBeNull();
		const list = await handleApiTokenList(db, "user_1");
		expect(list.data!.items[0]!.previousTokenExpiresAt).toBeNull();
	});

	it("applies IP rules and expiry to a secret in its grace period", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Deploy",
			scopes: ["content:read"],
			allowedIps: ["203.0.113.0/24"],
		});
		await handleApiTokenRoll(db, created.data!.info.id, "user_1", { gracePeriodSeconds: 3600 });

		expect(await resolveApiToken(db, created.data!.token, { clientIp: "198.51.100.1" })).toBeNull();
	});

	it("ends an earlier grace period when the token is rolled again", async () => {
		const created = await handleApiTokenCreate(db, "user_1", {
			name: "Deploy",
			scopes: ["content:read"],
		});
		const id = created.data!.info.id;

		const first = await handleApiTokenRoll(db, id, "user_1", { gracePeriodSeconds: 3600 });
		const second = await handleApiTokenRoll(db, id, "user_1", { gracePeriodSeconds: 3600 });

		expect(await resolveApiToken(db, created.data!.token)).toBeNull();
		expect(await resolveApiToken(db, first.data!.token)).not.toBeNull();
		expect(await resolveApiToken(db, second.data!.token)).not.toBeNull();
	});

	it("cannot roll another user's token", async () => {
		await db
			.insertInto("users")
			.values({ id: "user_2", email: "other@test.com", name: "Other", role: 50, email_verified: 1 })
			.execute();
		const created = await handleApiTokenCreate(db, "user_2", {
			name: "Theirs",
			scopes: ["content:read"],
		});

		const result = await handleApiTokenRoll(db, created.data!.info.id, "user_1", {
			gracePeriodSeconds: 0,
		});
		expect(result.error?.code).toBe("NOT_FOUND");
		expect(await resolveApiToken(db, created.data!.token)).not.toBeNull();
	});
});

describe("resolveOAuthToken", () => {
	it("resolves a valid OAuth access token", async () => {
		// Insert directly since we don't have a Device Flow handler yet
		const { raw, hash } = generatePrefixedToken(TOKEN_PREFIXES.OAUTH_ACCESS);
		const futureDate = new Date(Date.now() + 3600000).toISOString();

		await db
			.insertInto("_emdash_oauth_tokens")
			.values({
				token_hash: hash,
				token_type: "access",
				user_id: "user_1",
				scopes: JSON.stringify(["content:read"]),
				client_type: "cli",
				expires_at: futureDate,
			})
			.execute();

		const resolved = await resolveOAuthToken(db, raw);
		expect(resolved).not.toBeNull();
		expect(resolved!.userId).toBe("user_1");
		expect(resolved!.scopes).toEqual(["content:read"]);
	});

	it("returns null for expired OAuth token", async () => {
		const { raw, hash } = generatePrefixedToken(TOKEN_PREFIXES.OAUTH_ACCESS);
		const pastDate = new Date(Date.now() - 3600000).toISOString();

		await db
			.insertInto("_emdash_oauth_tokens")
			.values({
				token_hash: hash,
				token_type: "access",
				user_id: "user_1",
				scopes: JSON.stringify(["content:read"]),
				client_type: "cli",
				expires_at: pastDate,
			})
			.execute();

		const resolved = await resolveOAuthToken(db, raw);
		expect(resolved).toBeNull();
	});

	it("identifies the grant by an id that survives refresh and is not a token hash", async () => {
		const expires = new Date(Date.now() + 3600000).toISOString();
		async function grant(): Promise<{ access: string; refresh: string; hashes: string[] }> {
			const refresh = generatePrefixedToken(TOKEN_PREFIXES.OAUTH_REFRESH);
			const access = generatePrefixedToken(TOKEN_PREFIXES.OAUTH_ACCESS);
			await db
				.insertInto("_emdash_oauth_tokens")
				.values([
					{
						token_hash: refresh.hash,
						token_type: "refresh",
						user_id: "user_1",
						scopes: JSON.stringify(["content:read"]),
						client_type: "mcp",
						expires_at: expires,
					},
					{
						token_hash: access.hash,
						token_type: "access",
						user_id: "user_1",
						scopes: JSON.stringify(["content:read"]),
						client_type: "mcp",
						expires_at: expires,
						refresh_token_hash: refresh.hash,
					},
				])
				.execute();
			return { access: access.raw, refresh: refresh.raw, hashes: [refresh.hash, access.hash] };
		}

		const first = await grant();
		const before = await resolveOAuthToken(db, first.access);
		const refreshed = await handleTokenRefresh(db, {
			refresh_token: first.refresh,
			grant_type: "refresh_token",
		});
		expect(refreshed.success).toBe(true);
		const after = await resolveOAuthToken(db, refreshed.data!.access_token);
		expect(after!.tokenId).toBe(before!.tokenId);
		for (const hash of first.hashes) expect(before!.tokenId).not.toContain(hash);

		const second = await grant();
		expect((await resolveOAuthToken(db, second.access))!.tokenId).not.toBe(before!.tokenId);
	});

	it("does not resolve refresh tokens", async () => {
		const { raw, hash } = generatePrefixedToken(TOKEN_PREFIXES.OAUTH_REFRESH);
		const futureDate = new Date(Date.now() + 3600000).toISOString();

		await db
			.insertInto("_emdash_oauth_tokens")
			.values({
				token_hash: hash,
				token_type: "refresh",
				user_id: "user_1",
				scopes: JSON.stringify(["content:read"]),
				client_type: "cli",
				expires_at: futureDate,
			})
			.execute();

		const resolved = await resolveOAuthToken(db, raw);
		expect(resolved).toBeNull();
	});
});
