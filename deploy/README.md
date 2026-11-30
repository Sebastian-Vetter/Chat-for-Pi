# Optional owner server endpoint

This mode runs **Pi, projects and history on your server**, not on your laptop. Open its HTTPS address in a browser and sign in using a randomly generated installation token. It is **not a relay for existing laptop workspaces**, not automatic replication, and not an Internet replacement for LAN discovery/invitations.

**The installation token grants full OWNER access:** chats, files, shell/tool execution and settings. Keep it like an SSH key. Never give it to Reader/Writer participants, put it in URLs, commit it, or paste it into support messages. This is a single-owner/trusted-code deployment, not a multi-tenant sandbox. Trusted Pi tools can read that account's credentials and mounted data. Use a dedicated server/account and separate deployments for separate trust boundaries.

## Requirements

- A Linux server with Docker Engine and Docker Compose v2; Node.js 22.19+ and `npm ci --include=dev` for the preparation command.
- A checkout of Chat for Pi containing `deploy/` and the endpoint code. Keep the checkout at a stable path: the generated Compose configuration builds from it.
- A public DNS name pointing to the server and inbound TCP 80/443. Caddy obtains/renews HTTPS certificates. Do not publish ports 3001 or 3040. If another reverse proxy already owns 80/443, use the native configuration below instead; the installer never stops it.
- Pi provider credentials configured **separately**. An installation token is not a provider API key. No paid requests are made during preparation or sign-in.

## Prepare and install

In the repository on the target server:

```sh
npm ci --include=dev
npm run endpoint:install -- --domain chat.example.com
```

The command prepares `~/.local/share/pi-chat-endpoint/` with a private `.env`, an `installation-token` file and Compose/Caddy configuration. Token/config files are mode 0600. Nothing is started, restarted or overwritten. A custom empty directory can be selected with `--directory /private/config/path`. A pre-provisioned random token may be supplied through `CHAT_ENDPOINT_INSTALL_TOKEN` (43–128 URL-safe characters); do not pass tokens as CLI arguments or commit them.

Then explicitly start the new deployment:

```sh
cd ~/.local/share/pi-chat-endpoint
docker compose up -d --build
```

Open `https://chat.example.com`, read `installation-token` locally, and enter it in **Installation token**. Choose your installation display name at first sign-in. Create projects under `/workspaces`. The installer does not migrate the laptop app, credentials, conversations or original CLI sessions.

The app and gateway listen only on **loopback inside the app container**. Caddy shares that network namespace and is the only public listener. Only 80/443 are published. The application runs as the unprivileged `node` user with a read-only image, writable dedicated volumes and no Docker socket or host-home mount. These boundaries reduce exposure but are not a sandbox for mutually untrusted agents.

Provider API keys can be added to the **private** `.env` as `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY`, followed by an explicit container recreation. For Pi-supported interactive credential setup, use the installed Pi CLI inside the app container (`docker compose exec pi-chat ./node_modules/.bin/pi`); do not copy your whole host home directory. The `/home/node/.pi/agent` volume persists Pi credentials. Docker administrators can inspect environment secrets and volumes; they must be trusted. Never paste `docker compose config` output: use `docker compose config --quiet` for validation.

## Optional MCP connectors

The hosted app also supports owner-managed MCP connections in **Settings → Connections · MCP servers**, using the same private-conversation-only, always-approved tool/resource policy described in the repository README. Connector configuration is included in the `/data` volume. It is separate from CLI `mcp.json` and does not automatically enable existing project/global servers.

Provision connector credentials in the backend environment. With Compose, explicitly pass additional variables in the `pi-chat` service's `environment` section; merely adding a variable to `.env` does **not** inject it into the container. Finish active work before recreating the container to update its environment. Use `${VARIABLE}` references in connector headers/env, not literal keys, URL parameters or command arguments. Stdio servers must already be installed/available inside the container and run as its unprivileged application user; host executables and host home directories are not implicitly mounted. Interactive MCP OAuth sign-in and MCP Apps are not available in the web UI.

## Activation, sign-out and recovery

**Settings → Server endpoint** shows configuration/status and lets the owner enable or disable access after confirmation. It is independent from LAN sharing. Disabling revokes browser sessions and closes endpoint streams, **not accepted model/tool work**. The disabled setting is saved in `/data/endpoint-settings.json` and survives restart. Local desktop installations remain unconfigured/off unless explicitly configured.

If disabled remotely, restore it from the trusted server console (inside the deployment directory):

```sh
docker compose exec -T pi-chat node --input-type=module -e 'const r = await fetch("http://127.0.0.1:3001/api/endpoint", {method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify({enabled:true})}); console.log(await r.json());'
```

The server settings include **Sign out of server** when using the configured endpoint. Sessions are opaque, in-memory, expire after 12 hours, and are cleared on process restart. Production cookies are Secure, HttpOnly, host-only and SameSite=Strict. Tokens never enter browser localStorage. Reload to sign in again after expiry.

To rotate an installation token, finish active work, prepare a **new empty** configuration directory for the same domain (the command generates a new token), and run `docker compose up -d --build --force-recreate` there. Keep `COMPOSE_PROJECT_NAME=pi-chat-endpoint` so existing named data/project/credential volumes are reused. Recreation signs out all sessions. Protect or remove obsolete private config copies afterward. For multiple independent installations on one Docker host, choose distinct Compose project names and public listeners deliberately.

## Updates, backups and stopping

Finish active work before recreating/stopping the app container. From the deployment directory:

```sh
# After updating the source checkout:
docker compose up -d --build --force-recreate
# Explicit shutdown (keeps named volumes):
docker compose down
```

**Do not use `down -v` unless you intend to delete persistent data.** Back up the `chat_data`, `projects`, and `pi_credentials` named volumes together, plus private deployment config and Caddy certificate volumes. Credential/config backups contain secrets: encrypt them and restrict access. Stop the deployment for a consistent backup and test restoration separately. Volume names have the configured Compose project prefix (normally `pi-chat-endpoint_`).

## Native deployment / existing reverse proxy

On a dedicated non-root account, build the app and configure:

```sh
npm ci --include=dev
npm run build
export CHAT_DATA_DIR=/private/path/chat-data
export CHAT_WORKSPACE=/private/path/projects
export CHAT_ENDPOINT_ORIGIN=https://chat.example.com
export CHAT_ENDPOINT_TOKEN_FILE=/private/path/installation-token
export CHAT_ENDPOINT_PORT=3040
export CHAT_ENDPOINT_ENABLED=1
npm start
```

Create the workspace and private token file first (`openssl rand -hex 32` is suitable; file mode 0600). Instead of a token file, `CHAT_ENDPOINT_TOKEN` may be supplied securely in the service environment; do not configure both. Initial `CHAT_ENDPOINT_ENABLED=1` is an explicit deployment opt-in, but a saved disabled state takes precedence. Without endpoint configuration the normal app remains local-only.

Put `deploy/Caddyfile` in your trusted HTTPS proxy configuration and set `PI_CHAT_ENDPOINT_DOMAIN`. The proxy must preserve the exact public Host, overwrite `X-Forwarded-For` with the actual client IP (never an arbitrary incoming value), avoid buffering SSE, and connect only to `127.0.0.1:3040`. Authentication, exact Host/Origin checks, CSRF protection, bounded bodies/login attempts/connections and security headers are handled by the gateway. The original API keeps its loopback binding and Host/Origin checks; the gateway rewrites only the fixed internal request authority. Do not expose the development Vite server, private API, or LAN gateway to the Internet.

## Verification scope

Automated tests exercise real gateway HTTP, production frontend sign-in/data loading, auth failure, CSRF/Host rejection, cookie flags, session expiry, streaming sign-out, persistent disable and private installer output without provider calls. Compose YAML/port layout is checked during development. A real DNS/ACME/Docker deployment still needs validation on the target server; tests do not prove a particular firewall, DNS or certificate setup works.
