---
name: instagram-reel-autopost
description: Post or schedule Instagram Reels through the official Instagram API (Instagram Login), as a trial reel or a normal reel on the main grid. Use when the user wants a finished video posted to Instagram now or at a set time, wants a trial reel, wants to check the Instagram token or publishing quota, or wants a posted reel's link.
---

# Instagram reel autopost

Posts a finished vertical video to Instagram with the Instagram API with Instagram Login. No browser, no
third-party scheduler. Instagram fetches the video from a URL, so a local file is served for a few minutes
through a temporary Cloudflare quick tunnel with a random address, then the tunnel is stopped.

`<skill>` is the folder of this file. Scripts run with `<skill>/scripts/run.sh <script> [args]`, which reads
only the `IG_*` lines of `<skill>/.env`.

## Publishing is public: confirm first

A published post is public at once and cannot be unpublished through the API. Before arming or posting,
get an explicit yes from the user on all four:

1. the exact file (path, and version if there are several),
2. the caption, shown to them word for word,
3. trial reel or normal reel (and for a trial reel: `MANUAL` or `SS_PERFORMANCE` graduation),
4. the time (now, or the date and time with time zone).

Approval for one post does not carry over to the next. Never invent a caption and post it unseen.

## Setup check (once per session)

```bash
<skill>/scripts/run.sh check-token.mjs
```

It prints the account, the account type and posts used in the last 24 hours (limit 50, shared with all
other publishing). An error means the token is missing, expired or lacks permissions: follow README.md
"Setup". If `.env` does not exist, ask the user to create it from `.env.example` themselves. Never ask
them to paste the token into the chat, and never print it.

## Post a reel

1. **File.** Vertical 9:16 MP4, H.264 + AAC, 3 s to 15 min, under 300 MB. If it is bigger:
   `<skill>/scripts/encode-reel.sh in.mp4 out-ig.mp4`.
2. **Job file** (any folder; `jobs/` is git-ignored):
   ```json
   {
     "video": "/absolute/path/out-ig.mp4",
     "caption": "Line one\n\nLine two",
     "mode": "trial",
     "graduation": "MANUAL",
     "publishAt": "2026-12-24T18:00:00+01:00"
   }
   ```
   - `mode`: `trial` (shown to non-followers first) or `feed` (normal reel on the profile).
   - `graduation` (trial only): `MANUAL` = the user moves it to the grid in the app, `SS_PERFORMANCE` =
     Instagram does it if it performs.
   - `publishAt`: optional; leave it out to post as soon as processing is done.
   - `videoUrl` instead of `video` if the file is already on a public https URL.
3. **Dry run, always:** `<skill>/scripts/run.sh publish-reel.mjs job.json --dry-run`. It must end with
   `DRY RUN: container ready, not published`. This proves the token, the tunnel and Instagram's
   processing without posting anything.
4. **Post now:** drop `publishAt` (or set it in the past) and run without `--dry-run`. It prints the
   permalink and writes `job.published.json`.
5. **Schedule (macOS):** `<skill>/scripts/schedule-macos.sh job.json`. A launchd agent fires 20 minutes
   before `publishAt`, uploads, waits for the exact time, publishes, then removes itself. Cancel with
   `--cancel`. The Mac must be awake and online then. On Linux, use cron or a systemd timer calling
   `scripts/run.sh publish-reel.mjs job.json` 20 minutes ahead.

## Tell the user

- A reel scheduled this way does not appear in Instagram's planned content; it exists only once published.
- Switching a scheduled post to "post now": cancel the schedule first, or it posts twice.
- Instagram re-encodes every upload; the served quality is Instagram's, not the file's.
- Trial reels need a professional (creator or business) account and are not always available on every account.
- The long-lived token lasts 60 days: `scripts/run.sh refresh-token.mjs --write .env` renews it
  (needs to be at least 24 hours old).

## Failure guide

| Message | Meaning | Fix |
|---|---|---|
| `IG_ACCESS_TOKEN is not set` | no `.env` or wrong key name | create `.env` from `.env.example` |
| `code 190` | token expired or revoked | new token (README "Setup") |
| `code 10` or permission error | app lacks `instagram_business_content_publish` | add the permission, new token |
| `no tunnel URL after 60 s` | cloudflared missing or blocked | `brew install cloudflared`, or use `videoUrl` |
| `processing: ERROR` | Instagram rejected the file | re-encode with `encode-reel.sh`, check length and ratio |
| `already published` | the job ran before | look at `job.published.json`; make a new job to post again |
