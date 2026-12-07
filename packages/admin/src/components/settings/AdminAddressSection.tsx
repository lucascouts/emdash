import { Trans, useLingui } from "@lingui/react/macro";

import { ADMIN_BASEPATH } from "../../lib/route-base.js";
import { SettingRow, SettingsSection } from "./SettingsLayout.js";

/** Where the admin is served, and where that is configured. Read-only: it is fixed at build time. */
export function AdminAddressSection() {
	const { t } = useLingui();
	const address = `${window.location.origin}${ADMIN_BASEPATH}`;
	return (
		<SettingsSection title={t`Admin address`}>
			<SettingRow>
				<div className="grid gap-2 text-sm leading-5">
					<code
						dir="ltr"
						className="w-fit max-w-full break-all rounded bg-kumo-tint px-2 py-1 font-mono"
					>
						{address}
					</code>
					<p className="text-kumo-subtle">
						<Trans>
							To change it, set <code dir="ltr">adminPath</code> (and{" "}
							<code dir="ltr">routePrefix</code>) in the <code dir="ltr">emdash()</code> integration
							in <code dir="ltr">astro.config</code>, then deploy. Update anything that protects the
							admin by path, such as Cloudflare Access, at the same time.
						</Trans>
					</p>
				</div>
			</SettingRow>
		</SettingsSection>
	);
}
