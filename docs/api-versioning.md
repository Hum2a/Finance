<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# API versioning and deprecation policy

Finance serves a single production API at `https://finance.humza.website/api/*` and a JSON-RPC MCP endpoint at `POST /api/mcp`.

## Compatibility contract

- **REST endpoints (`/api/*`)** are unprefixed v1. Additive fields, optional query parameters and new endpoints are non-breaking.
- **Breaking changes** (removing/renaming a field, tightening a required field, or changing money/date units) require updating the endpoint catalogue (`API_ENDPOINTS` in `@finance/shared`), `docs/api-tokens-mcp.md`, and `CHANGELOG.md` in the same PR.
- **Money & date invariants** never change: integer pence (`MONEY_MINOR_UNIT = 'pence'`), integer basis points (`RATE_UNIT = 'basis_points'`), and `Europe/London` `YYYY-MM-DD` dates.
- **MCP protocol versions**: `POST /api/mcp` negotiates `2025-03-26` (default) and `2024-11-05`.
- **Error envelope**: unexpected and `HttpError` responses include `{ error, code, requestId }` and an `X-Request-Id` header.

## Deprecation process

1. Mark deprecated routes or fields in `docs/api-tokens-mcp.md` and `CHANGELOG.md` with the planned removal date (minimum 30 days notice for external agent callers).
2. Return `Deprecation: true` (and `Sunset` where applicable) when a route is scheduled for removal.
3. Verify catalogue alignment via the Hono route drift test in `apps/api/src/tokens/tokens.test.ts`.
