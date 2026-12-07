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

vi.mock("@tanstack/react-router", async () => {
	const actual = await vi.importActual("@tanstack/react-router");
	return {
		...actual,
		Link: ({ children, to, ...props }: any) => (
			<a href={to} {...props}>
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

const { ApiTokenSettings } = await import("../../../src/components/settings/ApiTokenSettings.js");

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

async function renderApiTokenSettings() {
	return render(<ApiTokenSettings />, { wrapper: Wrapper });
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

describe("ApiTokenSettings", () => {
	it("shows the shared frame while tokens load", async () => {
		mockFetchApiTokens.mockReturnValue(new Promise(() => undefined));
		const screen = await renderApiTokenSettings();

		await expect
			.element(screen.getByRole("heading", { name: "API Tokens", level: 1 }))
			.toBeInTheDocument();
		await expect.element(screen.getByText("Loading...")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Create Token" }).query()).toBeNull();
	});

	it("shows a load failure without token actions", async () => {
		mockFetchApiTokens.mockRejectedValue(new Error("Token service unavailable"));
		const screen = await renderApiTokenSettings();

		await expect.element(screen.getByRole("alert")).toHaveTextContent("An error occurred");
		await expect.element(screen.getByRole("alert")).toHaveTextContent("Token service unavailable");
		expect(screen.getByRole("button", { name: "Create Token" }).query()).toBeNull();
	});

	it("shows the empty state and opens the creation form", async () => {
		const screen = await renderApiTokenSettings();

		await expect
			.element(screen.getByText("No API tokens yet. Create one to get started."))
			.toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));
		await expect.element(screen.getByRole("textbox", { name: "Token Name" })).toBeInTheDocument();
		await expect.element(screen.getByRole("button", { name: "Create Token" })).toBeDisabled();
	});

	it("creates a token and preserves its one-time reveal flow", async () => {
		const clipboardWrite = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
		const screen = await renderApiTokenSettings();
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));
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
		expect(screen.getByText("emd_secret-token-value").query()).toBeNull();

		await userEvent.click(screen.getByRole("button", { name: "Show token" }));
		await expect.element(screen.getByText("emd_secret-token-value")).toBeInTheDocument();
		await expect.element(screen.getByRole("button", { name: "Hide token" })).toBeInTheDocument();

		await userEvent.click(screen.getByRole("button", { name: "Copy token" }));
		expect(clipboardWrite).toHaveBeenCalledWith("emd_secret-token-value");
		await expect.element(screen.getByText("Copied to clipboard")).toBeInTheDocument();
		clipboardWrite.mockRestore();
	});

	it("keeps the one-time token visible when the token list refetch fails", async () => {
		mockFetchApiTokens
			.mockResolvedValueOnce([])
			.mockRejectedValueOnce(new Error("Token list refetch failed"));
		const screen = await renderApiTokenSettings();

		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));
		await screen.getByRole("textbox", { name: "Token Name" }).fill("CI token");
		await userEvent.click(screen.getByRole("checkbox", { name: /Content Read/ }));
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));

		await vi.waitFor(() => expect(mockFetchApiTokens.mock.calls.length).toBeGreaterThanOrEqual(2));
		await expect.element(screen.getByText("Token created: CI token")).toBeInTheDocument();
		await expect.element(screen.getByRole("button", { name: "Show token" })).toBeInTheDocument();
		expect(screen.getByRole("alert").query()).toBeNull();
	});

	it("shows the created date from the stored UTC instant, not the viewer's local zone", async () => {
		const storedCreatedAt = "2026-05-20 02:00:00";
		const format = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
		const correct = format.format(new Date(Date.UTC(2026, 4, 20, 2, 0, 0)));
		const localMisread = format.format(new Date(storedCreatedAt));
		expect(correct).not.toBe(localMisread);

		mockFetchApiTokens.mockResolvedValue([{ ...token, createdAt: storedCreatedAt }]);
		const screen = await renderApiTokenSettings();

		await expect.element(screen.getByText("CI token")).toBeInTheDocument();
		await expect.element(screen.getByText(correct)).toBeInTheDocument();
		expect(screen.getByText(localMisread).query()).toBeNull();
	});

	it("requires confirmation before revoking a token", async () => {
		mockFetchApiTokens.mockResolvedValue([token]);
		const screen = await renderApiTokenSettings();
		await expect.element(screen.getByText("CI token")).toBeInTheDocument();

		await userEvent.click(screen.getByRole("button", { name: "Revoke token CI token" }));
		await expect.element(screen.getByRole("heading", { name: "Revoke?" })).toBeInTheDocument();
		expect(mockRevokeApiToken).not.toHaveBeenCalled();
		screen.getByRole("button", { name: "Confirm" }).element().click();

		await vi.waitFor(() => {
			expect(mockRevokeApiToken).toHaveBeenCalledWith("token-1");
		});
	});

	it("keeps the revoke dialog open and displays mutation errors", async () => {
		mockFetchApiTokens.mockResolvedValue([token]);
		mockRevokeApiToken.mockRejectedValue(new Error("Token is still in use"));
		const screen = await renderApiTokenSettings();
		await expect.element(screen.getByText("CI token")).toBeInTheDocument();

		await userEvent.click(screen.getByRole("button", { name: "Revoke token CI token" }));
		screen.getByRole("button", { name: "Confirm" }).element().click();

		await expect.element(screen.getByRole("alert")).toHaveTextContent("Token is still in use");
		await expect.element(screen.getByRole("heading", { name: "Revoke?" })).toBeInTheDocument();
	});

	it("creates a token with a custom expiry date and IP rules", async () => {
		const screen = await renderApiTokenSettings();
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));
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

	it("shows a token's IP rules and edits them without touching the expiry", async () => {
		mockFetchApiTokens.mockResolvedValue([
			{ ...token, allowedIps: ["203.0.113.0/24"], deniedIps: [] },
		]);
		const screen = await renderApiTokenSettings();
		await expect.element(screen.getByText("203.0.113.0/24")).toBeInTheDocument();

		await userEvent.click(screen.getByRole("button", { name: "Edit token CI token" }));
		await expect.element(screen.getByRole("heading", { name: "Edit token" })).toBeInTheDocument();
		await screen.getByRole("textbox", { name: "Allowed IPs (optional)" }).fill("198.51.100.0/24");
		screen.getByRole("button", { name: "Save" }).element().click();

		await vi.waitFor(() => {
			expect(mockUpdateApiToken).toHaveBeenCalledWith("token-1", {
				allowedIps: ["198.51.100.0/24"],
				deniedIps: [],
			});
		});
	});

	it("removes the expiry when editing with No expiry", async () => {
		mockFetchApiTokens.mockResolvedValue([token]);
		const screen = await renderApiTokenSettings();

		await userEvent.click(screen.getByRole("button", { name: "Edit token CI token" }));
		await chooseOption(screen, "Expiry", "No expiry");
		screen.getByRole("button", { name: "Save" }).element().click();

		await vi.waitFor(() => {
			expect(mockUpdateApiToken).toHaveBeenCalledWith(
				"token-1",
				expect.objectContaining({ expiresAt: null }),
			);
		});
	});

	it("rolls a token with a grace period and reveals the new secret once", async () => {
		mockFetchApiTokens.mockResolvedValue([token]);
		const screen = await renderApiTokenSettings();

		await userEvent.click(screen.getByRole("button", { name: "Roll token CI token" }));
		await expect.element(screen.getByRole("heading", { name: "Roll token?" })).toBeInTheDocument();
		await chooseOption(screen, "Current secret stops working", "In 24 hours");
		screen.getByRole("button", { name: "Roll token", exact: true }).element().click();

		await vi.waitFor(() => {
			expect(mockRollApiToken).toHaveBeenCalledWith("token-1", 86400);
		});
		await expect.element(screen.getByText("Token rolled: CI token")).toBeInTheDocument();
		await userEvent.click(screen.getByRole("button", { name: "Show token" }));
		await expect.element(screen.getByText("emd_rolled-secret")).toBeInTheDocument();
	});

	it("shows when a rolled token's previous secret stops working", async () => {
		mockFetchApiTokens.mockResolvedValue([
			{ ...token, previousTokenExpiresAt: "2030-01-01T12:00:00.000Z" },
		]);
		const screen = await renderApiTokenSettings();

		await expect.element(screen.getByText("Previous secret valid until")).toBeInTheDocument();
	});

	it("suggests the admin's own IPv4, IPv6 and IPv6 /64 when an IP field is focused", async () => {
		const screen = await renderApiTokenSettings();
		await userEvent.click(screen.getByRole("button", { name: "Create Token" }));
		expect(mockFetchClientIpSuggestions).not.toHaveBeenCalled();

		await userEvent.click(screen.getByRole("textbox", { name: "Allowed IPs (optional)" }));
		await expect
			.element(screen.getByRole("button", { name: "Add 203.0.113.7" }))
			.toBeInTheDocument();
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

	it("edits a token's scopes", async () => {
		mockFetchApiTokens.mockResolvedValue([token]);
		const screen = await renderApiTokenSettings();

		await userEvent.click(screen.getByRole("button", { name: "Edit token CI token" }));
		await expect
			.element(screen.getByRole("dialog").getByRole("checkbox", { name: "Content Read" }))
			.toBeChecked();
		await userEvent.click(
			screen.getByRole("dialog").getByRole("checkbox", { name: "Media Write" }),
		);
		screen.getByRole("button", { name: "Save" }).element().click();

		await vi.waitFor(() => {
			expect(mockUpdateApiToken).toHaveBeenCalledWith(
				"token-1",
				expect.objectContaining({ scopes: ["content:read", "media:write"] }),
			);
		});
	});

	it("does not let the last scope be removed", async () => {
		mockFetchApiTokens.mockResolvedValue([token]);
		const screen = await renderApiTokenSettings();

		await userEvent.click(screen.getByRole("button", { name: "Edit token CI token" }));
		await userEvent.click(
			screen.getByRole("dialog").getByRole("checkbox", { name: "Content Read" }),
		);
		await expect.element(screen.getByRole("button", { name: "Save" })).toBeDisabled();
	});
});
