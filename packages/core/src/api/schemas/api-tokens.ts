import { z } from "zod";

import { isValidScope } from "../../auth/api-tokens.js";
import { isValidIpRule, MAX_IP_RULES } from "../../auth/ip-rules.js";

/** Longest grace period a rolled secret may keep working: 30 days. */
export const MAX_ROLL_GRACE_SECONDS = 30 * 24 * 60 * 60;

const futureDatetime = z.iso
	.datetime()
	.or(z.iso.datetime({ precision: -1 }))
	.refine((value) => new Date(value) > new Date(), {
		message: "Expiry must be in the future",
	});

const ipRuleList = z
	.array(
		z.string().trim().refine(isValidIpRule, { message: "Must be an IP address or CIDR range" }),
	)
	.max(MAX_IP_RULES);

export const apiTokenCreateBody = z.object({
	name: z.string().min(1).max(100),
	scopes: z.array(z.string().refine(isValidScope)).min(1),
	expiresAt: futureDatetime.optional(),
	allowedIps: ipRuleList.optional(),
	deniedIps: ipRuleList.optional(),
});

export const apiTokenUpdateBody = z
	.object({
		name: z.string().min(1).max(100).optional(),
		scopes: z.array(z.string().refine(isValidScope)).min(1).optional(),
		expiresAt: futureDatetime.nullable().optional(),
		allowedIps: ipRuleList.optional(),
		deniedIps: ipRuleList.optional(),
	})
	.refine((body) => Object.values(body).some((value) => value !== undefined), {
		message: "At least one field is required",
	});

export const apiTokenRollBody = z.object({
	gracePeriodSeconds: z.number().int().min(0).max(MAX_ROLL_GRACE_SECONDS).default(0),
});
