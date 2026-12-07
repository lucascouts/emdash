/**
 * Client IP as this site sees it
 *
 * GET /_emdash/api/admin/api-tokens/client-ip — `{ ip: string | null }`
 *
 * Used by the API token form to suggest the admin's own address for IP rules.
 * The IP comes from the same trusted source the token check uses
 * (`CF-Connecting-IP` on Cloudflare, `trustedProxyHeaders` elsewhere), so it
 * is `null` when a token with IP rules would also see no IP.
 */

import type { APIRoute } from "astro";

import { requirePerm } from "#api/authorize.js";
import { apiError, apiSuccess } from "#api/error.js";
import { getClientIp } from "#auth/rate-limit.js";
import { getTrustedProxyHeaders } from "#auth/trusted-proxy.js";

export const prerender = false;

export const GET: APIRoute = async ({ request, locals }) => {
	const { emdash, user } = locals;

	if (!emdash) {
		return apiError("NOT_CONFIGURED", "EmDash is not initialized", 500);
	}

	const denied = requirePerm(user, "api_tokens:manage");
	if (denied) return denied;

	return apiSuccess({ ip: getClientIp(request, getTrustedProxyHeaders(emdash.config)) });
};
