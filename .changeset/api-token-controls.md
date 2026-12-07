---
"emdash": minor
"@emdash-cms/admin": minor
---

Adds custom expiry dates, IP allow and block lists, editing (including scopes), and rolling to personal access tokens (`ec_pat_`) in **Settings → API Tokens**. Creating and editing a token now happen on their own page (`/settings/api-tokens/new` and `/settings/api-tokens/:id`); a new token's secret is shown once on that page. Rolling and revoking stay on the token list.

- **Expiry:** a new **1 day** option, and **Custom date** to expire a token at the end of a chosen day.
- **IP rules:** limit a token to IP addresses or CIDR ranges (`203.0.113.7`, `10.0.0.0/8`, `2001:db8::/32`), and block others. A blocked match wins over an allowed one. When an IP field is focused, the form suggests the admin's own IPv4 address, IPv6 address and IPv6 /64 network; the IPv4 and IPv6 lookups go to the public service ipify (`api.ipify.org`, `api6.ipify.org`), which the admin Content-Security-Policy now allows in `connect-src`. A token with IP rules refuses any request whose client IP EmDash cannot determine: on Cloudflare the IP comes from `CF-Connecting-IP`; on Node.js, set `trustedProxyHeaders` for your proxy. Tokens without IP rules behave as before.
- **Edit:** change a token's name, scopes, expiry, and IP rules without creating a new token.
- **Roll:** replace a token's secret while keeping its name, scopes, expiry, and IP rules. The old secret can stop working immediately or keep working for 1 hour, 24 hours, or 7 days while clients switch over.

The REST API gains `GET /_emdash/api/admin/api-tokens/client-ip` (the client IP the site sees), `PATCH /_emdash/api/admin/api-tokens/:id` and `POST /_emdash/api/admin/api-tokens/:id/roll` (body `{ "gracePeriodSeconds": number }`, up to 30 days), and token creation accepts `allowedIps` and `deniedIps`. Creating or updating a token with an `expiresAt` in the past now returns a validation error instead of storing an already-expired token.
