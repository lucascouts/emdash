import { describe, expect, it } from "vitest";

import { isIpAllowed, isValidIpRule } from "../../../src/auth/ip-rules.js";

describe("isValidIpRule", () => {
	it.each(["203.0.113.7", "10.0.0.0/8", "0.0.0.0/0", "2001:db8::1", "2001:db8::/32", "::/0"])(
		"accepts %s",
		(rule) => {
			expect(isValidIpRule(rule)).toBe(true);
		},
	);

	it.each([
		"",
		"example.com",
		"203.0.113.256",
		"10.0.0.0/33",
		"2001:db8::/129",
		"10.0.0.0/8/1",
		"10.0.0.0/-1",
		"10.0.0.0/",
		"fe80::1%eth0",
		"1.2.3",
	])("rejects %j", (rule) => {
		expect(isValidIpRule(rule)).toBe(false);
	});
});

describe("isIpAllowed", () => {
	it("allows any client, even an unknown one, when there are no rules", () => {
		expect(isIpAllowed("203.0.113.7", [], [])).toBe(true);
		expect(isIpAllowed(null, null, null)).toBe(true);
	});

	it("refuses an unknown or malformed client IP once a rule exists", () => {
		expect(isIpAllowed(null, ["203.0.113.0/24"], [])).toBe(false);
		expect(isIpAllowed(null, [], ["10.0.0.0/8"])).toBe(false);
		expect(isIpAllowed("not-an-ip", [], ["10.0.0.0/8"])).toBe(false);
	});

	it("allows only addresses inside the allow list", () => {
		const allowed = ["203.0.113.0/24", "198.51.100.9"];
		expect(isIpAllowed("203.0.113.200", allowed, [])).toBe(true);
		expect(isIpAllowed("198.51.100.9", allowed, [])).toBe(true);
		expect(isIpAllowed("198.51.100.10", allowed, [])).toBe(false);
		expect(isIpAllowed("203.0.114.1", allowed, [])).toBe(false);
	});

	it("refuses denied addresses and lets a deny match win over an allow match", () => {
		expect(isIpAllowed("10.1.2.3", [], ["10.0.0.0/8"])).toBe(false);
		expect(isIpAllowed("192.0.2.1", [], ["10.0.0.0/8"])).toBe(true);
		expect(isIpAllowed("203.0.113.66", ["203.0.113.0/24"], ["203.0.113.64/26"])).toBe(false);
		expect(isIpAllowed("203.0.113.1", ["203.0.113.0/24"], ["203.0.113.64/26"])).toBe(true);
	});

	it("matches IPv6 ranges on non-group prefix boundaries", () => {
		expect(isIpAllowed("2001:db8:abcd::1", ["2001:db8:ab00::/40"], [])).toBe(true);
		expect(isIpAllowed("2001:db8:ac00::1", ["2001:db8:ab00::/40"], [])).toBe(false);
	});

	it("treats an IPv4-mapped IPv6 client as its IPv4 address", () => {
		expect(isIpAllowed("::ffff:203.0.113.7", ["203.0.113.0/24"], [])).toBe(true);
		expect(isIpAllowed("::ffff:cb00:7107", ["203.0.113.7"], [])).toBe(true);
		expect(isIpAllowed("::ffff:10.0.0.1", [], ["10.0.0.0/8"])).toBe(false);
	});

	it("does not let an IPv4 /0 rule match native IPv6 clients", () => {
		expect(isIpAllowed("2001:db8::1", ["0.0.0.0/0"], [])).toBe(false);
	});
});
