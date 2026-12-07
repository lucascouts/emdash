/**
 * Single API token endpoint
 *
 * PATCH  /_emdash/api/admin/api-tokens/:id — Update name, scopes, expiry, or IP rules
 * DELETE /_emdash/api/admin/api-tokens/:id — Revoke a token
 */

import { Role } from "@emdash-cms/auth";
import type { APIRoute } from "astro";

import { requirePerm } from "#api/authorize.js";
import { apiError, handleError, unwrapResult } from "#api/error.js";
import { handleApiTokenRevoke, handleApiTokenUpdate } from "#api/handlers/api-tokens.js";
import { isParseError, parseBody } from "#api/parse.js";
import { apiTokenUpdateBody } from "#api/schemas/api-tokens.js";

export const prerender = false;

/**
 * Update an API token's name, scopes, expiry, or IP rules.
 */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
	const { emdash, user } = locals;

	if (!emdash?.db) {
		return apiError("NOT_CONFIGURED", "EmDash is not initialized", 500);
	}

	if (!user) return apiError("UNAUTHORIZED", "Authentication required", 401);
	const denied = requirePerm(user, "api_tokens:manage");
	if (denied) return denied;

	const tokenId = params.id;
	if (!tokenId) {
		return apiError("VALIDATION_ERROR", "Token ID is required", 400);
	}

	try {
		const body = await parseBody(request, apiTokenUpdateBody);
		if (isParseError(body)) return body;

		const result = await handleApiTokenUpdate(emdash.db, tokenId, user.id, body);
		return unwrapResult(result);
	} catch (error) {
		return handleError(error, "Failed to update API token", "TOKEN_UPDATE_ERROR");
	}
};

/**
 * Revoke (delete) an API token.
 */
export const DELETE: APIRoute = async ({ params, locals }) => {
	const { emdash, user } = locals;

	if (!emdash?.db) {
		return apiError("NOT_CONFIGURED", "EmDash is not initialized", 500);
	}

	if (!user || user.role < Role.ADMIN) {
		return apiError("FORBIDDEN", "Admin privileges required", 403);
	}

	const tokenId = params.id;
	if (!tokenId) {
		return apiError("VALIDATION_ERROR", "Token ID is required", 400);
	}

	try {
		const result = await handleApiTokenRevoke(emdash.db, tokenId, user.id);
		return unwrapResult(result);
	} catch (error) {
		return handleError(error, "Failed to revoke API token", "TOKEN_REVOKE_ERROR");
	}
};
