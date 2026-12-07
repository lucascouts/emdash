/**
 * API token editor page
 *
 * Creates a token at /settings/api-tokens/new and edits one at
 * /settings/api-tokens/:id. A new token's secret is shown once, on this page.
 */

import { Banner, Button, Checkbox, Input, InputArea, Loader, Select } from "@cloudflare/kumo";
import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { ArrowLeft, Plus } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import * as React from "react";

import {
	createApiToken,
	fetchApiTokens,
	fetchClientIpSuggestions,
	updateApiToken,
	type ApiTokenCreateResult,
	type ApiTokenInfo,
	type UpdateApiTokenInput,
} from "../../lib/api/api-tokens.js";
import { fetchPlugins } from "../../lib/api/plugins.js";
import { useBreadcrumbLabel } from "../AdminBreadcrumbs.js";
import { RouterLinkButton } from "../RouterLinkButton.js";
import { API_TOKEN_SCOPE_VALUES, TokenSecretPanel } from "./ApiTokenSettings.js";
import { SettingRow, SettingsFrame, SettingsSection } from "./SettingsLayout.js";

// =============================================================================
// Expiry options and helpers
// =============================================================================

const EXPIRY_OPTIONS = [
	{ value: "none", label: msg`No expiry` },
	{ value: "1d", label: msg`1 day` },
	{ value: "7d", label: msg`7 days` },
	{ value: "30d", label: msg`30 days` },
	{ value: "90d", label: msg`90 days` },
	{ value: "365d", label: msg`1 year` },
	{ value: "custom", label: msg`Custom date` },
] as const;

const EDIT_EXPIRY_OPTIONS = [{ value: "keep", label: msg`Keep current expiry` }, ...EXPIRY_OPTIONS];

function computeExpiryDate(option: string, customDate = ""): string | undefined {
	if (option === "none" || option === "keep") return undefined;
	if (option === "custom") {
		if (!customDate) return undefined;
		const endOfDay = new Date(`${customDate}T23:59:59`);
		return Number.isNaN(endOfDay.getTime()) ? undefined : endOfDay.toISOString();
	}
	const days = parseInt(option, 10);
	if (Number.isNaN(days)) return undefined;
	const date = new Date();
	date.setDate(date.getDate() + days);
	return date.toISOString();
}

/** Today's date in the browser's time zone, as `YYYY-MM-DD` for a date input. */
function todayInputValue(): string {
	const now = new Date();
	const month = String(now.getMonth() + 1).padStart(2, "0");
	const day = String(now.getDate()).padStart(2, "0");
	return `${now.getFullYear()}-${month}-${day}`;
}

const IP_LIST_SEPARATOR = /[\s,]+/;

/** Split a textarea of IPs/CIDRs on newlines, commas, or spaces. */
function parseIpList(text: string): string[] {
	return text
		.split(IP_LIST_SEPARATOR)
		.map((rule) => rule.trim())
		.filter(Boolean);
}

function toggleInSet(set: ReadonlySet<string>, value: string): Set<string> {
	const next = new Set(set);
	if (next.has(value)) next.delete(value);
	else next.add(value);
	return next;
}

const HEX_GROUP = /^[0-9a-f]{1,4}$/i;

/** The /64 network of an IPv6 address (`2001:db8:1:2::/64`), or null. */
function ipv6Network64(ip: string): string | null {
	if (!ip.includes(":") || ip.includes(".")) return null;
	const [head = "", tail = ""] = ip.split("::");
	const headGroups = head ? head.split(":") : [];
	const tailGroups = tail ? tail.split(":") : [];
	const missing = 8 - headGroups.length - tailGroups.length;
	if (missing < 0 || (!ip.includes("::") && missing !== 0)) return null;
	const groups = [
		...headGroups,
		...Array.from<string>({ length: missing }).fill("0"),
		...tailGroups,
	];
	if (groups.length !== 8 || !groups.every((group) => HEX_GROUP.test(group))) return null;
	const network = groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
	return `${network.join(":")}::/64`;
}

// =============================================================================
// Page
// =============================================================================

const TOKENS_PATH = "/settings/api-tokens";

interface PluginScope {
	scope: string;
	name: string;
}

function usePluginScopes(): PluginScope[] {
	const { data: plugins = [] } = useQuery({ queryKey: ["plugins"], queryFn: fetchPlugins });
	return React.useMemo(
		() =>
			plugins
				.filter((plugin) => (plugin.mcpTools?.length ?? 0) > 0)
				.map((plugin) => ({ scope: `mcp:tools:${plugin.id}`, name: plugin.name })),
		[plugins],
	);
}

function BackToTokens() {
	const { t } = useLingui();
	return (
		<RouterLinkButton
			to={TOKENS_PATH}
			variant="secondary"
			icon={<ArrowLeft className="rtl:-scale-x-100" />}
		>
			{t`Back to API tokens`}
		</RouterLinkButton>
	);
}

/** `/settings/api-tokens/new` */
export function ApiTokenCreatePage() {
	const { t } = useLingui();
	const queryClient = useQueryClient();
	const pluginScopes = usePluginScopes();
	const [created, setCreated] = React.useState<ApiTokenCreateResult | null>(null);

	const createMutation = useMutation({
		mutationFn: createApiToken,
		onSuccess: (result) => {
			setCreated(result);
			void queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
		},
	});

	const title = t`New API token`;
	const description = t`Create a personal access token for programmatic API access`;

	if (created) {
		return (
			<SettingsFrame title={title} description={description}>
				<div className="grid gap-4">
					<SettingsSection title={t`Token created`}>
						<TokenSecretPanel result={created} heading={t`Token created: ${created.info.name}`} />
					</SettingsSection>
					<div>
						<BackToTokens />
					</div>
				</div>
			</SettingsFrame>
		);
	}

	return (
		<SettingsFrame title={title} description={description}>
			<TokenForm
				mode="create"
				pluginScopes={pluginScopes}
				isPending={createMutation.isPending}
				error={createMutation.error}
				onSubmit={(values) =>
					createMutation.mutate({
						name: values.name,
						scopes: values.scopes,
						expiresAt: values.expiresAt ?? undefined,
						allowedIps: values.allowedIps,
						deniedIps: values.deniedIps,
					})
				}
			/>
		</SettingsFrame>
	);
}

/** `/settings/api-tokens/:id` */
export function ApiTokenEditPage({ tokenId }: { tokenId: string }) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const pluginScopes = usePluginScopes();
	const {
		data: tokens,
		isLoading,
		error,
	} = useQuery({
		queryKey: ["api-tokens"],
		queryFn: fetchApiTokens,
	});
	const token = tokens?.find((item) => item.id === tokenId);
	useBreadcrumbLabel(token?.name ?? (isLoading ? undefined : t`Edit token`));

	const updateMutation = useMutation({
		mutationFn: (input: UpdateApiTokenInput) => updateApiToken(tokenId, input),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
			void navigate({ to: TOKENS_PATH });
		},
	});

	const title = t`Edit token`;
	const description = t`Change the token's name, scopes, expiry, and IP rules. The secret stays the same.`;

	if (isLoading) {
		return (
			<SettingsFrame title={title} description={description}>
				<div className="flex items-center gap-2 text-sm text-kumo-subtle" role="status">
					<Loader size="sm" />
					<span>{t`Loading...`}</span>
				</div>
			</SettingsFrame>
		);
	}

	if (!token) {
		return (
			<SettingsFrame title={title} description={description}>
				<div className="grid gap-4">
					<Banner
						variant="error"
						title={t`Token not found`}
						description={error instanceof Error ? error.message : t`It may have been revoked.`}
						role="alert"
					/>
					<div>
						<BackToTokens />
					</div>
				</div>
			</SettingsFrame>
		);
	}

	return (
		<SettingsFrame title={title} description={description}>
			<TokenForm
				key={token.id}
				mode="edit"
				token={token}
				pluginScopes={pluginScopes}
				isPending={updateMutation.isPending}
				error={updateMutation.error}
				onSubmit={(values) => {
					const input: UpdateApiTokenInput = {
						allowedIps: values.allowedIps,
						deniedIps: values.deniedIps,
					};
					if (values.name !== token.name) input.name = values.name;
					const scopesChanged =
						values.scopes.length !== token.scopes.length ||
						token.scopes.some((scope) => !values.scopes.includes(scope));
					if (scopesChanged) input.scopes = values.scopes;
					if (values.expiresAt !== undefined) input.expiresAt = values.expiresAt;
					updateMutation.mutate(input);
				}}
			/>
		</SettingsFrame>
	);
}

// =============================================================================
// Form
// =============================================================================

interface TokenFormValues {
	name: string;
	scopes: string[];
	/** `undefined` keeps the current expiry; `null` removes it. */
	expiresAt: string | null | undefined;
	allowedIps: string[];
	deniedIps: string[];
}

interface TokenFormProps {
	mode: "create" | "edit";
	token?: ApiTokenInfo;
	pluginScopes: PluginScope[];
	isPending: boolean;
	error: Error | null;
	onSubmit: (values: TokenFormValues) => void;
}

function TokenForm({ mode, token, pluginScopes, isPending, error, onSubmit }: TokenFormProps) {
	const { t } = useLingui();
	const options = mode === "edit" ? EDIT_EXPIRY_OPTIONS : EXPIRY_OPTIONS;
	const [name, setName] = React.useState(token?.name ?? "");
	const [scopes, setScopes] = React.useState<Set<string>>(() => new Set(token?.scopes ?? []));
	const [expiry, setExpiry] = React.useState(mode === "edit" ? "keep" : "30d");
	const [customDate, setCustomDate] = React.useState("");
	const [allowedIps, setAllowedIps] = React.useState((token?.allowedIps ?? []).join("\n"));
	const [deniedIps, setDeniedIps] = React.useState((token?.deniedIps ?? []).join("\n"));

	const selectItems = React.useMemo(
		() => Object.fromEntries(options.map((o) => [o.value, t(o.label)])),
		[options, t],
	);

	const isValid =
		name.trim().length > 0 && scopes.size > 0 && (expiry !== "custom" || customDate !== "");

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (!isValid) return;
		let expiresAt: string | null | undefined;
		if (expiry === "none") expiresAt = mode === "edit" ? null : undefined;
		else if (expiry !== "keep") expiresAt = computeExpiryDate(expiry, customDate);
		onSubmit({
			name: name.trim(),
			scopes: [...scopes],
			expiresAt,
			allowedIps: parseIpList(allowedIps),
			deniedIps: parseIpList(deniedIps),
		});
	};

	return (
		<form onSubmit={handleSubmit} className="grid gap-8">
			{error && (
				<Banner
					variant="error"
					title={t`An error occurred`}
					description={error.message}
					role="alert"
				/>
			)}
			<SettingsSection title={t`Token`}>
				<SettingRow>
					<div className="grid gap-4">
						<Input
							label={t(msg`Token Name`)}
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={t(msg`e.g., CI/CD Pipeline`)}
							required
							autoFocus={mode === "create"}
						/>
						<ExpiryFields
							options={options}
							selectItems={selectItems}
							expiry={expiry}
							onExpiryChange={setExpiry}
							customDate={customDate}
							onCustomDateChange={setCustomDate}
						/>
					</div>
				</SettingRow>
			</SettingsSection>
			<SettingsSection title={t(msg`Scopes`)}>
				<SettingRow>
					<ScopeFields
						selectedScopes={scopes}
						onToggle={(scope) => setScopes((prev) => toggleInSet(prev, scope))}
						pluginScopes={pluginScopes}
					/>
				</SettingRow>
			</SettingsSection>
			<SettingsSection title={t`IP rules`}>
				<SettingRow>
					<IpRuleFields
						allowedIps={allowedIps}
						onAllowedIpsChange={setAllowedIps}
						deniedIps={deniedIps}
						onDeniedIpsChange={setDeniedIps}
					/>
				</SettingRow>
			</SettingsSection>
			<div className="flex flex-wrap gap-2">
				<Button type="submit" disabled={!isValid || isPending}>
					{mode === "create"
						? isPending
							? t(msg`Creating...`)
							: t(msg`Create Token`)
						: isPending
							? t`Saving...`
							: t`Save`}
				</Button>
				<RouterLinkButton to={TOKENS_PATH} variant="ghost">
					{t`Cancel`}
				</RouterLinkButton>
			</div>
		</form>
	);
}

// =============================================================================
// Shared token fields
// =============================================================================

interface ExpiryFieldsProps {
	options: ReadonlyArray<{ value: string; label: MessageDescriptor }>;
	selectItems: Record<string, string>;
	expiry: string;
	onExpiryChange: (value: string) => void;
	customDate: string;
	onCustomDateChange: (value: string) => void;
}

function ExpiryFields({
	options,
	selectItems,
	expiry,
	onExpiryChange,
	customDate,
	onCustomDateChange,
}: ExpiryFieldsProps) {
	const { t } = useLingui();
	return (
		<>
			<Select
				label={t(msg`Expiry`)}
				value={expiry}
				onValueChange={(v) => v !== null && onExpiryChange(v)}
				items={selectItems}
			>
				{options.map((option) => (
					<Select.Option key={option.value} value={option.value}>
						{t(option.label)}
					</Select.Option>
				))}
			</Select>
			{expiry === "custom" && (
				<Input
					type="date"
					label={t`Expires at the end of`}
					value={customDate}
					min={todayInputValue()}
					onChange={(e) => onCustomDateChange(e.target.value)}
					required
				/>
			)}
		</>
	);
}

interface ScopeFieldsProps {
	selectedScopes: ReadonlySet<string>;
	onToggle: (scope: string) => void;
	pluginScopes: Array<{ scope: string; name: string }>;
}

function ScopeFields({ selectedScopes, onToggle, pluginScopes }: ScopeFieldsProps) {
	const { t } = useLingui();
	return (
		<fieldset className="grid gap-2">
			<legend className="sr-only">{t(msg`Scopes`)}</legend>
			<div className="grid gap-3">
				{API_TOKEN_SCOPE_VALUES.map(({ scope, label, description }) => (
					<label key={scope} className="flex cursor-pointer items-start gap-2">
						<Checkbox
							checked={selectedScopes.has(scope)}
							onCheckedChange={() => onToggle(scope)}
							aria-label={t(label)}
						/>
						<div className="min-w-0">
							<div className="text-sm font-medium">{t(label)}</div>
							<div className="text-sm leading-5 text-kumo-subtle">{t(description)}</div>
						</div>
					</label>
				))}
				{pluginScopes.map((plugin) => (
					<label key={plugin.scope} className="flex cursor-pointer items-start gap-2">
						<Checkbox
							checked={selectedScopes.has(plugin.scope)}
							onCheckedChange={() => onToggle(plugin.scope)}
							aria-label={t`Plugin tools: ${plugin.name}`}
						/>
						<div className="min-w-0">
							<div className="text-sm font-medium">{t`Plugin tools: ${plugin.name}`}</div>
							<div className="text-sm leading-5 text-kumo-subtle">
								{t`Invoke only this plugin's enabled MCP tools`}
							</div>
						</div>
					</label>
				))}
			</div>
		</fieldset>
	);
}

interface IpRuleFieldsProps {
	allowedIps: string;
	onAllowedIpsChange: (value: string) => void;
	deniedIps: string;
	onDeniedIpsChange: (value: string) => void;
}

interface IpSuggestion {
	value: string;
	label: string;
}

function IpSuggestions({
	suggestions,
	current,
	onAdd,
}: {
	suggestions: IpSuggestion[];
	current: string;
	onAdd: (value: string) => void;
}) {
	const { t } = useLingui();
	const present = new Set(parseIpList(current));
	const available = suggestions.filter((suggestion) => !present.has(suggestion.value));
	if (available.length === 0) return null;
	return (
		<div className="flex flex-wrap items-center gap-2 text-sm">
			<span className="text-kumo-subtle">{t`Your IP:`}</span>
			{available.map((suggestion) => (
				<Button
					key={suggestion.value}
					type="button"
					variant="secondary"
					size="sm"
					icon={<Plus />}
					onClick={() => onAdd(suggestion.value)}
					aria-label={t`Add ${suggestion.value}`}
				>
					<span dir="ltr" className="font-mono">
						{suggestion.value}
					</span>
					<span className="text-kumo-subtle">{suggestion.label}</span>
				</Button>
			))}
		</div>
	);
}

const TRAILING_WHITESPACE = /\s+$/;

function appendIpRule(text: string, rule: string): string {
	const trimmed = text.replace(TRAILING_WHITESPACE, "");
	return trimmed ? `${trimmed}\n${rule}` : rule;
}

function IpRuleFields({
	allowedIps,
	onAllowedIpsChange,
	deniedIps,
	onDeniedIpsChange,
}: IpRuleFieldsProps) {
	const { t } = useLingui();
	const [focused, setFocused] = React.useState<"allowed" | "denied" | null>(null);
	const { data: clientIps } = useQuery({
		queryKey: ["api-tokens", "client-ip-suggestions"],
		queryFn: fetchClientIpSuggestions,
		enabled: focused !== null,
		staleTime: Number.POSITIVE_INFINITY,
		retry: false,
	});

	const suggestions = React.useMemo<IpSuggestion[]>(() => {
		if (!clientIps) return [];
		const result: IpSuggestion[] = [];
		const add = (value: string | null, label: string) => {
			if (value && !result.some((item) => item.value === value)) result.push({ value, label });
		};
		for (const ip of [clientIps.ipv4, clientIps.site]) {
			if (ip && !ip.includes(":")) add(ip, t`IPv4`);
		}
		for (const ip of [clientIps.ipv6, clientIps.site]) {
			if (ip && ip.includes(":")) {
				add(ip, t`IPv6`);
				add(ipv6Network64(ip), t`IPv6 network`);
			}
		}
		return result;
	}, [clientIps, t]);

	return (
		<div className="grid gap-3">
			<InputArea
				dir="ltr"
				className="w-full font-mono"
				label={t`Allowed IPs (optional)`}
				description={t`One IP address or CIDR range per line. When set, only these addresses can use the token.`}
				rows={3}
				value={allowedIps}
				onFocus={() => setFocused("allowed")}
				onChange={(e) => onAllowedIpsChange(e.target.value)}
				placeholder="203.0.113.7&#10;2001:db8::/32"
			/>
			{focused === "allowed" && (
				<IpSuggestions
					suggestions={suggestions}
					current={allowedIps}
					onAdd={(rule) => onAllowedIpsChange(appendIpRule(allowedIps, rule))}
				/>
			)}
			<InputArea
				dir="ltr"
				className="w-full font-mono"
				label={t`Blocked IPs (optional)`}
				description={t`One IP address or CIDR range per line. Blocked addresses are refused even when allowed.`}
				rows={3}
				value={deniedIps}
				onFocus={() => setFocused("denied")}
				onChange={(e) => onDeniedIpsChange(e.target.value)}
				placeholder="10.0.0.0/8"
			/>
			{focused === "denied" && (
				<IpSuggestions
					suggestions={suggestions}
					current={deniedIps}
					onAdd={(rule) => onDeniedIpsChange(appendIpRule(deniedIps, rule))}
				/>
			)}
			<p className="text-sm leading-5 text-kumo-subtle">
				{t`With IP rules, a request is refused when the site cannot determine the client IP. On Node.js, configure trustedProxyHeaders.`}
			</p>
		</div>
	);
}

// =============================================================================
// Edit token dialog
