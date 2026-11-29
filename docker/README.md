# SIMS frontend: automatic deploys

SIMS runs on `mpc-front-end` next to the eBudget and NGAS frontends, with the
same setup: GitHub Actions builds the image, the server only pulls and starts it.

| File | Purpose |
| --- | --- |
| `.github/workflows/deploy.yml` | check → image → deploy |
| `.github/workflows/rollback.yml` | one-click rollback (preview first) |
| `docker/deploy.sh` | runs on the server; the only thing the Actions key may run |
| `docker-compose.yml` | base service (also what `docker compose up --build` uses locally) |
| `docker-compose.prod.yml` | server override: memory cap, read-only filesystem, health check, log rotation |

## How a deploy works

`.github/workflows/deploy.yml`:

1. **check** (every pull request and push to `main`): `npm ci`, `npm run typecheck`, `npm run lint`.
2. **image** (`main` only, after check): builds the production image in GitHub
   Actions and pushes it to `ghcr.io/ryanrey08/sims-frontend:sha-<commit>`.
   Layers are cached, so dependencies are reinstalled only when
   `package-lock.json` changes. `NEXT_PUBLIC_*` values come from repository
   variables (Settings → Secrets and variables → Actions → **Variables**):
   `NEXT_PUBLIC_API_MODE` (default `mock`), `NEXT_PUBLIC_API_REAL_RESOURCES`
   (default empty), `NEXT_PUBLIC_API_BASE_URL` (default `/api/backend`),
   `NEXT_PUBLIC_MOCK_DELAY_MS` (default `400`). Never put secrets in them.
3. **deploy**: connects over SSH and sends `deploy <commit>` plus a
   short-lived, read-only registry token. Nothing else is sent.

On the server the Actions key is pinned to [`deploy.sh`](deploy.sh), installed
as `/usr/local/sbin/sims-deploy`. It pulls the image, checks out the same
commit (compose files), starts it and waits for the `/login` health check. If
the new release is unhealthy, it starts the previous one again and fails the
job. It records every attempt in `/var/lib/sims/releases` and keeps the images
of the last five releases, so rollbacks work without GitHub.

The container is capped at 384 MB (`FRONTEND_MEM_LIMIT`) with Node's heap at
256 MB, so one busy app cannot starve the others on the server.

## Rolling back

GitHub: **Actions → Rollback → Run workflow**. Leave `target_sha` empty to go
back one release (run it again to go back further), or give an earlier
released commit, and enter a `reason`. Run it first with `confirm` empty: it
only shows the live release and the target. Then run it again with `confirm`
set to `ROLLBACK`. A rollback lasts until the next deploy from `main`.

On the server, as root: `sims-deploy releases`, then `sims-deploy rollback`.

## Server layout

| | |
| --- | --- |
| Checkout | `/root/sims-frontend` (on `main`; deploys check out the released commit) |
| Settings | `/root/sims-frontend/.env.docker`: `FRONTEND_BIND=127.0.0.1`, `SIMS_PORT=3102`, `SIMS_BACKEND_API_URL=http://10.104.0.8/api/v1/sims` (the backend over the private network) |
| Public address | Caddy (`/etc/caddy/Caddyfile`) serves port 3002 → `127.0.0.1:3102`. With a domain, replace `:3002` with the domain name |

eBudget uses loopback port 3100 and NGAS 3101, so SIMS takes 3102.

## Signing in with real accounts

With the repository variable `NEXT_PUBLIC_API_REAL_RESOURCES=auth`, people sign
in with real backend accounts (created with `system:create-user sims ...` on the
backend server), and the demo accounts stop working. Every other screen keeps
demo data until the backend serves it; add more names to the variable (for
example `auth,users`) as backend endpoints become available.

The browser never calls the backend directly. It calls this app's own
`/api/backend/*` routes (`src/app/api/backend`), which forward to
`SIMS_BACKEND_API_URL` and keep the backend token in an httpOnly cookie that
page scripts cannot read. So the backend needs no CORS change.

A backend super admin sees every SIMS screen. Other accounts only get the SIMS
permissions the backend has for SIMS so far: users, roles and reports.

## One-time server setup

As root on `mpc-front-end`:

```bash
# 1. Checkout (the server needs read access to the repository, as for NGAS)
git clone git@github.com:ryanrey08/sims-frontend.git /root/sims-frontend
printf 'FRONTEND_BIND=127.0.0.1\nSIMS_PORT=3102\n' > /root/sims-frontend/.env.docker

# 2. Install the deploy script outside the checkout
install -m 0755 /root/sims-frontend/docker/deploy.sh /usr/local/sbin/sims-deploy

# 3. A deploy key for Actions, pinned to the script
ssh-keygen -t ed25519 -N '' -C github-actions-deploy-sims -f /root/github-actions-deploy-sims
printf 'command="sh /usr/local/sbin/sims-deploy",restrict %s\n' \
  "$(cat /root/github-actions-deploy-sims.pub)" >> /root/.ssh/authorized_keys
cat /root/github-actions-deploy-sims   # → SERVER_SSH_KEY secret, then delete both files

# 4. Public port through Caddy: add this block to /etc/caddy/Caddyfile
#      :3002 {
#          reverse_proxy 127.0.0.1:3102
#      }
systemctl reload caddy
```

Open port 3002 in the server's firewall if it filters ports. Reinstall the
script (step 2) whenever `docker/deploy.sh` changes; a deploy warns when the
installed copy differs.

## Repository secrets

Settings → Secrets and variables → Actions → **Repository secrets** (on a
personal repository only the owner can add them):

| Secret | Value |
| --- | --- |
| `SERVER_HOST` | The server's IP or host name (same as NGAS). |
| `SERVER_SSH_KEY` | The private half of the `github-actions-deploy-sims` key, including the `BEGIN`/`END` lines. |
| `DEPLOY_KNOWN_HOSTS` | The server's host key lines (`<server ip> <type> <key>`), the same value as in the NGAS repository. |

The first deploy pulls from GHCR with the job's own token, so no registry
secret is needed. If the package `sims-frontend` ends up private and the pull
fails, check that the repository has access to it (Packages → sims-frontend →
Package settings).
