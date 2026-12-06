/**
 * IP allow/deny rules for API tokens.
 *
 * A rule is a single address (`203.0.113.7`, `2001:db8::1`) or a CIDR range
 * (`10.0.0.0/8`, `2001:db8::/32`). IPv4 rules and addresses are compared in
 * their IPv4-mapped IPv6 form, so `::ffff:203.0.113.7` matches `203.0.113.7`.
 */

import { parseIpv6 } from "../security/ssrf.js";

export const MAX_IP_RULES = 100;

const PREFIX_PATTERN = /^\d{1,3}$/;

interface ParsedRule {
	groups: number[];
	prefixLength: number;
}

function parseAddress(address: string): { groups: number[]; isIpv4: boolean } | null {
	if (address.includes(":")) {
		const groups = parseIpv6(address);
		return groups ? { groups, isIpv4: false } : null;
	}
	const groups = parseIpv6(`::ffff:${address}`);
	return groups ? { groups, isIpv4: true } : null;
}

function parseRule(rule: string): ParsedRule | null {
	const [address = "", prefix, ...rest] = rule.trim().split("/");
	if (rest.length > 0) return null;
	const parsed = parseAddress(address);
	if (!parsed) return null;

	const maxPrefix = parsed.isIpv4 ? 32 : 128;
	let prefixLength = maxPrefix;
	if (prefix !== undefined) {
		if (!PREFIX_PATTERN.test(prefix)) return null;
		prefixLength = Number(prefix);
		if (prefixLength > maxPrefix) return null;
	}

	return {
		groups: parsed.groups,
		prefixLength: parsed.isIpv4 ? prefixLength + 96 : prefixLength,
	};
}

function inRange(address: number[], rule: ParsedRule): boolean {
	const fullGroups = Math.floor(rule.prefixLength / 16);
	for (let i = 0; i < fullGroups; i++) {
		if (address[i] !== rule.groups[i]) return false;
	}
	const remainingBits = rule.prefixLength % 16;
	if (remainingBits === 0) return true;
	const mask = (0xffff << (16 - remainingBits)) & 0xffff;
	return (address[fullGroups] & mask) === (rule.groups[fullGroups] & mask);
}

/** Whether `rule` is a valid IP address or CIDR range. */
export function isValidIpRule(rule: string): boolean {
	return parseRule(rule) !== null;
}

/**
 * Decide whether a client IP may use a token.
 *
 * With no rules on either list, every client passes, including one whose IP
 * is unknown. Once any rule exists, an unknown or unparseable IP is refused:
 * there is no way to prove it is allowed. A deny match wins over an allow
 * match.
 */
export function isIpAllowed(
	clientIp: string | null,
	allowed: readonly string[] | null,
	denied: readonly string[] | null,
): boolean {
	const allowRules = allowed ?? [];
	const denyRules = denied ?? [];
	if (allowRules.length === 0 && denyRules.length === 0) return true;
	if (!clientIp) return false;

	const address = parseAddress(clientIp.trim());
	if (!address) return false;

	const matches = (rules: readonly string[]) =>
		rules.some((rule) => {
			const parsed = parseRule(rule);
			return parsed !== null && inRange(address.groups, parsed);
		});

	if (matches(denyRules)) return false;
	return allowRules.length === 0 || matches(allowRules);
}
