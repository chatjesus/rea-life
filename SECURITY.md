# Security Policy

## Local-Only Execution

- All `rea-life` physical analysis runs locally inside ephemeral `PrivateRuntimeRoot` (`0700`) directories. No captured video, audio, image, or `.real` bundle is uploaded to external servers by `rea-life`.
- The Python compute bridge is spawned with `python3 -I -B`, a scrubbed environment, an HMAC-SHA256 response check, a concurrency cap, a timeout kill, and a 16 MiB stdout cap.

## Smartphone LAN Gateway (`real studio` / `real pair`)

- Every launch generates a fresh 96-bit pairing token. **Every protected HTTP route and the WebSocket require it — including requests from loopback.** The printed Studio/Probe URLs already carry it.
- **DNS-rebinding & cross-site protection:** the `Host` header must name this machine (loopback, a local interface address, or a hostname in `REAL_STUDIO_ALLOWED_HOSTS`), and a browser-sent `Origin` must be same-origin (allowed hostname *and* the gateway's port). Everything else gets `403` (WebSocket close `1008`).
- `POST` routes require `Content-Type: application/json` (`415` otherwise), so CORS "simple requests" from other sites are refused before parsing.
- `/api/analyze` only runs analysis tools (not session-lifecycle or export tools such as `close_capture`), validates arguments against the tool contract, and only accepts `path`s inside the Studio sandbox (captures, artifacts, bundled examples) — with an identical response for existing and missing outside paths.
- `/api/artifact` resolves symlinks with `realpath` *before* the sandbox containment check and refuses non-regular files (FIFOs, devices) and hard-linked files.
- Upload bodies are capped (`413 Payload Too Large`); image extensions are derived from magic bytes, not client hints.
- Use the gateway only on trusted Wi-Fi or a personal hotspot. Prefer `--tls` for on-LAN use.

## `.real` Bundle Admission

Manifest stream paths must be **relative paths inside the bundle**. They are checked lexically *before* touching the filesystem, every path component is `lstat`-ed and **symbolic links are refused outright** (so neither existing nor dangling outside targets are ever resolved — no existence oracle), and streams must be regular, non-hard-linked files (or a directory for `depth_dir`). `manifest.json` itself must be a regular, non-linked file under 1 MiB, checked before it is opened; parse/validation errors report field paths and issue codes only, never file bytes or key names. Violations fail closed with `target_malformed`.

## Streamable HTTP MCP (`real mcp --http`)

- Binds to `127.0.0.1` by default.
- **DNS-rebinding protection:** the `Host` header must resolve to loopback or a hostname listed in `REAL_MCP_ALLOWED_HOSTS` (comma-separated). A browser-sent `Origin` must be same-origin (allowed hostname *and* this server's port) or listed verbatim in `REAL_MCP_ALLOWED_ORIGINS` (e.g. a browser-based MCP inspector). Everything else gets `403`.
- Sessions idle for more than 15 minutes are reaped (never while a call or stream is in flight), and concurrent sessions are capped (default 64, `503` beyond that).

## Authorized-Use Guardrails

Restricted scopes (`third_party_restricted`, `unauthorized_context`) fail closed with `privacy_guardrail_refused` and `retry: "never"`. See [DISCLAIMER.md](DISCLAIMER.md).

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories on the repository rather than opening a public issue.
