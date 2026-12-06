/**
 * Roll an API token
 *
 * POST /_emdash/api/admin/api-tokens/:id/roll — Replace the token's secret.
 * Returns the new raw token once; the old secret keeps working for the
 * requested grace period.
 */

import type { APIRoute } from "astro";

import { requirePerm } from "#api/authorize.js";
import { apiError, handleError, unwrapResult } from "#api/error.js";
import { handleApiTokenRoll } from "#api/handlers/api-tokens.js";
import { isParseError, parseBody } from "#api/parse.js";
import { apiTokenRollBody } from "#api/schemas/api-tokens.js";

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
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
		const body = await parseBody(request, apiTokenRollBody);
		if (isParseError(body)) return body;

		const result = await handleApiTokenRoll(emdash.db, tokenId, user.id, body);
		return unwrapResult(result);
	} catch (error) {
		return handleError(error, "Failed to roll API token", "TOKEN_ROLL_ERROR");
	}
};
