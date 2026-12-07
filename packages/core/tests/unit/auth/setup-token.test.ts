import { afterEach, describe, expect, it, vi } from "vitest";

import { getConfiguredSetupToken, setupTokenMatches } from "../../../src/auth/setup-token.js";

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("setup token", () => {
	it("is off when the variable is unset or blank", () => {
		expect(getConfiguredSetupToken()).toBeNull();
		vi.stubEnv("EMDASH_SETUP_TOKEN", "   ");
		expect(getConfiguredSetupToken()).toBeNull();
		vi.stubEnv("EMDASH_SETUP_TOKEN", " abc ");
		expect(getConfiguredSetupToken()).toBe("abc");
	});

	it("matches only the exact token", async () => {
		expect(await setupTokenMatches("correct-horse", "correct-horse")).toBe(true);
		expect(await setupTokenMatches(" correct-horse ", "correct-horse")).toBe(true);
		expect(await setupTokenMatches("correct-hors", "correct-horse")).toBe(false);
		expect(await setupTokenMatches("Correct-horse", "correct-horse")).toBe(false);
		expect(await setupTokenMatches("", "correct-horse")).toBe(false);
		expect(await setupTokenMatches(null, "correct-horse")).toBe(false);
	});
});
