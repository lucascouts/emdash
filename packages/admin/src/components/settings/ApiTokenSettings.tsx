/**
 * API Tokens settings page
 *
 * Allows admins to list, create, edit, roll, and revoke Personal Access Tokens.
 */

import {
	Banner,
	Button,
	Checkbox,
	Input,
	InputArea,
	Loader,
	Select,
	Tooltip,
} from "@cloudflare/kumo";
import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import {
	ArrowsClockwise,
	Copy,
	Eye,
	EyeSlash,
	Key,
	PencilSimple,
	Plus,
	Trash,
} from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import {
	fetchApiTokens,
	createApiToken,
	updateApiToken,
	rollApiToken,
	fetchClientIpSuggestions,
	revokeApiToken,
	API_TOKEN_SCOPES,
	type ApiTokenCreateResult,
	type ApiTokenInfo,
	type ApiTokenScopeValue,
	type UpdateApiTokenInput,
} from "../../lib/api/api-tokens.js";
import { fetchPlugins } from "../../lib/api/plugins.js";
import { parseTimestamp } from "../../lib/utils.js";
import { ConfirmDialog } from "../ConfirmDialog.js";
import { SettingRow, SettingsFrame, SettingsSection } from "./SettingsLayout.js";

// =============================================================================
// Expiry options
// =============================================================================

const EXPIRY_OPTIONS = [
	{ value: "none", label: msg`No expiry` },
	{ value: "7d", label: msg`7 days` },
	{ value: "30d", label: msg`30 days` },
	{ value: "90d", label: msg`90 days` },
	{ value: "365d", label: msg`1 year` },
	{ value: "custom", label: msg`Custom date` },
] as const;

const EDIT_EXPIRY_OPTIONS = [{ value: "keep", label: msg`Keep current expiry` }, ...EXPIRY_OPTIONS];

const ROLL_GRACE_OPTIONS = [
	{ value: "0", label: msg`Immediately` },
	{ value: "3600", label: msg`In 1 hour` },
	{ value: "86400", label: msg`In 24 hours` },
	{ value: "604800", label: msg`In 7 days` },
] as const;

export const API_TOKEN_SCOPE_VALUES: {
	scope: ApiTokenScopeValue;
	label: MessageDescriptor;
	description: MessageDescriptor;
}[] = [
	{
		scope: API_TOKEN_SCOPES.ContentRead,
		label: msg`Content Read`,
		description: msg`Read content entries`,
	},
	{
		scope: API_TOKEN_SCOPES.ContentWrite,
		label: msg`Content Write`,
		description: msg`Create, update, delete content`,
	},
	{
		scope: API_TOKEN_SCOPES.MediaRead,
		label: msg`Media Read`,
		description: msg`Read media files`,
	},
	{
		scope: API_TOKEN_SCOPES.MediaWrite,
		label: msg`Media Write`,
		description: msg`Upload and delete media`,
	},
	{
		scope: API_TOKEN_SCOPES.SchemaRead,
		label: msg`Schema Read`,
		description: msg`Read collection schemas`,
	},
	{
		scope: API_TOKEN_SCOPES.SchemaWrite,
		label: msg`Schema Write`,
		description: msg`Modify collection schemas`,
	},
	{
		scope: API_TOKEN_SCOPES.TaxonomiesManage,
		label: msg`Taxonomies Manage`,
		description: msg`Create, update, and delete taxonomy terms`,
	},
	{
		scope: API_TOKEN_SCOPES.MenusManage,
		label: msg`Menus Manage`,
		description: msg`Create, update, and delete navigation menus`,
	},
	{
		scope: API_TOKEN_SCOPES.SettingsRead,
		label: msg`Settings Read`,
		description: msg`Read site settings`,
	},
	{
		scope: API_TOKEN_SCOPES.SettingsManage,
		label: msg`Settings Manage`,
		description: msg`Update site settings`,
	},
	{
		scope: API_TOKEN_SCOPES.McpTools,
		label: msg`Plugin MCP Tools`,
		description: msg`Invoke MCP tools from all enabled plugins`,
	},
	{
		scope: API_TOKEN_SCOPES.TransferExport,
		label: msg`Site Export`,
		description: msg`Download a copy of the entire site, including drafts, media, settings, and author emails. Admin includes this; choose it instead of Admin to give an agent narrower access.`,
	},
	{
		scope: API_TOKEN_SCOPES.TransferAnalyze,
		label: msg`Site Import Analysis`,
		description: msg`Upload site packages and check whether they can be imported. Admin includes this; choose it instead of Admin to give an agent narrower access.`,
	},
	{
		scope: API_TOKEN_SCOPES.TransferExecute,
		label: msg`Site Import`,
		description: msg`Import a site package into this site while it is empty, overwriting its initial setup. Admin includes this; choose it instead of Admin to give an agent narrower access.`,
	},
	{
		scope: API_TOKEN_SCOPES.Admin,
		label: msg`Admin`,
		description: msg`Full admin access`,
	},
];

/** Wire scopes shown on the create-token form (contract-tested vs `API_TOKEN_SCOPES` and `@emdash-cms/auth`). */
export const API_TOKEN_SCOPE_FORM_SCOPES: readonly ApiTokenScopeValue[] =
	API_TOKEN_SCOPE_VALUES.map((row) => row.scope);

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
// Main component
// =============================================================================

export function ApiTokenSettings() {
	const { t, i18n } = useLingui();
	const queryClient = useQueryClient();
	const [showCreateForm, setShowCreateForm] = React.useState(false);
	const [newToken, setNewToken] = React.useState<ApiTokenCreateResult | null>(null);
	const [newTokenRolled, setNewTokenRolled] = React.useState(false);
	const [editToken, setEditToken] = React.useState<ApiTokenInfo | null>(null);
	const [rollToken, setRollToken] = React.useState<ApiTokenInfo | null>(null);
	const [rollGrace, setRollGrace] = React.useState("0");
	const [tokenVisible, setTokenVisible] = React.useState(false);
	const [copied, setCopied] = React.useState(false);
	const [revokeConfirmId, setRevokeConfirmId] = React.useState<string | null>(null);

	const {
		data: tokens,
		isLoading,
		error: loadError,
	} = useQuery({
		queryKey: ["api-tokens"],
		queryFn: fetchApiTokens,
	});
	const { data: plugins = [] } = useQuery({
		queryKey: ["plugins"],
		queryFn: fetchPlugins,
	});
	const pluginScopes = React.useMemo(
		() =>
			plugins
				.filter((plugin) => (plugin.mcpTools?.length ?? 0) > 0)
				.map((plugin) => ({ scope: `mcp:tools:${plugin.id}`, name: plugin.name })),
		[plugins],
	);

	const createMutation = useMutation({
		mutationFn: createApiToken,
		onSuccess: (result) => {
			setNewToken(result);
			setNewTokenRolled(false);
			setShowCreateForm(false);
			setTokenVisible(false);
			setCopied(false);
			void queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
		},
	});

	const updateMutation = useMutation({
		mutationFn: ({ id, input }: { id: string; input: UpdateApiTokenInput }) =>
			updateApiToken(id, input),
		onSuccess: () => {
			setEditToken(null);
			void queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
		},
	});

	const rollMutation = useMutation({
		mutationFn: ({ id, gracePeriodSeconds }: { id: string; gracePeriodSeconds: number }) =>
			rollApiToken(id, gracePeriodSeconds),
		onSuccess: (result) => {
			setNewToken(result);
			setNewTokenRolled(true);
			setTokenVisible(false);
			setCopied(false);
			setRollToken(null);
			void queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
		},
	});

	const revokeMutation = useMutation({
		mutationFn: revokeApiToken,
		onSuccess: () => {
			setRevokeConfirmId(null);
			void queryClient.invalidateQueries({ queryKey: ["api-tokens"] });
		},
	});

	const copyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	React.useEffect(() => {
		return () => {
			if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
		};
	}, []);

	const handleCopyToken = async () => {
		if (!newToken) return;
		try {
			await navigator.clipboard.writeText(newToken.token);
			setCopied(true);
			copyTimeoutRef.current = setTimeout(setCopied, 2000, false);
		} catch {
			// Clipboard API can fail in insecure contexts or when denied
		}
	};

	const expirySelectItems = React.useMemo(
		() => Object.fromEntries(EXPIRY_OPTIONS.map((o) => [o.value, t(o.label)])),
		[t],
	);
	const editExpirySelectItems = React.useMemo(
		() => Object.fromEntries(EDIT_EXPIRY_OPTIONS.map((o) => [o.value, t(o.label)])),
		[t],
	);
	const rollGraceSelectItems = React.useMemo(
		() => Object.fromEntries(ROLL_GRACE_OPTIONS.map((o) => [o.value, t(o.label)])),
		[t],
	);
	const tokenToRevoke = tokens?.find((token) => token.id === revokeConfirmId);
	const revokeDescription = tokenToRevoke ? (
		<>
			{t(msg`Revoke token`)}: {tokenToRevoke.name}
		</>
	) : (
		t(msg`Revoke token`)
	);
	const title = t`API Tokens`;
	const description = t`Create personal access tokens for programmatic API access`;

	if (isLoading) {
		return (
			<SettingsFrame title={title} description={description}>
				<div
					className="flex items-center gap-2 rounded-xl border border-kumo-line bg-kumo-base px-4 py-4 text-sm text-kumo-subtle"
					role="status"
				>
					<Loader size="sm" />
					<span>{t`Loading...`}</span>
				</div>
			</SettingsFrame>
		);
	}

	if (loadError && tokens === undefined) {
		return (
			<SettingsFrame title={title} description={description}>
				<Banner
					variant="error"
					title={t`An error occurred`}
					description={loadError instanceof Error ? loadError.message : t`An error occurred`}
					role="alert"
				/>
			</SettingsFrame>
		);
	}

	return (
		<SettingsFrame title={title} description={description}>
			<div className="grid gap-8">
				<SettingsSection
					title={t(msg`Create New Token`)}
					description={t`Create personal access tokens for programmatic API access`}
					actions={
						showCreateForm ? (
							<Button variant="ghost" size="sm" onClick={() => setShowCreateForm(false)}>
								{t`Cancel`}
							</Button>
						) : (
							<Button icon={<Plus />} onClick={() => setShowCreateForm(true)}>
								{t(msg`Create Token`)}
							</Button>
						)
					}
				>
					{newToken && (
						<SettingRow className="bg-kumo-success-tint">
							<div className="grid gap-4">
								<div className="flex items-start gap-3">
									<span
										className="flex h-5 shrink-0 items-center text-kumo-success"
										aria-hidden="true"
									>
										<Key className="h-5 w-5" />
									</span>
									<div className="min-w-0 flex-1">
										<p className="text-sm font-medium text-kumo-success">
											{newTokenRolled
												? t`Token rolled: ${newToken.info.name}`
												: t`Token created: ${newToken.info.name}`}
										</p>
										<p className="mt-0.5 text-sm leading-5 text-kumo-subtle">
											{t`Copy this token now — it won't be shown again.`}
										</p>
									</div>
									<Button
										variant="ghost"
										size="sm"
										className="shrink-0"
										onClick={() => setNewToken(null)}
									>
										{t`Dismiss`}
									</Button>
								</div>
								<div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:ps-8">
									<code
										dir="ltr"
										className="flex min-h-10 min-w-0 flex-1 select-all items-center overflow-hidden break-all rounded border border-kumo-line bg-kumo-base px-3 py-2 font-mono text-[0.9em] leading-5"
									>
										{tokenVisible ? newToken.token : "••••••••••••••••••••••••••••"}
									</code>
									<div className="flex shrink-0 items-center gap-1 self-end sm:self-auto">
										<Tooltip
											content={tokenVisible ? t`Hide token` : t`Show token`}
											render={
												<Button
													variant="ghost"
													shape="square"
													size="sm"
													onClick={() => setTokenVisible(!tokenVisible)}
													aria-label={tokenVisible ? t`Hide token` : t`Show token`}
													icon={tokenVisible ? <EyeSlash /> : <Eye />}
												/>
											}
										/>
										<Tooltip
											content={t`Copy token`}
											render={
												<Button
													variant="ghost"
													shape="square"
													size="sm"
													onClick={handleCopyToken}
													aria-label={t`Copy token`}
													icon={<Copy />}
												/>
											}
										/>
									</div>
								</div>
								{copied && (
									<p className="text-sm text-kumo-success sm:ps-8" role="status">
										{t`Copied to clipboard`}
									</p>
								)}
							</div>
						</SettingRow>
					)}
					{showCreateForm ? (
						<SettingRow>
							<CreateTokenForm
								expirySelectItems={expirySelectItems}
								isCreating={createMutation.isPending}
								error={createMutation.error?.message ?? null}
								pluginScopes={pluginScopes}
								onSubmit={(input) => createMutation.mutate(input)}
							/>
						</SettingRow>
					) : (
						!newToken && (
							<SettingRow className="text-sm leading-5 text-kumo-subtle">
								{t`Create personal access tokens for programmatic API access`}
							</SettingRow>
						)
					)}
				</SettingsSection>

				<SettingsSection
					title={t`API Tokens`}
					contentClassName={
						tokens && tokens.length > 0 ? undefined : "border-2 border-dashed border-kumo-subtle/60"
					}
				>
					{tokens && tokens.length > 0 ? (
						tokens.map((token) => (
							<SettingRow key={token.id}>
								<div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
									<div className="min-w-0 flex-1">
										<div className="flex min-w-0 flex-wrap items-center gap-2">
											<span className="truncate text-sm font-medium">{token.name}</span>
											<code
												dir="ltr"
												className="rounded bg-kumo-tint px-1.5 py-0.5 font-mono text-[0.9em] text-kumo-subtle"
											>
												{token.prefix}...
											</code>
										</div>
										<dl className="mt-2 grid gap-1 text-sm leading-5">
											<div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:gap-2">
												<dt className="shrink-0 font-medium">{t(msg`Scopes`)}</dt>
												<dd className="min-w-0 break-words text-kumo-subtle">
													{token.scopes.join(", ")}
												</dd>
											</div>
											<div className="flex flex-wrap gap-x-4 gap-y-1 text-kumo-subtle">
												<div className="flex gap-1.5">
													<dt>{t`Created`}</dt>
													<dd className="tabular-nums">
														{i18n.date(parseTimestamp(token.createdAt), { dateStyle: "medium" })}
													</dd>
												</div>
												{token.expiresAt && (
													<div className="flex gap-1.5">
														<dt>{t(msg`Expiry`)}</dt>
														<dd className="tabular-nums">
															{i18n.date(new Date(token.expiresAt), { dateStyle: "medium" })}
														</dd>
													</div>
												)}
												{token.lastUsedAt && (
													<div className="flex gap-1.5">
														<dt>{t`Last used`}</dt>
														<dd className="tabular-nums">
															{i18n.date(new Date(token.lastUsedAt), { dateStyle: "medium" })}
														</dd>
													</div>
												)}
												{token.previousTokenExpiresAt && (
													<div className="flex gap-1.5">
														<dt>{t`Previous secret valid until`}</dt>
														<dd className="tabular-nums">
															{i18n.date(new Date(token.previousTokenExpiresAt), {
																dateStyle: "medium",
																timeStyle: "short",
															})}
														</dd>
													</div>
												)}
											</div>
											{token.allowedIps && token.allowedIps.length > 0 && (
												<div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:gap-2">
													<dt className="shrink-0 font-medium">{t`Allowed IPs`}</dt>
													<dd dir="ltr" className="min-w-0 break-words font-mono text-kumo-subtle">
														{token.allowedIps.join(", ")}
													</dd>
												</div>
											)}
											{token.deniedIps && token.deniedIps.length > 0 && (
												<div className="flex min-w-0 flex-col gap-0.5 sm:flex-row sm:gap-2">
													<dt className="shrink-0 font-medium">{t`Blocked IPs`}</dt>
													<dd dir="ltr" className="min-w-0 break-words font-mono text-kumo-subtle">
														{token.deniedIps.join(", ")}
													</dd>
												</div>
											)}
										</dl>
									</div>
									<div className="flex shrink-0 flex-wrap justify-end gap-1">
										<Button
											variant="ghost"
											size="sm"
											icon={<PencilSimple />}
											onClick={() => {
												updateMutation.reset();
												setEditToken(token);
											}}
											aria-label={t`Edit token ${token.name}`}
										>
											{t`Edit`}
										</Button>
										<Button
											variant="ghost"
											size="sm"
											icon={<ArrowsClockwise />}
											onClick={() => {
												rollMutation.reset();
												setRollGrace("0");
												setRollToken(token);
											}}
											aria-label={t`Roll token ${token.name}`}
										>
											{t`Roll`}
										</Button>
										<Button
											variant="ghost"
											size="sm"
											icon={<Trash />}
											className="text-kumo-danger"
											onClick={() => {
												revokeMutation.reset();
												setRevokeConfirmId(token.id);
											}}
											aria-label={t`Revoke token ${token.name}`}
										>
											{t(msg`Revoke token`)}
										</Button>
									</div>
								</div>
							</SettingRow>
						))
					) : (
						<SettingRow className="py-8 text-center text-sm text-kumo-subtle">
							{t`No API tokens yet. Create one to get started.`}
						</SettingRow>
					)}
				</SettingsSection>
			</div>

			<ConfirmDialog
				open={revokeConfirmId !== null}
				onClose={() => {
					setRevokeConfirmId(null);
					revokeMutation.reset();
				}}
				title={t(msg`Revoke?`)}
				description={revokeDescription}
				confirmLabel={t(msg`Confirm`)}
				pendingLabel={t(msg`Revoking...`)}
				isPending={revokeMutation.isPending}
				error={revokeMutation.error}
				onConfirm={() => revokeConfirmId && revokeMutation.mutate(revokeConfirmId)}
			/>

			<ConfirmDialog
				open={rollToken !== null}
				onClose={() => {
					setRollToken(null);
					rollMutation.reset();
				}}
				title={t`Roll token?`}
				description={
					rollToken
						? t`A new secret replaces the current one for ${rollToken.name}. Name, scopes, expiry, and IP rules stay the same.`
						: ""
				}
				confirmLabel={t`Roll token`}
				pendingLabel={t`Rolling...`}
				variant="primary"
				isPending={rollMutation.isPending}
				error={rollMutation.error}
				onConfirm={() =>
					rollToken &&
					rollMutation.mutate({ id: rollToken.id, gracePeriodSeconds: Number(rollGrace) })
				}
			>
				<Select
					label={t`Current secret stops working`}
					value={rollGrace}
					onValueChange={(v) => v !== null && setRollGrace(v)}
					items={rollGraceSelectItems}
				>
					{ROLL_GRACE_OPTIONS.map((option) => (
						<Select.Option key={option.value} value={option.value}>
							{t(option.label)}
						</Select.Option>
					))}
				</Select>
			</ConfirmDialog>

			{editToken && (
				<EditTokenDialog
					key={editToken.id}
					token={editToken}
					pluginScopes={pluginScopes}
					expirySelectItems={editExpirySelectItems}
					isPending={updateMutation.isPending}
					error={updateMutation.error}
					onClose={() => {
						setEditToken(null);
						updateMutation.reset();
					}}
					onSubmit={(input) => updateMutation.mutate({ id: editToken.id, input })}
				/>
			)}
		</SettingsFrame>
	);
}

// =============================================================================
// Create token form
// =============================================================================

interface CreateTokenFormProps {
	expirySelectItems: Record<string, string>;
	isCreating: boolean;
	error: string | null;
	pluginScopes: Array<{ scope: string; name: string }>;
	onSubmit: (input: {
		name: string;
		scopes: string[];
		expiresAt?: string;
		allowedIps?: string[];
		deniedIps?: string[];
	}) => void;
}

function CreateTokenForm({
	expirySelectItems,
	isCreating,
	error,
	pluginScopes,
	onSubmit,
}: CreateTokenFormProps) {
	const { t } = useLingui();
	const [name, setName] = React.useState("");
	const [selectedScopes, setSelectedScopes] = React.useState<Set<string>>(new Set());
	const [expiry, setExpiry] = React.useState("30d");
	const [customDate, setCustomDate] = React.useState("");
	const [allowedIps, setAllowedIps] = React.useState("");
	const [deniedIps, setDeniedIps] = React.useState("");

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		onSubmit({
			name: name.trim(),
			scopes: [...selectedScopes],
			expiresAt: computeExpiryDate(expiry, customDate),
			allowedIps: parseIpList(allowedIps),
			deniedIps: parseIpList(deniedIps),
		});
	};

	const isValid =
		name.trim().length > 0 && selectedScopes.size > 0 && (expiry !== "custom" || customDate !== "");

	return (
		<div className="grid gap-4">
			{error && (
				<Banner variant="error" title={t`An error occurred`} description={error} role="alert" />
			)}

			<form onSubmit={handleSubmit} className="grid gap-4">
				<Input
					label={t(msg`Token Name`)}
					value={name}
					onChange={(e) => setName(e.target.value)}
					placeholder={t(msg`e.g., CI/CD Pipeline`)}
					required
					autoFocus
				/>

				<ScopeFields
					selectedScopes={selectedScopes}
					onToggle={(scope) => setSelectedScopes((prev) => toggleInSet(prev, scope))}
					pluginScopes={pluginScopes}
				/>

				<ExpiryFields
					options={EXPIRY_OPTIONS}
					selectItems={expirySelectItems}
					expiry={expiry}
					onExpiryChange={setExpiry}
					customDate={customDate}
					onCustomDateChange={setCustomDate}
				/>

				<IpRuleFields
					allowedIps={allowedIps}
					onAllowedIpsChange={setAllowedIps}
					deniedIps={deniedIps}
					onDeniedIpsChange={setDeniedIps}
				/>

				<div className="flex flex-wrap gap-2 pt-2">
					<Button type="submit" disabled={!isValid || isCreating}>
						{isCreating ? t(msg`Creating...`) : t(msg`Create Token`)}
					</Button>
				</div>
			</form>
		</div>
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
		<div className="grid gap-2">
			<div className="text-sm font-medium">{t(msg`Scopes`)}</div>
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
		</div>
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
// =============================================================================

interface EditTokenDialogProps {
	token: ApiTokenInfo;
	pluginScopes: Array<{ scope: string; name: string }>;
	expirySelectItems: Record<string, string>;
	isPending: boolean;
	error: unknown;
	onClose: () => void;
	onSubmit: (input: UpdateApiTokenInput) => void;
}

function EditTokenDialog({
	token,
	pluginScopes,
	expirySelectItems,
	isPending,
	error,
	onClose,
	onSubmit,
}: EditTokenDialogProps) {
	const { t } = useLingui();
	const [name, setName] = React.useState(token.name);
	const [scopes, setScopes] = React.useState<Set<string>>(() => new Set(token.scopes));
	const [expiry, setExpiry] = React.useState("keep");
	const [customDate, setCustomDate] = React.useState("");
	const [allowedIps, setAllowedIps] = React.useState((token.allowedIps ?? []).join("\n"));
	const [deniedIps, setDeniedIps] = React.useState((token.deniedIps ?? []).join("\n"));

	const isValid =
		name.trim().length > 0 && scopes.size > 0 && (expiry !== "custom" || customDate !== "");

	const submit = () => {
		const input: UpdateApiTokenInput = {
			allowedIps: parseIpList(allowedIps),
			deniedIps: parseIpList(deniedIps),
		};
		if (name.trim() !== token.name) input.name = name.trim();
		const scopesChanged =
			scopes.size !== token.scopes.length || token.scopes.some((scope) => !scopes.has(scope));
		if (scopesChanged) input.scopes = [...scopes];
		if (expiry === "none") input.expiresAt = null;
		else if (expiry !== "keep") input.expiresAt = computeExpiryDate(expiry, customDate);
		onSubmit(input);
	};

	return (
		<ConfirmDialog
			open
			onClose={onClose}
			title={t`Edit token`}
			description={token.name}
			confirmLabel={t`Save`}
			pendingLabel={t`Saving...`}
			variant="primary"
			confirmDisabled={!isValid}
			isPending={isPending}
			error={error}
			onConfirm={submit}
		>
			<div className="grid gap-4">
				<Input
					label={t(msg`Token Name`)}
					value={name}
					onChange={(e) => setName(e.target.value)}
					required
				/>
				<ScopeFields
					selectedScopes={scopes}
					onToggle={(scope) => setScopes((prev) => toggleInSet(prev, scope))}
					pluginScopes={pluginScopes}
				/>
				<ExpiryFields
					options={EDIT_EXPIRY_OPTIONS}
					selectItems={expirySelectItems}
					expiry={expiry}
					onExpiryChange={setExpiry}
					customDate={customDate}
					onCustomDateChange={setCustomDate}
				/>
				<IpRuleFields
					allowedIps={allowedIps}
					onAllowedIpsChange={setAllowedIps}
					deniedIps={deniedIps}
					onDeniedIpsChange={setDeniedIps}
				/>
			</div>
		</ConfirmDialog>
	);
}
