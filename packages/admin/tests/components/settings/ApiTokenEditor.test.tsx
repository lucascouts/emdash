import { Toasty } from "@cloudflare/kumo";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";

import type {
	ApiTokenCreateResult,
	ApiTokenInfo,
	CreateApiTokenInput,
	UpdateApiTokenInput,
} from "../../../src/lib/api/api-tokens.js";
import { render } from "../../utils/render.js";

const mockFetchApiTokens = vi.fn<() => Promise<ApiTokenInfo[]>>();
const mockCreateApiToken = vi.fn<(input: CreateApiTokenInput) => Promise<ApiTokenCreateResult>>();
const mockRevokeApiToken = vi.fn<(id: string) => Promise<void>>();
const mockUpdateApiToken =
	vi.fn<(id: string, input: UpdateApiTokenInput) => Promise<ApiTokenInfo>>();
const mockFetchClientIpSuggestions =
	vi.fn<() => Promise<{ site: string | null; ipv4: string | null; ipv6: string | null }>>();
const mockRollApiToken =
	vi.fn<(id: string, gracePeriodSeconds: number) => Promise<ApiTokenCreateResult>>();
const mockFetchPlugins = vi.fn();

const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", async () => {
	const actual = await vi.importActual("@tanstack/react-router");
	return {
		...actual,
		useNavigate: () => mockNavigate,
		Link: ({ children, to, params, ...props }: any) => (
			<a href={params?.id ? to.replace("$id", params.id) : to} {...props}>
				{children}
			</a>
		),
	};
});

vi.mock("../../../src/lib/api/api-tokens.js", async () => {
	const actual = await vi.importActual("../../../src/lib/api/api-tokens.js");
	return {
		...actual,
		fetchApiTokens: () => mockFetchApiTokens(),
		createApiToken: (input: CreateApiTokenInput) => mockCreateApiToken(input),
		revokeApiToken: (id: string) => mockRevokeApiToken(id),
		updateApiToken: (id: string, input: UpdateApiTokenInput) => mockUpdateApiToken(id, input),
		rollApiToken: (id: string, gracePeriodSeconds: number) =>
			mockRollApiToken(id, gracePeriodSeconds),
		fetchClientIpSuggestions: () => mockFetchClientIpSuggestions(),
	};
});

vi.mock("../../../src/lib/api/plugins.js", async () => {
	const actual = await vi.importActual("../../../src/lib/api/plugins.js");
	return {
		...actual,
		fetchPlugins: () => mockFetchPlugins(),
	};
});

const { ApiTokenCreatePage, ApiTokenEditPage } =
	await import("../../../src/components/settings/ApiTokenEditor.js");

const token: ApiTokenInfo = {
	id: "token-1",
	name: "CI token",
	prefix: "emd_abc",
	scopes: ["content:read"],
	userId: "user-1",
	expiresAt: "2027-01-01T00:00:00.000Z",
	lastUsedAt: null,
	createdAt: "2026-01-01T00:00:00.000Z",
};

const createdToken: ApiTokenCreateResult = {
	token: "emd_secret-token-value",
	info: token,
};

function Wrapper({ children }: { children: React.ReactNode }) {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	return (
		<Toasty>
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		</Toasty>
	);
}

async function renderCreatePage() {
	return render(<ApiTokenCreatePage />, { wrapper: Wrapper });
}

async function renderEditPage(id = "token-1") {
	return render(<ApiTokenEditPage tokenId={id} />, { wrapper: Wrapper });
}

beforeEach(() => {
	vi.clearAllMocks();
	mockFetchApiTokens.mockResolvedValue([]);
	mockFetchPlugins.mockResolvedValue([]);
	mockCreateApiToken.mockResolvedValue(createdToken);
	mockRevokeApiToken.mockResolvedValue(undefined);
	mockUpdateApiToken.mockResolvedValue(token);
	mockRollApiToken.mockResolvedValue({ token: "emd_rolled-secret", info: token });
	mockFetchClientIpSuggestions.mockResolvedValue({
		site: "203.0.113.7",
		ipv4: "203.0.113.7",
		ipv6: "2001:db8:1:2:aaaa:bbbb:cccc:dddd",
	});
});

async function chooseOption(
	screen: Awaited<ReturnType<typeof render>>,
	label: string,
	option: string,
) {
	(screen.getByLabelText(label).element() as HTMLButtonElement).click();
	await expect.element(screen.getByRole("option", { name: option })).toBeVisible();
	(screen.getByRole("option", { name: option }).element() as HTMLElement).click();
	await expect.element(screen.getByRole("option", { name: option })).not.toBeInTheDocument();
}

describe("ApiTokenCreatePage", () => {
	it("needs a name and a scope before it can create", async () => {
		const screen = await renderCreatePage();
		await expect.element(screen.getByRole("textbox", { name: "Token Name" })).toBeInTheDocument();
		await expect.element(screen.getByRole("button", { name: "Create Token" })).toBeDisabled();
		await screen.getByRole("textbox", { name: "Token Name" }).fill("CI token");
		await expect.element(screen.getByRole("button", { name: "Create Token" })).toBeDisabled();
		await userEvent.click(screen.getByRole("checkbox", { name: /Content Read/ }));
		await expect.element(screen.getByRole("button", { name: "Create Token" })).toBeEnabled();
	});

	it("creates a token and shows its secret once, on the same page", async () => {
		const clipboardWrite = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
		const screen = await renderCreatePage();
		await screen.getByRole("textbox", { name: "Token Name" }).fill(" CI token ");
		await userEvent.click(screen.getByRole("checkbox", { name: /Content Read/ }));
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));

		await vi.waitFor(() => {
			expect(mockCreateApiToken).toHaveBeenCalledWith(
				expect.objectContaining({
					name: "CI token",
					scopes: ["content:read"],
					expiresAt: expect.any(String),
				}),
			);
		});
		await expect.element(screen.getByText("Token created: CI token")).toBeInTheDocument();
		expect(screen.getByRole("textbox", { name: "Token Name" }).query()).toBeNull();
		expect(screen.getByText("emd_secret-token-value").query()).toBeNull();

		await userEvent.click(screen.getByRole("button", { name: "Show token" }));
		await expect.element(screen.getByText("emd_secret-token-value")).toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Copy token" }));
		expect(clipboardWrite).toHaveBeenCalledWith("emd_secret-token-value");
		await expect.element(screen.getByText("Copied to clipboard")).toBeInTheDocument();
		await expect
			.element(screen.getByRole("link", { name: "Back to API tokens" }))
			.toHaveAttribute("href", "/settings/api-tokens");
		expect(mockNavigate).not.toHaveBeenCalled();
		clipboardWrite.mockRestore();
	});

	it("keeps the secret visible when the creation fails to refresh the list", async () => {
		mockFetchApiTokens.mockRejectedValue(new Error("Token list refetch failed"));
		const screen = await renderCreatePage();
		await screen.getByRole("textbox", { name: "Token Name" }).fill("CI token");
		await userEvent.click(screen.getByRole("checkbox", { name: /Content Read/ }));
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));

		await expect.element(screen.getByText("Token created: CI token")).toBeInTheDocument();
		await expect.element(screen.getByRole("button", { name: "Show token" })).toBeInTheDocument();
	});

	it("shows a creation error and keeps the form", async () => {
		mockCreateApiToken.mockRejectedValue(new Error("Name already used"));
		const screen = await renderCreatePage();
		await screen.getByRole("textbox", { name: "Token Name" }).fill("CI token");
		await userEvent.click(screen.getByRole("checkbox", { name: /Content Read/ }));
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));

		await expect.element(screen.getByRole("alert")).toHaveTextContent("Name already used");
		await expect
			.element(screen.getByRole("textbox", { name: "Token Name" }))
			.toHaveValue("CI token");
	});

	it("expires a 1 day token about 24 hours from now", async () => {
		const screen = await renderCreatePage();
		await screen.getByRole("textbox", { name: "Token Name" }).fill("Short");
		await userEvent.click(screen.getByRole("checkbox", { name: /Content Read/ }));
		await chooseOption(screen, "Expiry", "1 day");
		const before = Date.now();
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));

		await vi.waitFor(() => expect(mockCreateApiToken).toHaveBeenCalledOnce());
		const expiresAt = Date.parse(mockCreateApiToken.mock.calls[0]![0].expiresAt!);
		const day = 24 * 60 * 60 * 1000;
		expect(expiresAt - before).toBeGreaterThan(day - 60_000);
		expect(expiresAt - before).toBeLessThan(day + 60 * 60 * 1000 + 60_000);
	});

	it("creates a token with a custom expiry date and IP rules", async () => {
		const screen = await renderCreatePage();
		await screen.getByRole("textbox", { name: "Token Name" }).fill("Office");
		await userEvent.click(screen.getByRole("checkbox", { name: /Content Read/ }));

		await chooseOption(screen, "Expiry", "Custom date");
		await expect.element(screen.getByRole("button", { name: "Create Token" })).toBeDisabled();
		await screen.getByLabelText("Expires at the end of").fill("2030-06-15");
		await screen
			.getByRole("textbox", { name: "Allowed IPs (optional)" })
			.fill("203.0.113.0/24\n2001:db8::/32, 198.51.100.9");
		await screen.getByRole("textbox", { name: "Blocked IPs (optional)" }).fill("203.0.113.66");
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));

		await vi.waitFor(() => {
			expect(mockCreateApiToken).toHaveBeenCalledWith({
				name: "Office",
				scopes: ["content:read"],
				expiresAt: new Date("2030-06-15T23:59:59").toISOString(),
				allowedIps: ["203.0.113.0/24", "2001:db8::/32", "198.51.100.9"],
				deniedIps: ["203.0.113.66"],
			});
		});
	});

	it("suggests the admin's own IPv4, IPv6 and IPv6 /64 when an IP field is focused", async () => {
		const screen = await renderCreatePage();
		await expect.element(screen.getByRole("textbox", { name: "Token Name" })).toBeInTheDocument();
		expect(mockFetchClientIpSuggestions).not.toHaveBeenCalled();

		await userEvent.click(screen.getByRole("textbox", { name: "Allowed IPs (optional)" }));
		await expect
			.element(screen.getByRole("button", { name: "Add 2001:db8:1:2:aaaa:bbbb:cccc:dddd" }))
			.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Add 2001:db8:1:2::/64" }));
		await userEvent.click(screen.getByRole("button", { name: "Add 203.0.113.7" }));

		await expect
			.element(screen.getByRole("textbox", { name: "Allowed IPs (optional)" }))
			.toHaveValue("2001:db8:1:2::/64\n203.0.113.7");
		expect(screen.getByRole("button", { name: "Add 203.0.113.7" }).query()).toBeNull();
		expect(mockFetchClientIpSuggestions).toHaveBeenCalledOnce();
	});
});

describe("ApiTokenEditPage", () => {
	beforeEach(() => {
		mockFetchApiTokens.mockResolvedValue([
			{ ...token, allowedIps: ["203.0.113.0/24"], deniedIps: [] },
		]);
	});

	it("loads the token and saves IP changes without touching name, scopes or expiry", async () => {
		const screen = await renderEditPage();
		await expect
			.element(screen.getByRole("textbox", { name: "Token Name" }))
			.toHaveValue("CI token");
		await expect
			.element(screen.getByRole("textbox", { name: "Allowed IPs (optional)" }))
			.toHaveValue("203.0.113.0/24");
		await screen.getByRole("textbox", { name: "Allowed IPs (optional)" }).fill("198.51.100.0/24");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await vi.waitFor(() => {
			expect(mockUpdateApiToken).toHaveBeenCalledWith("token-1", {
				allowedIps: ["198.51.100.0/24"],
				deniedIps: [],
			});
		});
		await vi.waitFor(() => {
			expect(mockNavigate).toHaveBeenCalledWith({ to: "/settings/api-tokens" });
		});
	});

	it("removes the expiry with No expiry", async () => {
		const screen = await renderEditPage();
		await expect.element(screen.getByRole("textbox", { name: "Token Name" })).toBeInTheDocument();
		await chooseOption(screen, "Expiry", "No expiry");
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await vi.waitFor(() => {
			expect(mockUpdateApiToken).toHaveBeenCalledWith(
				"token-1",
				expect.objectContaining({ expiresAt: null }),
			);
		});
	});

	it("edits a token's scopes and refuses to remove the last one", async () => {
		const screen = await renderEditPage();
		await expect.element(screen.getByRole("checkbox", { name: "Content Read" })).toBeChecked();
		await userEvent.click(screen.getByRole("checkbox", { name: "Content Read" }));
		await expect.element(screen.getByRole("button", { name: "Save" })).toBeDisabled();

		await userEvent.click(screen.getByRole("checkbox", { name: "Media Write" }));
		await userEvent.click(screen.getByRole("button", { name: "Save" }));
		await vi.waitFor(() => {
			expect(mockUpdateApiToken).toHaveBeenCalledWith(
				"token-1",
				expect.objectContaining({ scopes: ["media:write"] }),
			);
		});
	});

	it("keeps the form and shows the error when saving fails", async () => {
		mockUpdateApiToken.mockRejectedValue(new Error("Invalid IP rule"));
		const screen = await renderEditPage();
		await expect.element(screen.getByRole("textbox", { name: "Token Name" })).toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Save" }));

		await expect.element(screen.getByRole("alert")).toHaveTextContent("Invalid IP rule");
		expect(mockNavigate).not.toHaveBeenCalled();
	});

	it("says so when the token does not exist", async () => {
		const screen = await renderEditPage("missing");
		await expect.element(screen.getByRole("alert")).toHaveTextContent("Token not found");
		expect(screen.getByRole("textbox", { name: "Token Name" }).query()).toBeNull();
	});
});
