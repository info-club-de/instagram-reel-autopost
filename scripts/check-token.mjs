#!/usr/bin/env node
// Check that IG_ACCESS_TOKEN works and show the account and today's publishing quota.
//   node scripts/check-token.mjs
// The token itself is never printed.

const VERSION = process.env.IG_GRAPH_VERSION || "v23.0";
const GRAPH = `https://graph.instagram.com/${VERSION}`;
const token = process.env.IG_ACCESS_TOKEN;

if (!token) {
  console.error("IG_ACCESS_TOKEN is not set");
  process.exit(1);
}

async function get(path, fields) {
  const res = await fetch(`${GRAPH}${path}?${new URLSearchParams({ fields, access_token: token })}`);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) throw new Error(`${path}: ${JSON.stringify(json.error ?? json)}`.split(token).join("[token]"));
  return json;
}

try {
  const me = await get("/me", "user_id,username,account_type");
  const limit = await get(`/${me.user_id}/content_publishing_limit`, "quota_usage,config");
  const cfg = limit.data?.[0];
  console.log(JSON.stringify({
    username: me.username,
    accountType: me.account_type,
    userId: me.user_id,
    postsLast24h: cfg?.quota_usage,
    quota: cfg?.config?.quota_total,
  }, null, 1));
} catch (e) {
  console.error(String(e.message ?? e));
  process.exit(1);
}
