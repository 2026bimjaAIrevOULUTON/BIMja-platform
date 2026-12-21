# BIMja team server

The web app works on its own: projects save on the device. The team server adds what a project team needs on top of that:

- **Accounts.** Passwords are hashed with scrypt. Browser sessions use HttpOnly, SameSite=Strict cookies. Sign-in attempts are rate-limited (10 per 15 minutes).
- **Shared projects with roles.** Each project has its own members. Non-members cannot see that a project exists.
- **The same command engine as the app, run on the server.** Every change is checked against the person's role and recorded in an audit log with who, what, when and the revision.
- **Live updates.** Others' changes appear in open browsers within a second.
- **Agents through the server.** Their changes become proposals that a person applies.
- **Photo storage** for site records.
- **A usage log for admins.** Who signed in, when each person was last seen, on how many days they were active, and how many changes they made. Open **Status** in the app's footer and choose **People**, or read `GET /api/admin/usage?days=30`.
- **Feature requests with names.** A request made in the app (**Status → Request a feature**) is saved with the signed-in person. Admins see all of them and set each to new, planned, done or declined; other people see their own.
- **Read-only Power BI keys** for the reporting tables (the same 13-table star schema as `analytics_export`).

## Roles

| Role | Can |
|---|---|
| viewer | open the project, read everything, run checks and reports |
| field | viewer + site records (RFI, submittal, inspection, NCR, permit), photos, progress |
| editor | field + every model, schedule, cost and drawing change; undo their own changes |
| manager | editor + members (except owners), Power BI keys, replacing the project, pausing agents, undoing anyone's change |
| owner | manager + owners and deleting the project (a project keeps at least one owner) |

A `script` needs the highest role of its steps.

## Run it

With Docker (recommended):

```bash
BIMJA_ADMIN_EMAIL=you@company.com BIMJA_ADMIN_PASSWORD='a long passphrase' docker compose up -d --build
```

Without Docker (Node 22 or later):

```bash
npm ci && npm run build
BIMJA_ADMIN_EMAIL=you@company.com BIMJA_ADMIN_PASSWORD='a long passphrase' node server/index.mjs --port 8080 --db data/bimja.db
```

Open `http://localhost:8080`. The **Shared project** section (Coordinate pane) signs in, shares the open project, adds colleagues by email with a role, creates Power BI keys and shows the audit log. The admin creates accounts with `POST /api/users`. Open sign-up is off unless `BIMJA_ALLOW_SIGNUP=1`.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | 8080 | HTTP port |
| `BIMJA_DB` | `data/bimja.db` | SQLite database (one file; back it up) |
| `BIMJA_DIST` | `dist` | the built web app it serves |
| `BIMJA_SECURE_COOKIES` | off | set to `1` behind HTTPS (required in production) |
| `BIMJA_ADMIN_EMAIL`, `BIMJA_ADMIN_PASSWORD` | none | the first admin, created once when there are no accounts |
| `BIMJA_ALLOW_SIGNUP` | off | let anyone create an account |

## Usage log and feature requests

| Endpoint | Who | Returns |
|---|---|---|
| `GET /api/admin/usage?days=30` | admins | `people` (email, name, `last_seen`, `active_days`, `sign_ins`, `changes`, `projects`, `requests`), `daily` (people and requests per day) and `commands` (the most used commands) |
| `POST /api/feedback` | any signed-in person | saves `{task, stage, idea, today}`; at most 20 an hour per person |
| `GET /api/feedback` | any signed-in person | admins: every request with who asked; others: their own |
| `PATCH /api/feedback/<id>` | admins | sets `status` (`new`, `planned`, `done`, `declined`) and `issue_url` (the GitHub issue it became) |

The log holds one row per person per day (UTC): the first and last time seen and a request count, written at sign-in and then at most once a minute. Changes are counted from the project audit log. Tell the people who have accounts that this is recorded; in some countries workplace rules require it.

## Hosting

- Put the server behind HTTPS (a reverse proxy or your cloud's load balancer) and set `BIMJA_SECURE_COOKIES=1`.
- Choose the hosting region your contracts and data rules require. For UAE government and semi-government projects, check the client's data residency requirements before hosting outside the UAE.
- Back up the database file. SQLite WAL mode allows copying it with `sqlite3 bimja.db ".backup backup.db"` while the server runs.
- One server process holds each open project in memory and runs its commands in order. That suits a project team on one instance. For many large projects, run several instances by project, or move the store to PostgreSQL. The store is one file, `server/store.js`.

## Power BI

A manager creates a key: **Power BI key** in the app, or `POST /api/projects/<id>/keys`. In Power BI Desktop, use **Get data → Web → Advanced**:

- URL: `https://<server>/api/projects/<id>/analytics/fact_activity.csv` (one per table; `GET /api/projects/<id>/analytics` lists them)
- HTTP request header: `Authorization` = `Bearer <key>`

A key reads only its own project's reporting tables. It cannot run commands or read other projects. Revoke it with `DELETE /api/projects/<id>/keys/<first 8 characters>`. For a scheduled refresh in the Power BI service, the server must be reachable from Power BI, or through an on-premises data gateway.

## API

All bodies are JSON. Browsers use the session cookie. Scripts send `x-bimja-client: cli` on `/api/login` to get a token, then `Authorization: Bearer <token>`.

| Method and path | Who | What |
|---|---|---|
| `POST /api/login`, `POST /api/logout`, `GET /api/me`, `POST /api/me/password` | anyone / signed in | sessions; changing the password ends all sessions |
| `GET/POST /api/users` | admin | list or create accounts |
| `GET/POST /api/projects` | signed in | your projects; create one (optionally from a `.bimja.json`) |
| `GET/DELETE /api/projects/:id` | member / owner | snapshot and your role; delete |
| `GET/POST /api/projects/:id/members` | member / manager | list; set a role (`none` removes) |
| `POST /api/projects/:id/commands` | by command | run a command: `{name, args, rev?, session?}`. Header `x-bimja-agent: <role>` makes it an agent proposal |
| `GET /api/projects/:id/events` | member | server-sent events: `command`, `proposal` |
| `GET /api/projects/:id/audit?after=&limit=` | member | the audit log |
| `GET/POST/DELETE /api/projects/:id/keys` | manager | read-only reporting keys |
| `GET /api/projects/:id/analytics[/<table>.csv\|.json]` | member or key | reporting tables |
| `PUT/GET /api/projects/:id/blobs/:hash` | field / member | photo bytes |

## Limits

- Undo on the server covers changes made since the server last loaded the project. After a restart, earlier changes stay in the audit log but are not undoable.
- Agent proposals made through the server are held in memory until applied. A restart drops pending proposals; the agent proposes again.
- Single sign-on (Microsoft Entra ID, Google) and two-factor sign-in are not built in. Put the server behind your identity-aware proxy if you need them now.
