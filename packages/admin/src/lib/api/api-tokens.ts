/**
 * API token management client functions
 */

import { i18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { apiPath } from "../../api-path.js";
import { API_BASE_PATH, apiFetch, parseApiResponse, throwResponseError } from "./client.js";

// =============================================================================
// Types
// =============================================================================

/** API token info returned from the server */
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
	allowedIps?: string[];
	/** IPs or CIDR ranges refused even when allowed. */
	deniedIps?: string[];
	/** After a roll, when the replaced secret stops working. */
	previousTokenExpiresAt?: string | null;
}

/** Result from creating a new token */
export interface ApiTokenCreateResult {
	/** Raw token — shown once, never stored */
	token: string;
	/** Token metadata */
	info: ApiTokenInfo;
}

/** Input for creating a new token */
export interface CreateApiTokenInput {
	name: string;
	scopes: string[];
	expiresAt?: string;
	allowedIps?: string[];
	deniedIps?: string[];
}

/** Input for updating a token. Omitted fields are unchanged. */
export interface UpdateApiTokenInput {
	name?: string;
	scopes?: string[];
	/** `null` removes the expiry. */
	expiresAt?: string | null;
	allowedIps?: string[];
	deniedIps?: string[];
}

/**
 * Scope strings for personal API tokens (wire + UI iteration order).
 * Human-readable copy lives in `ApiTokenSettings` (`SCOPE_UI` + Lingui).
 */
export const API_TOKEN_SCOPES = {
	ContentRead: "content:read",
	ContentWrite: "content:write",
	MediaRead: "media:read",
	MediaWrite: "media:write",
	SchemaRead: "schema:read",
	SchemaWrite: "schema:write",
	TaxonomiesManage: "taxonomies:manage",
	MenusManage: "menus:manage",
	SettingsRead: "settings:read",
	SettingsManage: "settings:manage",
	McpTools: "mcp:tools",
	TransferExport: "transfer:export",
	TransferAnalyze: "transfer:analyze",
	TransferExecute: "transfer:execute",
	Admin: "admin",
} as const;

export type ApiTokenScopeValue = (typeof API_TOKEN_SCOPES)[keyof typeof API_TOKEN_SCOPES];

// =============================================================================
// API Functions
// =============================================================================

/**
 * Fetch all API tokens for the current user
 */
export async function fetchApiTokens(): Promise<ApiTokenInfo[]> {
	const response = await apiFetch(apiPath`${API_BASE_PATH}/admin/api-tokens`);
	const result = await parseApiResponse<{ items: ApiTokenInfo[] }>(
		response,
		i18n._(msg`Failed to fetch API tokens`),
	);
	return result.items;
}

/**
 * Create a new API token
 */
export async function createApiToken(input: CreateApiTokenInput): Promise<ApiTokenCreateResult> {
	const response = await apiFetch(apiPath`${API_BASE_PATH}/admin/api-tokens`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(input),
	});

	return parseApiResponse<ApiTokenCreateResult>(response, i18n._(msg`Failed to create API token`));
}

/**
 * Revoke (delete) an API token
 */
export async function revokeApiToken(id: string): Promise<void> {
	const response = await apiFetch(apiPath`${API_BASE_PATH}/admin/api-tokens/${id}`, {
		method: "DELETE",
	});

	if (!response.ok) await throwResponseError(response, i18n._(msg`Failed to revoke API token`));
}

/**
 * Update an API token's name, expiry, or IP rules
 */
export async function updateApiToken(
	id: string,
	input: UpdateApiTokenInput,
): Promise<ApiTokenInfo> {
	const response = await apiFetch(apiPath`${API_BASE_PATH}/admin/api-tokens/${id}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(input),
	});

	return parseApiResponse<ApiTokenInfo>(response, i18n._(msg`Failed to update API token`));
}

/**
 * Replace an API token's secret. The old secret keeps working for
 * `gracePeriodSeconds`.
 */
export async function rollApiToken(
	id: string,
	gracePeriodSeconds: number,
): Promise<ApiTokenCreateResult> {
	const response = await apiFetch(apiPath`${API_BASE_PATH}/admin/api-tokens/${id}/roll`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ gracePeriodSeconds }),
	});

	return parseApiResponse<ApiTokenCreateResult>(response, i18n._(msg`Failed to roll API token`));
}

/** The admin's own addresses, for suggesting IP rules. */
export interface ClientIpSuggestions {
	/** The address this site sees, the one a token check would use. */
	site: string | null;
	ipv4: string | null;
	ipv6: string | null;
}

const IPV4_LOOKUP_URL = "https://api.ipify.org?format=json";
const IPV6_LOOKUP_URL = "https://api6.ipify.org?format=json";
const IP_LOOKUP_TIMEOUT_MS = 4000;

async function lookUpPublicIp(url: string): Promise<string | null> {
	try {
		const response = await fetch(url, {
			signal: AbortSignal.timeout(IP_LOOKUP_TIMEOUT_MS),
			credentials: "omit",
			referrerPolicy: "no-referrer",
		});
		if (!response.ok) return null;
		const body: unknown = await response.json();
		if (typeof body === "object" && body !== null && "ip" in body && typeof body.ip === "string") {
			return body.ip;
		}
		return null;
	} catch {
		return null;
	}
}

/**
 * Find the admin's IPv4 and IPv6 addresses. The site reports the address of
 * this connection; a public echo service (ipify) is asked for each family,
 * since one connection only uses one of them. Any lookup that fails is null.
 */
export async function fetchClientIpSuggestions(): Promise<ClientIpSuggestions> {
	const site = (async () => {
		try {
			const response = await apiFetch(apiPath`${API_BASE_PATH}/admin/api-tokens/client-ip`);
			if (!response.ok) return null;
			const result = await parseApiResponse<{ ip: string | null }>(response, "");
			return result.ip;
		} catch {
			return null;
		}
	})();
	const [siteIp, ipv4, ipv6] = await Promise.all([
		site,
		lookUpPublicIp(IPV4_LOOKUP_URL),
		lookUpPublicIp(IPV6_LOOKUP_URL),
	]);
	return { site: siteIp, ipv4, ipv6: ipv6 && ipv6.includes(":") ? ipv6 : null };
}
