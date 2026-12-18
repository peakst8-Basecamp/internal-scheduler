// 9 PM job, step 3: check Claude's edit of data/tasks.json against the last committed version and the fetched
// posts, then stamp `updated` and the thread map. Exits 1 (and changes nothing) if the edit breaks a rule, so the
// workflow fails without committing. Usage: node scripts/check.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { load, save, EMAIL_RE, PHONE_RE, MONEY_RE } from './lib.mjs';

const inbox = JSON.parse(fs.readFileSync(new URL('../inbox/posts.json', import.meta.url), 'utf8'));
const before = JSON.parse(execFileSync('git', ['show', 'HEAD:data/tasks.json'], { encoding: 'utf8' }));
let d;
try { d = load(); } catch (e) { fail([`data/tasks.json is not valid JSON: ${e.message}`]); }

const errors = [];
const err = (m) => errors.length < 30 && errors.push(m);
const posts = new Map(inbox.posts.map((p) => [p.id, p]));
const fetchedUrls = new Set(inbox.posts.flatMap((p) => p.refs.map((r) => r.url)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1. Settings and team are not Claude's to change.
for (const k of ['config', 'team', 'stages', 'workstreams', 'mm']) if (!same(before[k], d[k])) err(`"${k}" was changed`);
if (!Array.isArray(d.tasks)) fail(['"tasks" is missing']);

// 2. Nothing already recorded is lost: every task and every timeline entry stays on the same task.
const byId = new Map(d.tasks.map((t) => [t.id, t]));
const oldLinks = new Map(), oldUrls = new Set(); // task id → post ids it already had (a post may sit on two tasks)
for (const t of before.tasks) {
  oldLinks.set(t.id, new Set((t.timeline || []).map((e) => e.link)));
  const now = byId.get(t.id);
  if (!now) { err(`task ${t.id} was removed`); continue; }
  const kept = (now.timeline || []).map((e) => e.link);
  for (const e of t.timeline || []) if (!kept.includes(e.link)) err(`${t.id}: timeline entry ${e.link} was removed`);
  for (const r of [...(t.links || []), ...(t.timeline || []).flatMap((e) => e.refs || [])]) oldUrls.add(r.url);
  if (t.product_note) oldUrls.add(t.product_note);
}

// 3. Every task has the shape the page needs.
const STAGES = new Set(d.stages), WS = new Set(d.workstreams.map((w) => w.id));
const STATUS = new Set(['on-track', 'at-risk', 'stalled', 'blocked', 'shipped', 'discarded']), TYPES = new Set(['feature', 'improvement', 'bug']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ids = new Set(), added = [], maskedEntries = [], fixes = [];
const TEAM = new Set(d.team.map((m) => m.user)); // the only people a task can be owned by
const MASKS = [[EMAIL_RE, '[email]'], [PHONE_RE, '[phone]'], [MONEY_RE, '[amount]']];
const mask = (text) => MASKS.reduce((t, [re, label]) => (re.lastIndex = 0, t.replace(re, label)), text);
for (const t of d.tasks) {
  const at = t.id || '(no id)';
  if (!/^PS-\d+$/.test(t.id || '') || ids.has(t.id)) err(`${at}: id missing, malformed or duplicated`);
  ids.add(t.id);
  if (!t.title || typeof t.title !== 'string') err(`${at}: no title`);
  if (!TYPES.has(t.type)) err(`${at}: type "${t.type}"`);
  if (!WS.has(t.workstream)) err(`${at}: workstream "${t.workstream}"`);
  // Owners are team members only: anyone else is dropped, not rejected. A task left with no team owner fails.
  if (Array.isArray(t.owners)) {
    const keep = [...new Set(t.owners.filter((o) => TEAM.has(o)))];
    if (keep.length !== t.owners.length) { fixes.push(`${at}: owners ${t.owners.join(',')} → ${keep.join(',') || 'none'}`); t.owners = keep; }
  }
  if (!Array.isArray(t.owners) || !t.owners.length) err(`${at}: no owner from the team`);
  if (!STAGES.has(t.stage)) err(`${at}: stage "${t.stage}"`);
  if (!STATUS.has(t.status)) err(`${at}: status "${t.status}"`);
  if (!Array.isArray(t.timeline) || !Array.isArray(t.gaps || [])) err(`${at}: timeline/gaps must be lists`);
  if (t.last_activity && !DATE.test(t.last_activity)) err(`${at}: last_activity "${t.last_activity}"`);

  // 4. New entries must come from a fetched post, once, cleaned. New links must be ones people actually posted.
  const had = oldLinks.get(t.id) || new Set(), fresh = new Set();
  for (const e of t.timeline || []) {
    if (had.has(e.link)) continue;
    if (fresh.has(e.link)) err(`${at}: post ${e.link} added twice`);
    fresh.add(e.link); added.push(e.link);
    if (!posts.has(e.link)) err(`${at}: entry ${e.link} is not one of the fetched posts`);
    if (!DATE.test(e.date || '')) err(`${at}: entry ${e.link} date "${e.date}"`);
    let text = String(e.text || '').trim();
    if (!text) err(`${at}: entry ${e.link} text is empty`);
    if (text.length > 200) { text = e.text = text.slice(0, 199).trimEnd() + '…'; fixes.push(`${at}: entry ${e.link} trimmed to 200 chars`); }
    // An email, phone number or amount is masked, not rejected: the rest of the entry is still worth keeping.
    const masked = mask(text);
    if (masked !== text) { e.text = masked; maskedEntries.push(`${at} ${e.link}`); }
  }
  const urls = [...(t.links || []), ...(t.timeline || []).flatMap((e) => e.refs || [])].map((r) => r.url);
  if (t.product_note) urls.push(t.product_note);
  for (const u of urls) if (!oldUrls.has(u) && !fetchedUrls.has(u)) err(`${at}: link ${String(u).slice(0, 80)} was not in any fetched post`);
}

if (errors.length) fail(errors);

// Passed: remember which thread belongs to which task, and where the next run starts reading.
d.threads ||= {};
for (const t of d.tasks) for (const e of t.timeline) {
  const p = posts.get(e.link);
  if (p) d.threads[p.root_id || p.id] = t.id;
}
d.updated = inbox.until;
save(d);

const created = d.tasks.filter((t) => !before.tasks.some((o) => o.id === t.id)).map((t) => `${t.id} ${t.title}`);
const moved = d.tasks.flatMap((t) => { const o = before.tasks.find((x) => x.id === t.id); return o && o.stage !== t.stage ? [`${t.id}: ${o.stage} → ${t.stage}`] : []; });
console.log(`check: ok · ${added.length} updates, ${created.length} new, ${moved.length} moved`);
if (maskedEntries.length) console.log(`check: masked an email, phone or amount in ${maskedEntries.join(', ')}`);
for (const f of fixes) console.log(`check: fixed ${f}`);
fs.writeFileSync(new URL('../inbox/commit.txt', import.meta.url),
  `${added.length} updates, ${created.length} new, ${moved.length} moved (Claude)\n\n` +
  [...created.map((c) => 'new  ' + c), ...moved.map((m) => 'move ' + m)].join('\n') + '\n');

function fail(list) {
  console.error('check: Claude\'s edit was rejected:\n- ' + list.join('\n- '));
  process.exit(1);
}
