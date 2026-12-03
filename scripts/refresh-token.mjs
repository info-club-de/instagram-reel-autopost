#!/usr/bin/env node
// Refresh a long-lived Instagram Login token (valid 60 days; refresh any time after it is 24 hours old).
//   node scripts/refresh-token.mjs            -> prints only the new expiry
//   node scripts/refresh-token.mjs --write .env  -> also replaces IG_ACCESS_TOKEN=... in that file
// The token is never printed.

import { readFileSync, writeFileSync } from "node:fs";

const token = process.env.IG_ACCESS_TOKEN;
if (!token) {
  console.error("IG_ACCESS_TOKEN is not set");
  process.exit(1);
}

const url = `https://graph.instagram.com/refresh_access_token?${new URLSearchParams({
  grant_type: "ig_refresh_token",
  access_token: token,
})}`;

const res = await fetch(url);
const json = await res.json().catch(() => ({}));
if (!res.ok || !json.access_token) {
  console.error(`refresh failed: ${JSON.stringify(json.error ?? json)}`.split(token).join("[token]"));
  process.exit(1);
}

const days = Math.round(json.expires_in / 86400);
console.log(`refreshed, valid for about ${days} days`);

const i = process.argv.indexOf("--write");
if (i > 0 && process.argv[i + 1]) {
  const file = process.argv[i + 1];
  const text = readFileSync(file, "utf8");
  if (!/^IG_ACCESS_TOKEN=.*$/m.test(text)) {
    console.error(`no IG_ACCESS_TOKEN= line in ${file}, nothing written`);
    process.exit(1);
  }
  writeFileSync(file, text.replace(/^IG_ACCESS_TOKEN=.*$/m, `IG_ACCESS_TOKEN=${json.access_token}`), { mode: 0o600 });
  console.log(`updated ${file}`);
}
