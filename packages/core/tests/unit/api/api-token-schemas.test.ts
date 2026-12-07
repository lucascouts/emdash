import { describe, expect, it } from "vitest";

import {
	apiTokenCreateBody,
	apiTokenRollBody,
	apiTokenUpdateBody,
} from "../../../src/api/schemas/api-tokens.js";

const future = new Date(Date.now() + 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();

describe("API token request bodies", () => {
	it("refuses an expiry in the past", () => {
		expect(
			apiTokenCreateBody.safeParse({ name: "t", scopes: ["content:read"], expiresAt: past })
				.success,
		).toBe(false);
		expect(
			apiTokenCreateBody.safeParse({ name: "t", scopes: ["content:read"], expiresAt: future })
				.success,
		).toBe(true);
	});

	it("refuses malformed IP rules and trims valid ones", () => {
		const bad = apiTokenCreateBody.safeParse({
			name: "t",
			scopes: ["content:read"],
			allowedIps: ["example.com"],
		});
		expect(bad.success).toBe(false);

		const good = apiTokenCreateBody.parse({
			name: "t",
			scopes: ["content:read"],
			deniedIps: [" 10.0.0.0/8 "],
		});
		expect(good.deniedIps).toEqual(["10.0.0.0/8"]);
	});

	it("refuses more than 100 IP rules", () => {
		const rules = Array.from({ length: 101 }, (_, i) => `10.0.${Math.floor(i / 256)}.${i % 256}`);
		expect(
			apiTokenCreateBody.safeParse({ name: "t", scopes: ["content:read"], allowedIps: rules })
				.success,
		).toBe(false);
	});

	it("requires at least one field on update and accepts a null expiry", () => {
		expect(apiTokenUpdateBody.safeParse({}).success).toBe(false);
		expect(apiTokenUpdateBody.parse({ expiresAt: null })).toEqual({ expiresAt: null });
	});

	it("accepts known scopes on update and refuses unknown or empty scope lists", () => {
		expect(apiTokenUpdateBody.parse({ scopes: ["content:read"] })).toEqual({
			scopes: ["content:read"],
		});
		expect(apiTokenUpdateBody.safeParse({ scopes: [] }).success).toBe(false);
		expect(apiTokenUpdateBody.safeParse({ scopes: ["root:everything"] }).success).toBe(false);
	});

	it("defaults the roll grace period to zero and caps it at 30 days", () => {
		expect(apiTokenRollBody.parse({})).toEqual({ gracePeriodSeconds: 0 });
		expect(apiTokenRollBody.safeParse({ gracePeriodSeconds: 30 * 86_400 + 1 }).success).toBe(false);
		expect(apiTokenRollBody.safeParse({ gracePeriodSeconds: -1 }).success).toBe(false);
	});
});
