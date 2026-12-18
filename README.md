# 🧠 Internal Scheduler · peakst8 Watchlist

**A crawler for #team-platform.** It goes through every message the team posts in the work channels on Mattermost,
works out which project and task each one belongs to, and keeps the watchlist up to date: every task, owner,
stage, link and gap, in one place. Nobody updates it by hand.

```
Mattermost posts ──► crawler (06:00 IST, daily) ──► data/tasks.json ──► watchlist page
```

- **Always current:** it re-reads everything posted since its last run, so no update is missed, even if a run is skipped.
- **Links are proof:** PRs, Figma files and docs in a post show up as buttons on the task.
- **Honest view:** what shipped, what's stuck and who could use a hand, straight from what was actually posted.

| When | Job | What it does |
|---|---|---|
| **06:00 IST**, every day | `collect` (`watchlist.yml`) | Reads the previous day's posts from the work channels and updates `data/tasks.json`. The page redeploys. |
| **09:00 IST**, Monday to Friday | `post` (`daily-update-team-platform.yml`) | Posts the "Daily Updates" thread in #team-platform through the `MM_TEAM_PLATFORM_WEBHOOK_URL` webhook, with a link to this watchlist. |
| **09:00 IST**, Monday to Friday | `post` (`daily-update-team-ems.yml`) | Posts the same "Daily Updates" thread in the Team EMS channel through the `MM_TEAM_EMS_WEBHOOK_URL` webhook, without the watchlist link. |
| **09:00 IST**, Monday to Friday | `post` (`daily-update-passport.yml`) | Posts the same "Daily Updates" thread in the peakst8-passport channel through the `MM_PASSPORT_WEBHOOK_URL` webhook, without the watchlist link. |

All run on **GitHub Actions**, each started on time by its own **Cloudflare Worker** (`cloudflare/`, same code):
`watchlist-trigger` (`wrangler.toml`, 06:00 IST), `daily-update-trigger-team-platform` (`daily-update-team-platform.wrangler.toml`, 09:00 IST Mon–Fri)
`daily-update-trigger-team-ems` (`daily-update-team-ems.wrangler.toml`, 09:00 IST Mon–Fri)
and `daily-update-trigger-passport` (`daily-update-passport.wrangler.toml`, 09:00 IST Mon–Fri). No server, no laptop.

---

## Set it up (about 20 minutes)

### 1. The repo
- It lives at `peakst8-Basecamp/internal-scheduler` (public). Move or rename it if you prefer.

### 2. Turn on the cron
- The workflows are `.github/workflows/watchlist.yml`, `daily-update-team-platform.yml`, `daily-update-team-ems.yml` and `daily-update-passport.yml`. None has a GitHub cron: Cloudflare Workers start them.
- Repo secret `MM_TEAM_PLATFORM_WEBHOOK_URL`: the "Platform daily update" incoming webhook URL (used by `daily-update-team-platform.yml`).
- Repo secret `MM_TEAM_EMS_WEBHOOK_URL`: an incoming webhook URL locked to the Team EMS channel (used by `daily-update-team-ems.yml`).
- Repo secret `MM_PASSPORT_WEBHOOK_URL`: an incoming webhook URL locked to the peakst8-passport channel (used by `daily-update-passport.yml`).
  - Pushing a workflow file needs a token with the `workflow` scope (`gh auth refresh -s workflow`).
- Create a fine-grained GitHub token: this repo only, permission **Actions: Read and write**.
- Deploy the Workers (each calls GitHub's `workflow_dispatch` on its cron; the same token goes in each):
  ```
  cd cloudflare
  npx wrangler login
  # watchlist-trigger: 00:30 UTC = 06:00 IST → watchlist.yml
  npx wrangler deploy
  npx wrangler secret put GH_TOKEN                               # paste the token
  # daily-update-trigger-team-platform: 03:30 UTC = 09:00 IST, Mon–Fri → daily-update-team-platform.yml
  npx wrangler deploy -c daily-update-team-platform.wrangler.toml
  npx wrangler secret put GH_TOKEN -c daily-update-team-platform.wrangler.toml # same token
  # daily-update-trigger-team-ems: 03:30 UTC = 09:00 IST, Mon–Fri → daily-update-team-ems.yml
  npx wrangler deploy -c daily-update-team-ems.wrangler.toml
  npx wrangler secret put GH_TOKEN -c daily-update-team-ems.wrangler.toml # same token
  # daily-update-trigger-passport: 03:30 UTC = 09:00 IST, Mon–Fri → daily-update-passport.yml
  npx wrangler deploy -c daily-update-passport.wrangler.toml
  npx wrangler secret put GH_TOKEN -c daily-update-passport.wrangler.toml # same token
  ```
- Check: Cloudflare dashboard → Workers → each Worker → Settings → Triggers shows its cron.

### 3. Create the Mattermost bot
- Go to System Console → **Integrations → Bot Accounts → Add Bot Account**.
  - Username `watchlist`, display name `🧠 Watchlist`, role **Member**.
- Copy the **access token**. You only see it once.
- Add `@watchlist` to every channel it reads (it only reads, never posts):
  - `team-platform`
  - `project-founders-peak`
  - `project-peakst8-festival-2027`
  - `peakst8-festival--operations`
  - `peakst8-passport`
  - `project-pumap3`
  - `marketing--content`
  - `community--event-listing`

### 4. Add the settings to the repo
- Go to repo → **Settings → Secrets and variables → Actions**.

  | Type | Name | Value |
  |---|---|---|
  | Secret | `MM_TOKEN` | the bot token from step 3 |
  | Secret | `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN` | lets Claude do the nightly update (required: without it the run fails) |
  | Variable | `MM_URL` | `https://mattermost.ps8.in` |

### 5. Test it
- Post a work update in #team-platform (e.g. `Passport #testing: booking flow on staging`).
- Go to **Actions → watchlist → Run workflow**. A `watch: <date> · … (Claude)` commit appears with the updated `data/tasks.json`.

### 6. Host the page (team-only)
- Go to Cloudflare → **Workers & Pages → Create → Pages → Connect to Git** and pick this repo.
  - Framework **None**, build command empty, output directory `/`.
  - Custom domain: `watch.ps8.in`.
- Go to Cloudflare **Zero Trust → Access → Applications → Add → Self-hosted**.
  - Domain: `watch.ps8.in`, plus the `*.pages.dev` preview URL.
  - Policy: **Allow** · Include → **Emails ending in** `@peakst8.club`.
  - Login: One-time PIN (and Google, if set up).
- Every `collect` commit redeploys the page in about a minute.

### 7. Switch off the old version
- Ask Arvind to turn off his two Claude scheduled tasks, `team-platform-daily-update` and `peakst8-watchlist-daily`, so nothing posts twice.

---

## How the team posts

| What | How | Example |
|---|---|---|
| New work | Say what it is and who's doing it, in plain words | `Passport: need multi-currency checkout, Jithin will take it` |
| Daily update | Reply in the 🧠 thread: project, done, next, link | `Festival: slots live · next testing · PR: <link>` |
| Stuck | Start with **Shout:** | `Shout: Passport, stuck on pricing, need Shravan` |
| Drop a request | Say it's no longer required | `Passport: multi-currency checkout is no longer required` |
| Move a stage | Add a stage tag | `#building` `#testing` `#shipped` |

- **Plain words work:** Claude reads what you mean, so tags are optional. They just make it unambiguous.
- **Type tags:** `#feature` something new · `#bug` something broken · `#improve` make it better
- **Stages:** `#requested` → `#note` → `#review` → `#techreview` → `#assigned` → `#building` → `#testing` → `#shipped`
- **Links count as proof:** GitHub PRs, Figma, Google Docs or Sheets, Notion and Claude artifacts show up as buttons on the task.

## How `collect` works

1. **Fetch:** `scripts/fetch.mjs` reads every new post in the work channels into `inbox/posts.json` (not committed). Amounts, phone numbers, emails, Meet links and signed URLs are removed here, before anything else sees the text.
2. **Claude updates:** Claude reads each post with [claude/collect-prompt.md](claude/collect-prompt.md), works out what it means, and edits `data/tasks.json`:
   - **About an existing task:** adds it to that task's timeline and updates stage, status, `next` and gaps.
   - **New work:** adds a new task, owned by the team member the post says will do it (or the poster if nobody is named). Only the eight people in `team` are ever owners; the check drops anyone else.
   - **Small talk** ("ok", "thanks", …): ignored.

   It can't run commands, use the web or edit any other file.
3. **Check:** `scripts/check.mjs` rejects the edit if settings or the team changed, a task or entry was removed, an entry isn't a fetched post, or a link wasn't in a post. An email, phone number or amount left in an entry is masked (`[email]`, `[phone]`, `[amount]`), not rejected. Then it sets `updated` and the thread map. If Claude fails or the edit is rejected, the run fails and commits nothing; `updated` stays put, so the next run reads the same posts again.
4. **Commit:** `watch: <date> · <n> updates, <n> new, <n> moved`, and the page redeploys.

Claude needs one secret: `ANTHROPIC_API_KEY` (API billing) or `CLAUDE_CODE_OAUTH_TOKEN` (a Claude subscription; create it with `claude setup-token`). Optional variable `CLAUDE_MODEL`, default `claude-opus-5-5`.

## Change things

Everything is in `data/tasks.json`:
- `config.channels`: which channels are read, and each channel's default project.
- `config.aliases`: the words that name each project ("fp", "founders peak", …).
- `team`: the eight people, with emoji and roles.
- `tasks[].keywords`: helps route posts to the right task.

## Files

```
index.html               the page (static, no build)
data/tasks.json          tasks + config: the only file the cron changes
scripts/fetch.mjs        06:00 job, step 1: new posts → inbox/posts.json (redacted)
claude/collect-prompt.md 06:00 job, step 2: Claude's instructions for updating tasks.json
scripts/check.mjs        06:00 job, step 3: reject a bad edit, stamp `updated`
scripts/lib.mjs          shared helpers (API, IST timestamp, redaction)
.github/workflows/       GitHub Actions workflows (06:00 collect, 09:00 daily-update posts)
cloudflare/              Workers (watchlist-trigger, daily-update-trigger-team-platform, daily-update-trigger-team-ems, daily-update-trigger-passport) whose crons start the workflows
claude/skill, scheduler  older versions of the jobs as Claude scheduled tasks
```

Questions: 🧭 Arvind (GTM & outreach) · 🛂 Shravan (product & design) · ⚙️ Jithin (runs it).
