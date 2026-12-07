/**
 * API token management handlers.
 *
 * Creates, lists, updates, rolls, and revokes Personal Access Tokens (PATs).
 * Token format: ec_pat_<base64url>
 * Only the SHA-256 hash is stored — raw token shown once at creation.
 */

import type { Kysely } from "kysely";
import { ulid } from "ulidx";

import { after } from "../../after.js";
import { hashApiToken, generatePrefixedToken } from "../../auth/api-tokens.js";
import { isIpAllowed } from "../../auth/ip-rules.js";
import type { Database } from "../../database/types.js";
import type { ApiResult } from "../types.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ApiTokenInfo {
	id: string;
	name: string;
	prefix: string;
	scopes: string[];
	userId: string;
	expiresAt: string | null;
	lastUsedAt: string | null;
	createdAt: string;
	/** IPs or CIDR ranges allowed to use the token. Empty = any. */
	allowedIps: string[];
	/** IPs or CIDR ranges refused even when allowed. */
	deniedIps: string[];
	/** After a roll, when the replaced secret stops working. */
	previousTokenExpiresAt: string | null;
}

export interface ApiTokenCreateResult {
	/** The raw token — shown once, never stored */
	token: string;
	/** Token metadata */
	info: ApiTokenInfo;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TOKEN_INFO_COLUMNS = [
	"id",
	"name",
	"prefix",
	"scopes",
	"user_id",
	"expires_at",
	"last_used_at",
	"created_at",
	"allowed_ips",
	"denied_ips",
	"previous_token_expires_at",
] as const;

type TokenInfoRow = Pick<
	Database["_emdash_api_tokens"],
	| "id"
	| "name"
	| "prefix"
	| "scopes"
	| "user_id"
	| "expires_at"
	| "last_used_at"
	| "allowed_ips"
	| "denied_ips"
	| "previous_token_expires_at"
> & { created_at: string };

function parseIpList(value: string | null): string[] {
	if (!value) return [];
	const parsed: unknown = JSON.parse(value);
	return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
}

function serializeIpList(rules: readonly string[] | undefined): string | null {
	if (!rules) return null;
	const unique = [...new Set(rules.map((rule) => rule.trim()).filter(Boolean))];
	return unique.length > 0 ? JSON.stringify(unique) : null;
}

function isPast(timestamp: string | null): boolean {
	return timestamp !== null && new Date(timestamp) <= new Date();
}

function toTokenInfo(row: TokenInfoRow): ApiTokenInfo {
	return {
		id: row.id,
		name: row.name,
		prefix: row.prefix,
		scopes: JSON.parse(row.scopes) as string[],
		userId: row.user_id,
		expiresAt: row.expires_at,
		lastUsedAt: row.last_used_at,
		createdAt: row.created_at,
		allowedIps: parseIpList(row.allowed_ips),
		deniedIps: parseIpList(row.denied_ips),
		previousTokenExpiresAt: isPast(row.previous_token_expires_at)
			? null
			: row.previous_token_expires_at,
	};
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

/**
 * Create a new API token for a user.
 */
export async function handleApiTokenCreate(
	db: Kysely<Database>,
	userId: string,
	input: {
		name: string;
		scopes: string[];
		expiresAt?: string;
		allowedIps?: string[];
		deniedIps?: string[];
	},
): Promise<ApiResult<ApiTokenCreateResult>> {
	try {
		const id = ulid();
		const { raw, hash, prefix } = generatePrefixedToken("ec_pat_");
		const allowedIps = serializeIpList(input.allowedIps);
		const deniedIps = serializeIpList(input.deniedIps);

		await db
			.insertInto("_emdash_api_tokens")
			.values({
				id,
				name: input.name,
				token_hash: hash,
				prefix,
				user_id: userId,
				scopes: JSON.stringify(input.scopes),
				expires_at: input.expiresAt ?? null,
				allowed_ips: allowedIps,
				denied_ips: deniedIps,
			})
			.execute();

		const info = toTokenInfo({
			id,
			name: input.name,
			prefix,
			scopes: JSON.stringify(input.scopes),
			user_id: userId,
			expires_at: input.expiresAt ?? null,
			last_used_at: null,
			created_at: new Date().toISOString(),
			allowed_ips: allowedIps,
			denied_ips: deniedIps,
			previous_token_expires_at: null,
		});

		return { success: true, data: { token: raw, info } };
	} catch {
		return {
			success: false,
			error: {
				code: "TOKEN_CREATE_ERROR",
				message: "Failed to create API token",
			},
		};
	}
}

/**
 * List all API tokens for a user (never returns the raw token or hash).
 */
export async function handleApiTokenList(
	db: Kysely<Database>,
	userId: string,
): Promise<ApiResult<{ items: ApiTokenInfo[] }>> {
	try {
		const rows = await db
			.selectFrom("_emdash_api_tokens")
			.select(TOKEN_INFO_COLUMNS)
			.where("user_id", "=", userId)
			.orderBy("created_at", "desc")
			.execute();

		const items = rows.map(toTokenInfo);

		return { success: true, data: { items } };
	} catch {
		return {
			success: false,
			error: {
				code: "TOKEN_LIST_ERROR",
				message: "Failed to list API tokens",
			},
		};
	}
}

/**
 * Update a token's name, scopes, expiry, or IP rules. Omitted fields are unchanged;
 * `expiresAt: null` removes the expiry and an empty IP list removes the rule.
 */
export async function handleApiTokenUpdate(
	db: Kysely<Database>,
	tokenId: string,
	userId: string,
	input: {
		name?: string;
		scopes?: string[];
		expiresAt?: string | null;
		allowedIps?: string[];
		deniedIps?: string[];
	},
): Promise<ApiResult<ApiTokenInfo>> {
	try {
		const changes: Partial<
			Pick<TokenInfoRow, "name" | "scopes" | "expires_at" | "allowed_ips" | "denied_ips">
		> = {};
		if (input.name !== undefined) changes.name = input.name;
		if (input.scopes !== undefined) changes.scopes = JSON.stringify([...new Set(input.scopes)]);
		if (input.expiresAt !== undefined) changes.expires_at = input.expiresAt;
		if (input.allowedIps !== undefined) changes.allowed_ips = serializeIpList(input.allowedIps);
		if (input.deniedIps !== undefined) changes.denied_ips = serializeIpList(input.deniedIps);

		if (Object.keys(changes).length > 0) {
			await db
				.updateTable("_emdash_api_tokens")
				.set(changes)
				.where("id", "=", tokenId)
				.where("user_id", "=", userId)
				.execute();
		}

		const row = await db
			.selectFrom("_emdash_api_tokens")
			.select(TOKEN_INFO_COLUMNS)
			.where("id", "=", tokenId)
			.where("user_id", "=", userId)
			.executeTakeFirst();

		if (!row) {
			return {
				success: false,
				error: { code: "NOT_FOUND", message: "Token not found" },
			};
		}

		return { success: true, data: toTokenInfo(row) };
	} catch {
		return {
			success: false,
			error: {
				code: "TOKEN_UPDATE_ERROR",
				message: "Failed to update API token",
			},
		};
	}
}

/**
 * Replace a token's secret, keeping its name, scopes, expiry, and IP rules.
 *
 * The replaced secret keeps working for `gracePeriodSeconds` (0 = stops at
 * once). Rolling again during a grace period ends the earlier grace period:
 * only the most recently replaced secret is kept.
 */
export async function handleApiTokenRoll(
	db: Kysely<Database>,
	tokenId: string,
	userId: string,
	input: { gracePeriodSeconds: number },
): Promise<ApiResult<ApiTokenCreateResult>> {
	try {
		const current = await db
			.selectFrom("_emdash_api_tokens")
			.select(["token_hash"])
			.where("id", "=", tokenId)
			.where("user_id", "=", userId)
			.executeTakeFirst();

		if (!current) {
			return {
				success: false,
				error: { code: "NOT_FOUND", message: "Token not found" },
			};
		}

		const { raw, hash, prefix } = generatePrefixedToken("ec_pat_");
		const graceEndsAt =
			input.gracePeriodSeconds > 0
				? new Date(Date.now() + input.gracePeriodSeconds * 1000).toISOString()
				: null;

		const result = await db
			.updateTable("_emdash_api_tokens")
			.set({
				token_hash: hash,
				prefix,
				previous_token_hash: graceEndsAt ? current.token_hash : null,
				previous_token_expires_at: graceEndsAt,
			})
			.where("id", "=", tokenId)
			.where("user_id", "=", userId)
			.where("token_hash", "=", current.token_hash)
			.executeTakeFirst();

		if (result.numUpdatedRows === 0n) {
			return {
				success: false,
				error: { code: "CONFLICT", message: "Token was changed concurrently; try again" },
			};
		}

		const row = await db
			.selectFrom("_emdash_api_tokens")
			.select(TOKEN_INFO_COLUMNS)
			.where("id", "=", tokenId)
			.executeTakeFirstOrThrow();

		return { success: true, data: { token: raw, info: toTokenInfo(row) } };
	} catch {
		return {
			success: false,
			error: {
				code: "TOKEN_ROLL_ERROR",
				message: "Failed to roll API token",
			},
		};
	}
}

/**
 * Revoke (delete) an API token.
 */
export async function handleApiTokenRevoke(
	db: Kysely<Database>,
	tokenId: string,
	userId: string,
): Promise<ApiResult<{ revoked: boolean }>> {
	try {
		const result = await db
			.deleteFrom("_emdash_api_tokens")
			.where("id", "=", tokenId)
			.where("user_id", "=", userId)
			.executeTakeFirst();

		if (result.numDeletedRows === 0n) {
			return {
				success: false,
				error: { code: "NOT_FOUND", message: "Token not found" },
			};
		}

		return { success: true, data: { revoked: true } };
	} catch {
		return {
			success: false,
			error: {
				code: "TOKEN_REVOKE_ERROR",
				message: "Failed to revoke API token",
			},
		};
	}
}

/**
 * Delete every token with the given name for a user, returning how many were
 * removed. Token names aren't unique, so this is a bulk delete — used by the
 * dev-bypass flow to keep a single `dev-bypass-token` instead of minting a new
 * one on every reset.
 */
export async function deleteApiTokensByName(
	db: Kysely<Database>,
	userId: string,
	name: string,
): Promise<number> {
	const result = await db
		.deleteFrom("_emdash_api_tokens")
		.where("user_id", "=", userId)
		.where("name", "=", name)
		.executeTakeFirst();
	return Number(result.numDeletedRows ?? 0n);
}

/**
 * A resolved bearer token. `tokenId` identifies the credential (not the
 * user) and is safe to store and show: the token row id for a PAT, and for
 * an OAuth token a one-way id of its grant that stays the same across
 * access-token refreshes.
 */
export interface ResolvedBearerToken {
	userId: string;
	scopes: string[];
	tokenId: string;
}

/**
 * Resolve a raw API token (ec_pat_...) to a user ID and scopes.
 * Updates last_used_at on successful lookup.
 *
 * Returns null if the token is invalid or expired, if it is a rolled secret
 * past its grace period, or if `clientIp` fails the token's IP rules. Pass
 * the client IP whenever it is known: a token with IP rules refuses a
 * request whose IP is unknown.
 */
export async function resolveApiToken(
	db: Kysely<Database>,
	rawToken: string,
	options: { clientIp?: string | null } = {},
): Promise<ResolvedBearerToken | null> {
	const hash = hashApiToken(rawToken);

	const row = await db
		.selectFrom("_emdash_api_tokens")
		.select([
			"id",
			"user_id",
			"scopes",
			"expires_at",
			"token_hash",
			"previous_token_expires_at",
			"allowed_ips",
			"denied_ips",
		])
		.where((eb) => eb.or([eb("token_hash", "=", hash), eb("previous_token_hash", "=", hash)]))
		.executeTakeFirst();

	if (!row) return null;

	if (
		row.token_hash !== hash &&
		(!row.previous_token_expires_at || isPast(row.previous_token_expires_at))
	) {
		return null;
	}

	// Check expiry
	if (row.expires_at && new Date(row.expires_at) < new Date()) {
		return null;
	}

	if (
		!isIpAllowed(
			options.clientIp ?? null,
			parseIpList(row.allowed_ips),
			parseIpList(row.denied_ips),
		)
	) {
		console.warn("[api-tokens] token refused by its IP rules", { tokenId: row.id });
		return null;
	}

	after(async () => {
		try {
			await db
				.updateTable("_emdash_api_tokens")
				.set({ last_used_at: new Date().toISOString() })
				.where("id", "=", row.id)
				.execute();
		} catch (error) {
			console.error("[api-tokens] failed to record token use:", error);
		}
	});

	return {
		userId: row.user_id,
		scopes: JSON.parse(row.scopes) as string[],
		tokenId: row.id,
	};
}

/**
 * Resolve an OAuth access token (ec_oat_...) to a user ID and scopes.
 * Returns null if the token is invalid or expired.
 */
export async function resolveOAuthToken(
	db: Kysely<Database>,
	rawToken: string,
): Promise<ResolvedBearerToken | null> {
	const hash = hashApiToken(rawToken);

	const row = await db
		.selectFrom("_emdash_oauth_tokens")
		.select(["user_id", "scopes", "expires_at", "token_type", "refresh_token_hash"])
		.where("token_hash", "=", hash)
		.where("token_type", "=", "access")
		.executeTakeFirst();

	if (!row) return null;

	// Check expiry
	if (new Date(row.expires_at) < new Date()) {
		return null;
	}

	return {
		userId: row.user_id,
		scopes: JSON.parse(row.scopes) as string[],
		// Hashing the stored hash again keeps the id from being a token lookup key.
		tokenId: `oauth:${hashApiToken(row.refresh_token_hash ?? hash)}`,
	};
}
