#!/usr/bin/env node
// Start the BIMja team server.
//   node server/index.mjs [--port 8080] [--db data/bimja.db] [--dist dist]
//   node server/index.mjs --create-admin you@company.com      (asks nothing: reads BIMJA_ADMIN_PASSWORD)
// Environment: PORT, BIMJA_DB, BIMJA_DIST, BIMJA_SECURE_COOKIES=1 (behind HTTPS), BIMJA_ALLOW_SIGNUP=1 (open sign-up; off by
// default), BIMJA_ADMIN_EMAIL + BIMJA_ADMIN_PASSWORD (first admin, created once when there are no users).
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createServer } from "./app.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const port = +(arg("port", process.env.PORT || 8080));
const db = arg("db", process.env.BIMJA_DB || "data/bimja.db");
if (db !== ":memory:") mkdirSync(dirname(db), { recursive: true });
const server = await createServer({ db, dist: arg("dist", process.env.BIMJA_DIST || "dist"), secureCookies: process.env.BIMJA_SECURE_COOKIES === "1", allowSignup: process.env.BIMJA_ALLOW_SIGNUP === "1", log: (m) => console.error(m) });
const S = server.store;
const adminEmail = arg("create-admin", null) || (S.users().length === 0 ? process.env.BIMJA_ADMIN_EMAIL : null);
if (adminEmail) {
  const pw = process.env.BIMJA_ADMIN_PASSWORD; if (!pw) { console.error("set BIMJA_ADMIN_PASSWORD (10+ characters) to create the admin"); process.exit(1); }
  if (S.userByEmail(adminEmail)) console.log(`admin ${adminEmail} already exists`); else { S.createUser({ email: adminEmail, name: "Admin", password: pw, admin: true }); console.log(`admin ${adminEmail} created`); }
  if (arg("create-admin", null)) { S.close(); process.exit(0); }
}
if (S.users().length === 0) console.warn("no accounts yet: set BIMJA_ADMIN_EMAIL and BIMJA_ADMIN_PASSWORD, or run --create-admin");
server.listen(port, () => console.log(`BIMja team server on http://localhost:${port} (database ${db})`));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close(() => process.exit(0)));
