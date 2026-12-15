// Runs on the cron in its wrangler config and asks GitHub to start one workflow (workflow_dispatch).
// The job itself still runs on GitHub Actions: this only decides *when* it starts.
// Several Workers share this file, one per config:
//   wrangler.toml              → watchlist-trigger     06:00 IST → watchlist.yml
//   daily-update-team-platform.wrangler.toml → daily-update-trigger-team-platform  09:00 IST → daily-update-team-platform.yml
//   daily-update-team-ems.wrangler.toml → daily-update-trigger-team-ems  09:00 IST → daily-update-team-ems.yml
//   daily-update-passport.wrangler.toml → daily-update-trigger-passport  09:00 IST → daily-update-passport.yml

const MAX_ATTEMPTS = 3;

export default {
  async scheduled(event, env, ctx) {
    await dispatch(env);
  },
};

async function dispatch(env) {
  if (!env.GH_TOKEN) throw new Error('GH_TOKEN secret is not set: run `npx wrangler secret put GH_TOKEN`');
  const url = `https://api.github.com/repos/${env.GH_REPO}/actions/workflows/${env.GH_WORKFLOW}/dispatches`;
  let lastError;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.GH_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'internal-scheduler-trigger',
        },
        body: JSON.stringify({ ref: env.GH_REF }),
      });
      if (res.status === 204) {
        console.log(`Started ${env.GH_WORKFLOW} on ${env.GH_REF} (attempt ${attempt})`);
        return;
      }
      lastError = new Error(`${env.GH_WORKFLOW}: GitHub returned ${res.status} ${(await res.text()).slice(0, 500)}`);
      // 401/403/404/422 = bad token, missing permission or wrong file/branch: retrying won't help.
      if (res.status < 500 && res.status !== 429) break;
    } catch (err) {
      lastError = err; // network error: worth a retry
    }
    if (attempt < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, attempt * 5000));
  }
  // Throwing marks the cron run as failed in the Cloudflare dashboard (Workers → <worker> → Logs).
  throw lastError;
}
