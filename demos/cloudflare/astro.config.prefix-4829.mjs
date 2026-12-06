// @ts-check
// Local-only variant for the route prefix prototype. Bindings stay in
// Miniflare (remoteBindings: false); Access auth, media providers, AI Search,
// sandboxed plugins and the marketplace are left out because they need a
// Cloudflare account. Auth falls back to passkeys with the dev bypass.
import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import { d1, r2 } from "@emdash-cms/cloudflare";
import { formsPlugin } from "@emdash-cms/plugin-forms";
import { defineConfig, fontProviders } from "astro/config";
import emdash from "emdash/astro";

export default defineConfig({
	base: "/blog",
	output: "server",
	adapter: cloudflare({
		configPath: "./wrangler.prefix-4829.jsonc",
		remoteBindings: false,
	}),
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	integrations: [
		react(),
		emdash({
			database: d1({ binding: "DB" }),
			storage: r2({ binding: "MEDIA" }),
			routePrefix: "/cms",
			coEditing: true,
			plugins: [formsPlugin()],
		}),
	],
	fonts: [
		{
			provider: fontProviders.google(),
			name: "Inter",
			cssVariable: "--font-body",
			weights: [400, 500, 600, 700],
			fallbacks: ["sans-serif"],
		},
		{
			provider: fontProviders.google(),
			name: "JetBrains Mono",
			cssVariable: "--font-mono",
			weights: [400, 500],
			fallbacks: ["monospace"],
		},
	],
	devToolbar: { enabled: false },
});
