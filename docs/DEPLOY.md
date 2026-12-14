# Tilari server deploy

How to run a **Tilari server** (Node + locker) on a host you control: this machine,
LAN/NAS, VPN, or a public **VPS**. Deployment shape is usually **browser wasm + locker**
(mode 3 in [WORKING_MODES.md](WORKING_MODES.md)). Desktop AppImage remains
[PACKAGING.md](PACKAGING.md). User guide (fi/en/sv/de): [`../site/docs/`](../site/docs/index.html).

**Private network instead of a public hostname:** install the same stack on a
VPN (Tailscale / WireGuard / company VPN) and bind `--lan` or publish
`:8000` only on that overlay. Details: [WORKING_MODES.md — VPN](WORKING_MODES.md#vpn).
Tilari has no app login; VPN membership is the gate.

Public **docs + single-file app** can live on GitHub Pages ([PAGES.md](PAGES.md)),
including a custom domain. Do not point the same hostname at both Pages and
this tunnel.

**Stack:** GitHub Actions runs the shared [Test](TESTING.md#ci) workflow
(including Playwright), then builds `frontend/dist` and rsyncs it with the Node
`server/` (plus `frontend/src` for shared `Ledger` imports). The host runs official
`node:24-bookworm-slim` (npm into a Docker volume) and, when configured, official
`cloudflare/cloudflared`. No host Node install required beyond Docker. The app
listens only on the Compose network (`:8000`, no published ports).

## GitHub

Secrets:

- `VPS_SSH_KEY`, `VPS_HOST`, `VPS_USER`, optional `VPS_SSH_PORT` (names kept for existing Actions)
- `TUNNEL_TOKEN` — Cloudflare Tunnel token (Zero Trust → Networks → Tunnels)

Optional variable: `VPS_PROJECT_PATH` (default `~/tilari`).

Each deploy writes `TUNNEL_TOKEN` into `~/tilari/.env` on the host (`chmod 600`) and starts the `tunnel` Compose profile. Leave `.env` off git. If the secret is empty, only the `tilari` container starts.

Push to `main` or run the workflow manually.

## Host, first time

Books and uploads: `~/tilari/data` (container `/data`, locker files in `/data/books`). With the browser wasm engine the API only stores opaque `.kitsas` blobs; with the http engine the same process also runs Ledger.

## Cloudflare

1. Zero Trust → Networks → Tunnels → create a tunnel. Put the token in the GitHub secret `TUNNEL_TOKEN` (not only on the VPS).
2. Public hostname → service **`http://tilari:8000`** (Compose service name, not `127.0.0.1`). Use a name that is not the Pages custom domain.
3. Access application on that hostname: allowlisted emails, MFA.
4. DNS for the hostname is the tunnel CNAME Cloudflare creates. Do not point it at the VPS A record.

## Browser access

The server has no login. It only serves browsers it trusts:

- **Same origin** (the UI this server serves, or the Vite dev proxy) is always allowed.
- **Cross-origin** callers need `TILARI_ALLOWED_ORIGINS` (comma-separated origins). Default:
  `https://tilari.fi,https://mtzukanov.github.io` (the Pages build of `tilari.html` on its custom
  domain, and on github.io if the domain is removed). Setting the variable replaces the default. `null` origins (`file://`, sandboxed frames) are never allowed.
- Any other `Origin` gets **403** before routing, also for "simple" requests that skip the CORS
  preflight.
- Bound to loopback (default `127.0.0.1`), the `Host` header must be `localhost`, `127.0.0.1` or
  `[::1]` (DNS rebinding). `TILARI_ALLOWED_HOSTS` (comma-separated) sets an explicit list for any
  bind address; set it on a public host to the tunnel hostname.
- `TILARI_MAX_BODY_MB` limits request bodies (default 1024).

A public hostname still needs the Cloudflare **Access** application above: the origin check
stops other websites, not people who reach the URL directly.

## Not built yet

Intended later for a self-hosted Tilari server: Tailscale and/or Caddy + Authelia, a
localhost-bound API, short-lived encrypted uploads. **Not** wired in this repo yet. Uploads to
`/api/open` land in temp - fine for local use only.

## Local check of Compose (no tunnel)

```bash
cd frontend && npm ci && npm run build
cd ..
docker compose up -d tilari
# API is not on the host. Exec:
docker compose exec tilari node -e "fetch('http://127.0.0.1:8000/api/health').then(r=>r.text()).then(console.log)"
```
