# Deployment guide

How to run the documentation pipeline on a server, for the person who looks after it. How to use the app itself is on the page "How to use".

```mermaid
flowchart LR
  T("Team, with accounts") --> H("Web server with https")
  R("Readers, no account") --> H
  H --> A("App, port 8080")
  H --> P("Public docs site, port 8081")
  A --> D("Data folder")
  A --> O("Ollama, local models")
  A --> J("Jira, Confluence, GitHub")
  A -. "writes released pages" .-> P
```

There are two separate sites:

| | App | Public docs site |
|---|---|---|
| For | People with an account | Everybody |
| Contains | Projects, drafts, approvals, database, tokens | Only the approved documents you release, as plain files |
| Address, for example | `docgen-admin.example.com` | `docs.example.com` |
| Who should reach it | Office network or VPN, if you can | The internet |

A link made with ngrok is for a demonstration only. It ends with your computer, and is not a production setup.

## What you need

| | Needed |
|---|---|
| Server | Linux, 64 bit, with Docker and its Compose plugin (`docker compose version` must answer) |
| Names | Two DNS names that lead to the server |
| Ports open to the outside | 80 and 443. Nothing else, apart from your own SSH access |
| Outgoing connections | Your Atlassian site, `api.github.com`, the hosts of your Swagger links, the portals that Playwright opens, and for the installation Docker Hub, npm, PyPI, Debian and Ollama |
| Accounts | A Jira and Confluence API token, and a GitHub token that can read the repositories |
| Disk | Start with 50 GB: the image, the models and the backups |

**The model decides how large the server must be.** Choose one of these:

| Model | Download | What to expect |
|---|---|---|
| `qwen3:4b` ("local-fast") | 2.5 GB | Runs without a graphics card, slowly. On a laptop with 30 GB of memory, 8 documents of one large feature took about 4 hours |
| `qwen3:8b` ("local-balanced") | 5.2 GB | Better text, several times slower without a graphics card |
| `qwen2.5:14b-instruct` ("local-general") | 9.0 GB | Best text of the three. Use a graphics card with more memory than the download size; 16 GB is a sensible start |

For regular use by a team, plan a server with a graphics card. We have not measured the app on one, so try one feature before you promise times.

## Before you start

1. **Use new tokens for the server.** Do not copy the ones from a developer's computer.
2. **Check that no token is in the code.** `backend/.env.example` must have empty values. Only `backend/.env` holds tokens, and it never goes into Git.
3. **Decide who is administrator**, and who may approve and release documents.

## Install

### 1. Install Ollama and the model

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen3:4b            # or the model you chose
```

The app runs in a container, so Ollama must listen for it:

```bash
sudo mkdir -p /etc/systemd/system/ollama.service.d
printf '[Service]\nEnvironment="OLLAMA_HOST=0.0.0.0"\nEnvironment="OLLAMA_NUM_PARALLEL=2"\n' | sudo tee /etc/systemd/system/ollama.service.d/docgen.conf
sudo systemctl daemon-reload && sudo systemctl restart ollama
```

Ollama has no password. **Close port 11434 to the outside.** With `ufw`, allow SSH first, so that you do not lock yourself out:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80,443/tcp
sudo ufw allow from 172.16.0.0/12 to any port 11434 proto tcp     # the containers on this server
sudo ufw enable
```

### 2. Put the code on the server

Copy the project folder there, for example with Git, to `/opt/docgen`. Leave `backend/.env`, the databases and `node_modules` out.

### 3. Write the settings

```bash
cd /opt/docgen
cp backend/.env.example backend/.env && chmod 600 backend/.env
nano backend/.env
```

Fill in at least these:

```
JIRA_BASE_URL=https://your-site.atlassian.net
JIRA_EMAIL=...
JIRA_API_TOKEN=...
CONFLUENCE_BASE_URL=https://your-site.atlassian.net/wiki
CONFLUENCE_EMAIL=...
CONFLUENCE_API_TOKEN=...
GITHUB_TOKEN=...
SWAGGER_PRIVATE_HOSTS=
PLAYWRIGHT_PRIVATE_HOSTS=
USE_MOCK_INTEGRATIONS=false
```

`SWAGGER_PRIVATE_HOSTS` names the hosts inside your own network whose Swagger links the app may open, separated by commas, for example `api.internal.example.com`. Leave it empty when there are none. `PLAYWRIGHT_PRIVATE_HOSTS` does the same for the portals that Playwright may open.

Then write `deploy/.env`. Compose reads it at every start, so the values are not lost after a restart:

```bash
cd deploy && mkdir -p data public
cat > .env <<EOF
DOCGEN_UID=$(id -u)
DOCGEN_GID=$(id -g)
PUBLIC_SITE_URL=https://docs.example.com
EOF
```

The sign-in, secure cookies and the places of the data are set in `deploy/compose.yaml`. You do not need to set them.

### 4. Start it

```bash
docker compose up -d --build
docker compose ps                                        # "app" becomes "healthy"
docker compose exec app python -m app.create_admin NAME  # asks for a password, 10 characters or more
```

The database is created by itself.

### 5. Put https in front

Both sites listen on the server itself only. Install [Caddy](https://caddyserver.com/docs/install), write your two names into `/etc/caddy/Caddyfile`, and reload it. Caddy gets the certificates by itself.

```
docs.example.com {
	reverse_proxy 127.0.0.1:8081
}

docgen-admin.example.com {
	reverse_proxy 127.0.0.1:8080
}
```

```bash
sudo systemctl reload caddy
```

If you use nginx for this instead, the app needs these lines. Without the first one, every save is refused as "This request comes from another site".

```
proxy_set_header Host $host;
proxy_read_timeout 1h;          # live progress of long steps
client_max_body_size 25m;       # files up to 20 MB can be uploaded
```

### 6. Set up the app

1. Open the app and log in.
2. Create a project, or open yours.
3. **Settings**, **Models**: choose your model for every task. For local models only, untick **Allow Rovo and other online models**. Nothing is then sent to an online model.
4. **Settings**, **People and roles**: create an account for each person and give them a role.
5. **Settings**, **Docs site**: set the public address of the project, choose the document types, and release them.

## Playwright, if you want it

Playwright opens your portal for the User Manual and the GAP analysis with Playwright. The container has everything it needs. Nothing else in the app depends on it.

1. In the app, add the portal in **Settings**, **Portals**.
2. For screens behind a sign-in, press **Sign in** beside the role and sign in with a **test account**. The portal's page appears inside the app. The window on the computer itself is offered only where the app runs on a computer with a screen, so not in the container.

The session is saved in `data/playwright-sign-ins`. **Such a file opens the portal without a password.** Protect it like one, and never put it into Git. It is not part of the backup below. When the session has ended, sign in again in the app.

Each visit starts one browser, which needs several hundred MB of memory. Only one runs at a time.

## Take your present data along

Do this before step 4 of the installation, while no step and no GAP analysis is running. Stop the old backend first.

```bash
# on the old computer, in the backend folder
python -c "import sqlite3; s=sqlite3.connect('docgen.db'); d=sqlite3.connect('docgen-move.db'); s.backup(d); d.close()"
tar -czf docgen-move.tgz docgen-move.db storage

# on the server, in /opt/docgen/deploy
tar -xzf docgen-move.tgz -C data && mv data/docgen-move.db data/docgen.db
```

This brings all projects, documents, versions and accounts, so you can leave out `create_admin`. Let everybody choose a new password if they used a simple one. Then open **Settings**, **Docs site** and press **Update the public site** to write the public pages on the server.

## Check before you go live

Go on only when all of these are true:

- Both addresses open with https, and http leads to https
- The app asks for an account in a private browser window
- `https://docgen-admin.example.com/api/stages` answers "Sign in first."
- From another network, port 11434, 8080 and 8081 do not answer
- Step 1 of a test project finds Jira, Confluence, GitHub and the model, and nothing is marked as mock
- One small document can be written, edited, approved and shown in the docs site
- The public site shows only what you released. Read its pages once
- A backup was made **and** restored once for a test
- The server was restarted once, and everything came back by itself

## Back up

Two things matter: `deploy/data`, with the database and the diagrams, and the two `.env` files. The database is in use all the time, so copy it like this and not with `cp`:

```bash
cd /opt/docgen/deploy && mkdir -p data/backup
docker compose exec -T app python -c "import sqlite3,time; s=sqlite3.connect('/data/docgen.db'); d=sqlite3.connect(time.strftime('/data/backup/docgen-%Y%m%d.db')); s.backup(d); d.close()"
tar -czf ~/docgen-$(date +%Y%m%d).tgz data/backup/docgen-$(date +%Y%m%d).db data/storage
```

Save these lines as a script and let `cron` run it every night. Keep the copies on another computer. They contain drafts and accounts, so protect them like the server. Delete old files in `data/backup`.

**To restore:** stop the app, put the copy back as `data/docgen.db`, delete `data/docgen.db-wal` and `data/docgen.db-shm` if they are there, put `data/storage` back, and start the app.

## Update to a new version

1. Check that nothing is running. **A restart stops a running step or GAP analysis.** Results so far are kept, but the step has to be started again.
2. Make a backup.
3. Get the new code, then:

```bash
cd /opt/docgen/deploy
docker compose up -d --build
docker compose logs -f app
```

The database is brought up to date when the app starts. Afterwards press **Update the public site** in **Settings**, **Docs site**, so that the public pages use the new version too.

**To go back,** use the old code **and** the backup from step 2. The old code may not work with a database that was already updated.

After a change in `backend/.env`, run `docker compose up -d --force-recreate app`.

## Without Docker

You need Python 3.10 or newer, Node.js 22 or newer, and Chrome or Chromium for the diagrams.

```bash
cd /opt/docgen/frontend && npm ci && npm run build && npm run build:docs
cd ../backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cd ../playwright && npm ci        # only for Playwright
```

Add to `backend/.env`:

```
AUTH_MODE=password
COOKIE_SECURE=true
FRONTEND_DIR=../frontend/dist
PUBLIC_SITE_URL=https://docs.example.com
```

**`AUTH_MODE=password` is essential.** Without it there is no sign-in, and everybody who can open the app can do everything.

Create the administrator with `.venv/bin/python -m app.create_admin NAME`. Then write `/etc/systemd/system/docgen.service`, with the user who owns the folder:

```
[Unit]
Description=Documentation pipeline
After=network-online.target ollama.service
Wants=network-online.target

[Service]
User=docgen
WorkingDirectory=/opt/docgen/backend
ExecStart=/opt/docgen/backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 3
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now docgen
```

Put https in front of port 8000. For the public site, let the web server show the folder `backend/public_site/current`, as in `deploy/nginx.conf`. Do not use `--reload` on a server, and start one process only, without `--workers`: the steps run inside it.

## Keep it safe

- Let the app be reached only from your network or VPN. Only the public docs site needs the internet.
- Give every person an account of their own, with the smallest role that is enough. Switch off accounts of people who leave.
- After 5 wrong passwords, a name has to wait 10 minutes.
- Give the GitHub token read access only, unless the app should open pull requests (step 17). The Confluence account needs write access only if you want to write pages there.
- Replace the tokens regularly, and at once if one was shown to somebody.
- Install security updates of the server, and rebuild with `docker compose build --pull` from time to time.

## When something does not work

Look here first: `docker compose logs --tail 100 app`

| What you see | What to do |
|---|---|
| You log in and are asked to log in again | The sign-in is sent over https only. Open the https address |
| "This request comes from another site" | The web server in front does not pass the host name on. See step 5 |
| The model cannot be reached | Check `OLLAMA_HOST`, and the firewall rule for the containers. `docker network inspect deploy_default` shows their addresses |
| A model is "not installed" | Run `ollama pull` with the name shown in Settings, Models |
| "Mock data" | A token is missing in `backend/.env`, or the app was not recreated after the change |
| "Permission denied" in the log | `deploy/data` and `deploy/public` must belong to `DOCGEN_UID` and `DOCGEN_GID` |
| The public address shows no documents | Nothing has been released yet: **Settings**, **Docs site** |
| Diagrams stay as code | Without Docker: install Chrome or Chromium, and run `npm ci` in `frontend` |
| A step says it was interrupted | The app was restarted. Start the step again |

## Limits to know

- One server and one process. Several copies of the app at the same time are not supported.
- The database is SQLite, a file in the data folder. Other databases have not been tested.
- People sign in with a name and a password. Sign-in with the organisation's account (SSO) is not built in. The public site needs no account.
