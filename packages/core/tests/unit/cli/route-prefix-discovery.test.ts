import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { runCommand } from "citty";
import { consola } from "consola";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loginCommand } from "../../../src/cli/commands/login.js";
import { EmDashClient, resolveApiBase } from "../../../src/client/index.js";

const servers: Server[] = [];

async function serve(
	handler: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<{ origin: string; paths: string[] }> {
	const paths: string[] = [];
	const server = createServer((req, res) => {
		paths.push(req.url ?? "");
		handler(req, res);
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	servers.push(server);
	return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, paths };
}

function json(res: ServerResponse, body: unknown): void {
	res.writeHead(200, { "Content-Type": "application/json" });
	res.end(JSON.stringify(body));
}

function notFound(res: ServerResponse): void {
	res.writeHead(404);
	res.end();
}

afterEach(async () => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	await Promise.all(
		servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
	);
});

describe("resolveApiBase()", () => {
	it("defaults to the /_emdash namespace under the given URL", () => {
		expect(resolveApiBase("https://example.com")).toBe("https://example.com/_emdash/api");
		expect(resolveApiBase("https://example.com/blog/")).toBe(
			"https://example.com/blog/_emdash/api",
		);
	});

	it("resolves a discovered path against the site origin", () => {
		expect(resolveApiBase("https://example.com/blog/cms", "/blog/cms/api")).toBe(
			"https://example.com/blog/cms/api",
		);
	});
});

describe("emdash login discovery", () => {
	it("keeps Astro's base in the default discovery URL", async () => {
		const site = await serve((req, res) =>
			req.url === "/blog/_emdash/.well-known/auth"
				? json(res, { instance: { name: "Blog" }, auth: { methods: {} } })
				: notFound(res),
		);
		vi.spyOn(consola, "info").mockImplementation(() => {});
		const success = vi.spyOn(consola, "success").mockImplementation(() => {});

		await runCommand(loginCommand, { rawArgs: ["--url", `${site.origin}/blog`] });

		expect(site.paths[0]).toBe("/blog/_emdash/.well-known/auth");
		expect(success).toHaveBeenCalledWith("Connected to Blog");
	});

	it("finds an instance whose URL already includes the route prefix", async () => {
		const site = await serve((req, res) =>
			req.url === "/blog/cms/.well-known/auth"
				? json(res, {
						instance: { name: "Prefixed", api_base: "/blog/cms/api" },
						auth: { methods: {} },
					})
				: notFound(res),
		);
		vi.spyOn(consola, "info").mockImplementation(() => {});
		const success = vi.spyOn(consola, "success").mockImplementation(() => {});

		await runCommand(loginCommand, { rawArgs: ["--url", `${site.origin}/blog/cms`] });

		expect(site.paths).toEqual([
			"/blog/cms/_emdash/.well-known/auth",
			"/blog/cms/.well-known/auth",
		]);
		expect(success).toHaveBeenCalledWith("Connected to Prefixed");
	});
});

describe("EmDashClient apiBase", () => {
	it("sends API requests to the configured API root", async () => {
		const site = await serve((req, res) =>
			req.url === "/blog/cms/api/schema/collections"
				? json(res, { data: { items: [] } })
				: notFound(res),
		);
		const client = new EmDashClient({
			baseUrl: `${site.origin}/blog/cms`,
			apiBase: "/blog/cms/api",
			token: "ec_pat_test",
		});

		await expect(client.collections()).resolves.toEqual([]);
		expect(site.paths).toEqual(["/blog/cms/api/schema/collections"]);
	});
});
