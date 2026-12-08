#!/usr/bin/env node
// Publish one Instagram reel (trial reel or normal reel) through the Instagram API with Instagram Login.
//
//   node scripts/publish-reel.mjs <job.json> [--dry-run]
//
// job.json:
//   {
//     "video": "/absolute/path/reel.mp4",        // local file, served to Instagram through a temporary tunnel
//     "videoUrl": "https://...",                 // OR a public URL Instagram can fetch (then "video" is not needed)
//     "caption": "Text of the post",
//     "mode": "trial" | "feed",                  // trial = trial reel (non-followers first), feed = normal reel
//     "graduation": "MANUAL" | "SS_PERFORMANCE", // trial reels only: you graduate it, or Instagram does on performance
//     "publishAt": "2026-12-03T18:00:00+01:00"   // optional: wait until this time before publishing
//   }
//
// Environment: IG_ACCESS_TOKEN (required), IG_USER_ID (optional, read from /me otherwise),
//              IG_GRAPH_VERSION (optional, default v23.0), CLOUDFLARED (optional path to cloudflared).
//
// --dry-run creates the container and lets Instagram fetch and process the video, but never publishes.
// On success it writes <job>.published.json next to the job file; a scheduler can use that file to avoid
// publishing twice.

import { readFileSync, writeFileSync, existsSync, statSync, mkdtempSync, symlinkSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { basename, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { Resolver } from "node:dns/promises";

const VERSION = process.env.IG_GRAPH_VERSION || "v23.0";
const GRAPH = `https://graph.instagram.com/${VERSION}`;
const MAX_BYTES = 300 * 1024 * 1024; // Instagram's reel size limit
const POLL_MS = 10_000;
const POLL_MAX = 120; // 20 minutes of processing at most
const TUNNEL_TIMEOUT_MS = 60_000;

const log = (msg, extra = "") =>
  console.log(`${new Date().toISOString()} ${msg}`, typeof extra === "string" ? extra : JSON.stringify(extra));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(msg) {
  log("FAILED", msg);
  process.exit(1);
}

// Never let the token reach a log line or an error message.
function redact(text, token) {
  return token ? String(text).split(token).join("[token]") : String(text);
}

async function api(method, path, params, token) {
  const body = new URLSearchParams({ ...params, access_token: token });
  const url = method === "GET" ? `${GRAPH}${path}?${body}` : `${GRAPH}${path}`;
  const res = await fetch(url, method === "GET" ? {} : { method, body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    throw new Error(redact(`${method} ${path}: ${JSON.stringify(json.error ?? json)}`, token));
  }
  return json;
}

function validateJob(job) {
  const errors = [];
  if (!job || typeof job !== "object") return ["job file is not a JSON object"];
  if (!job.video && !job.videoUrl) errors.push('set "video" (local file) or "videoUrl" (public URL)');
  if (job.video && !existsSync(job.video)) errors.push(`video not found: ${job.video}`);
  if (job.video && existsSync(job.video) && statSync(job.video).size > MAX_BYTES)
    errors.push("video is over 300 MB, re-encode it first (scripts/encode-reel.sh)");
  if (job.videoUrl && !/^https:\/\//.test(job.videoUrl)) errors.push('"videoUrl" must be an https URL');
  if (typeof job.caption !== "string") errors.push('"caption" must be a string');
  if (typeof job.caption === "string" && job.caption.length > 2200) errors.push("caption is over 2200 characters");
  if (!["trial", "feed"].includes(job.mode)) errors.push('"mode" must be "trial" or "feed"');
  if (job.mode === "trial" && !["MANUAL", "SS_PERFORMANCE"].includes(job.graduation))
    errors.push('trial reels need "graduation": "MANUAL" or "SS_PERFORMANCE"');
  if (job.publishAt && Number.isNaN(new Date(job.publishAt).getTime())) errors.push('"publishAt" is not a valid time');
  return errors;
}

// Instagram Login has no resumable upload: Instagram pulls the video from a public URL. Serve only this
// one file on localhost and expose it through a Cloudflare quick tunnel (random URL), stopped right after
// Instagram has processed it.
async function serveFile(file) {
  const dir = mkdtempSync(join(tmpdir(), "reel-"));
  const name = `${Math.random().toString(36).slice(2)}.mp4`;
  symlinkSync(resolve(file), join(dir, name));
  const size = statSync(file).size;

  const server = createServer((req, res) => {
    if (req.url !== `/${name}` || !["GET", "HEAD"].includes(req.method)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": size });
    if (req.method === "HEAD") return res.end();
    createReadStream(join(dir, name)).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;

  const bin = process.env.CLOUDFLARED || "cloudflared";
  // An empty config keeps a machine's own ~/.cloudflared/config.yml (named tunnels, ingress rules) from
  // taking over the quick tunnel.
  const cfg = join(dir, "cloudflared.yml");
  writeFileSync(cfg, "");
  const tunnel = spawn(bin, ["tunnel", "--config", cfg, "--no-autoupdate", "--url", `http://127.0.0.1:${port}`]);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    tunnel.kill();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  };
  process.on("exit", stop);

  const host = await new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error("no tunnel URL after 60 s (is cloudflared installed?)")), TUNNEL_TIMEOUT_MS);
    const onData = (buf) => {
      const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) { clearTimeout(timer); res(m[0]); }
    };
    tunnel.on("error", (e) => { clearTimeout(timer); rej(e); });
    tunnel.stdout.on("data", onData);
    tunnel.stderr.on("data", onData);
  });

  const url = `${host}/${name}`;
  // Ask public resolvers first: asking the system resolver before the record exists gets the NXDOMAIN
  // cached (macOS keeps it for minutes) and every later check fails with ENOTFOUND.
  const pub = new Resolver();
  pub.setServers(["1.1.1.1", "8.8.8.8"]);
  const hostname = new URL(host).hostname;
  for (let i = 0; ; i++) {
    const found = await pub.resolve4(hostname).then((a) => a.length > 0).catch(() => false);
    if (found) break;
    if (i >= 40) { stop(); throw new Error("tunnel hostname never resolved"); }
    await sleep(3000);
  }
  for (let i = 0; ; i++) { // then the system resolver and the tunnel itself
    const head = await fetch(url, { method: "HEAD" }).catch(() => null);
    if (head?.ok) break;
    if (i >= 40) { stop(); throw new Error("tunnel URL never answered"); }
    await sleep(3000);
  }
  log("serving", `${size} bytes through a temporary tunnel`);
  return { url, stop };
}

async function main() {
  const [jobPath, flag] = process.argv.slice(2);
  if (!jobPath) fail("usage: node scripts/publish-reel.mjs <job.json> [--dry-run]");
  const dry = flag === "--dry-run";
  const token = process.env.IG_ACCESS_TOKEN;
  if (!token) fail("IG_ACCESS_TOKEN is not set");

  let job;
  try { job = JSON.parse(readFileSync(jobPath, "utf8")); } catch (e) { fail(`cannot read job: ${e.message}`); }
  const errors = validateJob(job);
  if (errors.length) fail(errors.join("; "));

  const donePath = jobPath.replace(/\.json$/, ".published.json");
  if (!dry && existsSync(donePath)) fail(`already published (${donePath} exists)`);

  const me = await api("GET", "/me", { fields: "user_id,username" }, token);
  const igId = process.env.IG_USER_ID || me.user_id;
  log("account", me.username);
  log("publishing limit", await api("GET", `/${igId}/content_publishing_limit`, { fields: "quota_usage,config" }, token));

  const served = job.videoUrl ? { url: job.videoUrl, stop: () => {} } : await serveFile(job.video);
  try {
    const params = { media_type: "REELS", video_url: served.url, caption: job.caption };
    if (job.mode === "trial") params.trial_params = JSON.stringify({ graduation_strategy: job.graduation });
    else params.share_to_feed = "true";
    const container = await api("POST", `/${igId}/media`, params, token);
    log("container", container.id);

    for (let i = 0; ; i++) {
      const s = await api("GET", `/${container.id}`, { fields: "status_code,status" }, token);
      if (s.status_code === "FINISHED") { log("processed"); break; }
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`processing: ${JSON.stringify(s)}`);
      if (i >= POLL_MAX) throw new Error("processing took over 20 minutes");
      await sleep(POLL_MS);
    }
    served.stop();
    if (dry) { log("DRY RUN: container ready, not published", container.id); return; }

    const wait = job.publishAt ? new Date(job.publishAt).getTime() - Date.now() : 0;
    if (wait > 0) { log(`waiting ${Math.round(wait / 1000)} s until ${job.publishAt}`); await sleep(wait); }

    const published = await api("POST", `/${igId}/media_publish`, { creation_id: container.id }, token);
    const media = await api("GET", `/${published.id}`, { fields: "permalink,timestamp,media_product_type" }, token);
    log("PUBLISHED", media);
    writeFileSync(donePath, JSON.stringify({ mediaId: published.id, ...media }, null, 1));
  } finally {
    served.stop();
  }
}

main().catch((e) => fail(redact(e?.message ?? e, process.env.IG_ACCESS_TOKEN)));
