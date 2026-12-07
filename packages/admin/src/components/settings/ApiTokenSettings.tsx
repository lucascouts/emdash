/**
 * API Tokens settings page
 *
 * Lists Personal Access Tokens and rolls or revokes them. Creating and editing
 * a token happen on their own page (`ApiTokenEditor.tsx`).
 */

import { Banner, Button, Loader, Select, Tooltip } from "@cloudflare/kumo";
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
	rollApiToken,
	revokeApiToken,
	API_TOKEN_SCOPES,
	type ApiTokenCreateResult,
	type ApiTokenInfo,
	type ApiTokenScopeValue,
} from "../../lib/api/api-tokens.js";
import { parseTimestamp } from "../../lib/utils.js";
import { ConfirmDialog } from "../ConfirmDialog.js";
import { RouterLinkButton } from "../RouterLinkButton.js";
import { SettingRow, SettingsFrame, SettingsSection } from "./SettingsLayout.js";

// =============================================================================
// Expiry options
// =============================================================================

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

// =============================================================================
// Main component
// =============================================================================

export function ApiTokenSettings() {
	const { t, i18n } = useLingui();
	const queryClient = useQueryClient();
	const [rolled, setRolled] = React.useState<ApiTokenCreateResult | null>(null);
	const [rollToken, setRollToken] = React.useState<ApiTokenInfo | null>(null);
	const [rollGrace, setRollGrace] = React.useState("0");
	const [revokeConfirmId, setRevokeConfirmId] = React.useState<string | null>(null);

	const {
		data: tokens,
		isLoading,
		error: loadError,
	} = useQuery({
		queryKey: ["api-tokens"],
		queryFn: fetchApiTokens,
	});

	const rollMutation = useMutation({
		mutationFn: ({ id, gracePeriodSeconds }: { id: string; gracePeriodSeconds: number }) =>
			rollApiToken(id, gracePeriodSeconds),
		onSuccess: (result) => {
			setRolled(result);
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
				{rolled && (
					<SettingsSection title={t`Token rolled`}>
						<TokenSecretPanel
							key={rolled.token}
							result={rolled}
							heading={t`Token rolled: ${rolled.info.name}`}
							onDismiss={() => setRolled(null)}
						/>
					</SettingsSection>
				)}

				<SettingsSection
					title={t`API Tokens`}
					actions={
						<RouterLinkButton to="/settings/api-tokens/new" icon={<Plus />}>
							{t(msg`Create Token`)}
						</RouterLinkButton>
					}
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
										<RouterLinkButton
											to="/settings/api-tokens/$id"
											params={{ id: token.id }}
											variant="ghost"
											size="sm"
											icon={<PencilSimple />}
											aria-label={t`Edit token ${token.name}`}
										>
											{t`Edit`}
										</RouterLinkButton>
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
		</SettingsFrame>
	);
}

// =============================================================================
// One-time secret
// =============================================================================

interface TokenSecretPanelProps {
	result: ApiTokenCreateResult;
	heading: string;
	onDismiss?: () => void;
}

/** Shows a token's raw secret, hidden until revealed. The secret is never shown again. */
export function TokenSecretPanel({ result, heading, onDismiss }: TokenSecretPanelProps) {
	const { t } = useLingui();
	const [tokenVisible, setTokenVisible] = React.useState(false);
	const [copied, setCopied] = React.useState(false);
	const copyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	React.useEffect(() => {
		return () => {
			if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
		};
	}, []);

	const handleCopyToken = async () => {
		try {
			await navigator.clipboard.writeText(result.token);
			setCopied(true);
			copyTimeoutRef.current = setTimeout(setCopied, 2000, false);
		} catch {
			// Clipboard API can fail in insecure contexts or when denied
		}
	};

	return (
		<SettingRow className="bg-kumo-success-tint">
			<div className="grid gap-4">
				<div className="flex items-start gap-3">
					<span className="flex h-5 shrink-0 items-center text-kumo-success" aria-hidden="true">
						<Key className="h-5 w-5" />
					</span>
					<div className="min-w-0 flex-1">
						<p className="text-sm font-medium text-kumo-success">{heading}</p>
						<p className="mt-0.5 text-sm leading-5 text-kumo-subtle">
							{t`Copy this token now — it won't be shown again.`}
						</p>
					</div>
					{onDismiss && (
						<Button variant="ghost" size="sm" className="shrink-0" onClick={onDismiss}>
							{t`Dismiss`}
						</Button>
					)}
				</div>
				<div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:ps-8">
					<code
						dir="ltr"
						className="flex min-h-10 min-w-0 flex-1 select-all items-center overflow-hidden break-all rounded border border-kumo-line bg-kumo-base px-3 py-2 font-mono text-[0.9em] leading-5"
					>
						{tokenVisible ? result.token : "••••••••••••••••••••••••••••"}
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
	);
}
