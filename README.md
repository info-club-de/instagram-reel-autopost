# instagram-reel-autopost

Post or schedule Instagram Reels from your own machine through the official Instagram API, as a **trial
reel** or a **normal reel**. Built as an agent skill (Claude Code, Codex and any agent that reads
`SKILL.md`), but every script also works by hand.

- No browser automation, no third-party scheduler, no dependencies beyond Node 20+.
- Local files are served to Instagram for a few minutes through a temporary Cloudflare quick tunnel with a
  random URL, then the tunnel is stopped.
- Dry-run mode uploads and processes the video without publishing.
- Scheduling on macOS with a self-removing launchd agent that never posts twice.

## Requirements

- An Instagram **professional account** (creator or business).
- A Meta app with the product **Instagram API with Instagram Login** and the permissions
  `instagram_business_basic` and `instagram_business_content_publish`.
- Node.js 20 or newer, `cloudflared` (`brew install cloudflared`), `ffmpeg` for re-encoding.

## Setup

1. In the [Meta developer dashboard](https://developers.facebook.com/apps/), create an app, add
   **Instagram > API setup with Instagram login**, and add your Instagram account under the app's roles
   (Instagram tester) or take the app live.
2. Generate an access token for your account in that API setup page. Tokens from there are long-lived
   (60 days).
3. Copy the env file and put the token in it:
   ```bash
   cp .env.example .env
   chmod 600 .env
   # edit .env: IG_ACCESS_TOKEN=...
   ```
4. Check it:
   ```bash
   scripts/run.sh check-token.mjs
   ```

## Usage

```bash
# 1. a job file
cat > jobs/my-reel.json <<'EOF'
{
  "video": "/absolute/path/reel.mp4",
  "caption": "First line\n\nSecond line",
  "mode": "trial",
  "graduation": "MANUAL",
  "publishAt": "2026-12-24T18:00:00+01:00"
}
EOF

# 2. always a dry run first (uploads and processes, never publishes)
scripts/run.sh publish-reel.mjs jobs/my-reel.json --dry-run

# 3a. post now (remove publishAt, or set it in the past)
scripts/run.sh publish-reel.mjs jobs/my-reel.json

# 3b. or schedule it (macOS)
scripts/schedule-macos.sh jobs/my-reel.json
scripts/schedule-macos.sh jobs/my-reel.json --cancel
```

| Field | Values |
|---|---|
| `video` / `videoUrl` | local MP4 path, or a public https URL |
| `caption` | up to 2,200 characters |
| `mode` | `trial` (non-followers first) or `feed` (normal reel) |
| `graduation` | trial only: `MANUAL` or `SS_PERFORMANCE` |
| `publishAt` | optional ISO time with offset |

Too big for Instagram (300 MB)? `scripts/encode-reel.sh in.mp4 out.mp4` makes a 1440x2560 H.264 file.

Renew the token before it expires (it must be at least 24 hours old):
`scripts/run.sh refresh-token.mjs --write .env`.

## Install as an agent skill

```bash
git clone https://github.com/info-club-de/instagram-reel-autopost ~/.claude/skills/instagram-reel-autopost
```

For Codex or other agents, clone it into their skills folder (for example `~/.agents/skills/`). The skill
makes the agent confirm the file, caption, post type and time with you before anything is published.

## Security

- The token is read from `.env` (only `IG_*` lines are parsed, nothing is executed) or the environment.
  The scripts never print it and redact it from error messages.
- `.env`, job files, logs and videos are git-ignored.
- The tunnel serves exactly one file under a random name, and only `GET`/`HEAD`; everything else gets 404.
  It is stopped as soon as Instagram has processed the video, or when the script exits.
- Anyone who gets your token can post to your account: keep `.env` at `chmod 600` and revoke the token in
  the Meta dashboard if it leaks.

## Limits

- 50 API posts per 24 hours per account (Instagram's limit).
- Scheduled posts do not show in Instagram's planned content; they appear when published.
- Instagram re-encodes uploads.

## License

MIT
