// Raccoglie le metriche del profilo e scrive:
//   data/history.json  storico che cresce (GitHub tiene il traffico solo 14 giorni)
//   data/dashboard.js  i dati che legge index.html, anche aperto da file://
//
// Regola: una misura fallita resta null e finisce in `errors`. Mai 0 al suo posto:
// nella schermata "non misurato" e "zero" devono restare due cose diverse.
import { execFile } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(await readFile(path.join(ROOT, 'config.json'), 'utf8'));
const USER = cfg.user;
const errors = [];
const today = new Date().toISOString().slice(0, 10);

function daysAgo(n, from = today) {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

async function attempt(label, fn) {
  try {
    return await fn();
  } catch (e) {
    errors.push(`${label}: ${String(e.message || e).split('\n')[0].slice(0, 160)}`);
    return null;
  }
}

// Reti e API sbagliano ogni tanto: tre tentativi prima di dichiarare "non misurato".
// Un 404 e una risposta, non un guasto, quindi non si ripete.
async function withRetry(fn) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (/404|Not Found/.test(`${e.message} ${e.stderr ?? ''}`)) throw e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw last;
}

async function gh(args) {
  const { stdout } = await withRetry(() => run('gh', args, { maxBuffer: 64 * 1024 * 1024 }));
  return stdout;
}
const api = async (p) => JSON.parse(await gh(['api', p]));

async function graphql(query) {
  const res = JSON.parse(await gh(['api', 'graphql', '-f', `query=${query}`]));
  if (res.errors) throw new Error(res.errors[0].message);
  return res.data;
}

// 404 = il file non c'e (risposta valida), ogni altro errore = non misurato
async function fileText(repo, file) {
  try {
    const r = await api(`repos/${USER}/${repo}/contents/${file}`);
    return Buffer.from(r.content, 'base64').toString('utf8');
  } catch (e) {
    if (/404|Not Found/.test(String(e.message) + String(e.stderr))) return null;
    throw e;
  }
}

async function http(url, asText = false) {
  return withRetry(async () => {
    const r = await fetch(url, { headers: { 'user-agent': `${USER}-gh-app-metrics` } });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
    return asText ? r.text() : r.json();
  });
}

// ---------- GitHub: profilo e repo
const GQL = `query {
  user(login: "${USER}") {
    followers { totalCount } following { totalCount }
    bio websiteUrl avatarUrl
    pullRequests(states: MERGED) { totalCount }
    repositoryDiscussionComments(onlyAnswers: true) { totalCount }
    sponsoring { totalCount }
    pinnedItems(first: 6, types: REPOSITORY) { nodes { ... on Repository { name } } }
    contributionsCollection {
      restrictedContributionsCount
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
  }
}`;
const profile = await attempt('profilo GraphQL', () => graphql(GQL).then((d) => d.user));

const repos = await attempt('elenco repo', async () => {
  const out = await gh(['api', `users/${USER}/repos?per_page=100&type=owner`, '--paginate', '--slurp']);
  return JSON.parse(out).flat();
});
const stars = repos ? repos.reduce((s, r) => s + r.stargazers_count, 0) : null;
const forks = repos ? repos.reduce((s, r) => s + r.forks_count, 0) : null;
const topRepos = repos
  ? [...repos].sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 5)
      .map((r) => ({ name: r.name, stars: r.stargazers_count }))
  : null;

// ---------- Traffico: i repo tracciati piu i piu stellati
const tracked = [...new Set([...cfg.trafficRepos, ...(topRepos || []).map((r) => r.name)])];
const traffic = {};
await Promise.all(tracked.map((name) => attempt(`traffico ${name}`, async () => {
  const [views, clones, refs] = await Promise.all([
    api(`repos/${USER}/${name}/traffic/views`),
    api(`repos/${USER}/${name}/traffic/clones`),
    api(`repos/${USER}/${name}/traffic/popular/referrers`),
  ]);
  traffic[name] = {
    views: views.views.map((d) => [d.timestamp.slice(0, 10), d.count, d.uniques]),
    clones: clones.clones.map((d) => [d.timestamp.slice(0, 10), d.count, d.uniques]),
    referrers: refs.map((r) => [r.referrer, r.count, r.uniques]),
  };
})));

// ---------- Badge: GitHub non ha un'API, si legge la pagina pubblica
const badges = await attempt('pagina badge', async () => {
  const html = await http(`https://github.com/${USER}?tab=achievements`, true);
  const found = {};
  for (const m of html.matchAll(/<img src="([^"]+)"[^>]*alt="Achievement: ([^"]+)"/g)) {
    // Il livello sta nel nome dell'immagine: pull-shark-default, -bronze, -silver, -gold
    const tier = m[1].match(/-(default|bronze|silver|gold)-/)?.[1] ?? 'default';
    if (!found[m[2]]) found[m[2]] = { img: m[1], tier };
  }
  if (!Object.keys(found).length) throw new Error('nessun badge riconosciuto: pagina cambiata?');
  return found;
});

// ---------- npm: separa i download "da release" dal resto
const npmStart = daysAgo(90);
const npmPkgs = {};
await Promise.all(cfg.packages.map((p) => attempt(`npm ${p.npm}`, async () => {
  const [range, reg] = await Promise.all([
    http(`https://api.npmjs.org/downloads/range/${npmStart}:${today}/${p.npm}`),
    http(`https://registry.npmjs.org/${p.npm.replace('/', '%2F')}`),
  ]);
  const releaseDays = Object.entries(reg.time)
    .filter(([k]) => !['created', 'modified'].includes(k))
    .map(([, v]) => v.slice(0, 10));
  npmPkgs[p.npm] = {
    repo: p.repo,
    latest: reg['dist-tags']?.latest ?? null,
    releaseDays: [...new Set(releaseDays)].sort(),
    daily: range.downloads.map((d) => [d.day, d.downloads]),
  };
})));

// ---------- dev.to: solo API pubblica, nessuna chiave
const articles = await attempt('dev.to', async () => {
  const a = await http(`https://dev.to/api/articles?username=${USER}&per_page=30`);
  return a.map((x) => ({
    title: x.title, url: x.url, date: x.published_at.slice(0, 10),
    reactions: x.public_reactions_count, comments: x.comments_count,
  }));
});

// ---------- Traguardi: ciascuno verificato sul posto, null se non misurabile
const plugins = cfg.packages.map((p) => p.repo);
const pinned = profile ? profile.pinnedItems.nodes.map((n) => n.name) : null;
const texts = {};
await Promise.all(plugins.map((r) => attempt(`README ${r}`, async () => {
  const [readme, depYml, depYaml, wf] = await Promise.all([
    fileText(r, 'README.md'),
    fileText(r, '.github/dependabot.yml'),
    fileText(r, '.github/dependabot.yaml'),
    attempt(`workflow ${r}`, async () => {
      const list = await api(`repos/${USER}/${r}/contents/.github/workflows`).catch(() => []);
      const all = await Promise.all(list.map((f) => fileText(r, f.path)));
      return all.join('\n');
    }),
  ]);
  texts[r] = { readme, dependabot: depYml !== null || depYaml !== null, workflows: wf };
})));
const measured = plugins.filter((r) => texts[r]);
const countIf = (fn) => (measured.length === plugins.length ? measured.filter(fn).length : null);

const profileReadme = await attempt('README profilo', () => fileText(USER, 'README.md'));
const ecosystem = await attempt('Ecosystem Fastify', () =>
  http('https://raw.githubusercontent.com/fastify/fastify/main/docs/Guides/Ecosystem.md', true));
const envRun = await attempt('CI env-checkup', async () => {
  const r = await api(`repos/${USER}/env-checkup/actions/runs?per_page=1&branch=main`);
  return r.workflow_runs[0]?.conclusion ?? null;
});
const totalPlugins = plugins.length;
const niche = cfg.nichePlugins;
const inEcosystem = ecosystem === null ? null
  : niche.filter((n) => ecosystem.includes(`/${USER}/${n}`)).length;

const goals = [
  { id: 'pin-kdp', label: 'Fissa claude-kdp-agents', done: pinned ? +pinned.includes('claude-kdp-agents') : null, of: 1 },
  { id: 'pin-rfc', label: 'Fissa fastify-rfc9457', done: pinned ? +pinned.includes('fastify-rfc9457') : null, of: 1 },
  // Solo la riga sul cliente: la sezione "Trading & MQL5" del README e un'altra cosa
  { id: 'trading', label: 'Togli la riga sul trading', done: profileReadme === null ? null : +!/trading system for a private trader/i.test(profileReadme), of: 1 },
  { id: 'publish', label: 'Trusted publishing', done: countIf((r) => /npm stage publish/.test(texts[r].workflows || '')), of: totalPlugins },
  { id: 'dependabot', label: 'Dependabot', done: countIf((r) => texts[r].dependabot), of: totalPlugins },
  { id: 'options', label: 'Opzioni nei README', done: countIf((r) => /^#{1,3}\s.*(options|opzioni|api)\b/im.test(texts[r].readme || '')), of: totalPlugins },
  { id: 'ecosystem', label: 'Elenco ufficiale Fastify', done: inEcosystem, of: niche.length },
  { id: 'env-ci', label: 'CI verde su env-checkup', done: envRun === null ? null : +(envRun === 'success'), of: 1 },
];

// ---------- Storico: si fonde per giorno, il valore piu recente vince
const histPath = path.join(ROOT, 'data', 'history.json');
await mkdir(path.dirname(histPath), { recursive: true });
let history;
try {
  history = JSON.parse(await readFile(histPath, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
  history = { snapshots: {}, traffic: {} };
}
for (const [day, snap] of Object.entries(cfg.seedSnapshots || {})) history.snapshots[day] ||= snap;
const previous = history.snapshots[today] || {};
const keep = (v, k) => (v === null || v === undefined ? previous[k] ?? null : v);
history.snapshots[today] = {
  followers: keep(profile?.followers.totalCount, 'followers'),
  stars: keep(stars, 'stars'),
  forks: keep(forks, 'forks'),
  publicRepos: keep(repos?.filter((r) => !r.private).length, 'publicRepos'),
};
for (const [name, t] of Object.entries(traffic)) {
  const h = (history.traffic[name] ||= { views: {}, clones: {} });
  for (const [d, c, u] of t.views) h.views[d] = [c, u];
  for (const [d, c, u] of t.clones) h.clones[d] = [c, u];
}
history.snapshots = Object.fromEntries(Object.entries(history.snapshots).sort());
await writeFile(histPath, `${JSON.stringify(history, null, 1)}\n`);

// ---------- Uscita per la schermata
const calendar = profile
  ? profile.contributionsCollection.contributionCalendar.weeks
      .map((w) => w.contributionDays.map((d) => [d.date, d.contributionCount]))
  : null;
// Il giorno record pesa spesso piu di tutto il resto: si dice da dove viene
const peak = calendar ? calendar.flat().reduce((m, d) => (d[1] > m[1] ? d : m), ['', 0]) : null;
const peakRepo = peak?.[1] ? await attempt('giorno record', async () => {
  const d = await graphql(`query { user(login: "${USER}") { contributionsCollection(from: "${peak[0]}T00:00:00Z", to: "${peak[0]}T23:59:59Z") {
    commitContributionsByRepository(maxRepositories: 1) { repository { name createdAt } contributions { totalCount } } } } }`);
  const top = d.user.contributionsCollection.commitContributionsByRepository[0];
  return top ? { name: top.repository.name, commits: top.contributions.totalCount, created: top.repository.createdAt.slice(0, 10) } : null;
}) : null;

const out = {
  generatedAt: new Date().toISOString(),
  peak: peak?.[1] ? { day: peak[0], count: peak[1], repo: peakRepo } : null,
  user: USER,
  baselineDay: cfg.baselineDay,
  expectedPackages: cfg.packages.length,
  trafficReferrers: Object.fromEntries(Object.entries(traffic).map(([n, t]) => [n, t.referrers])),
  errors,
  profile: profile && {
    followers: profile.followers.totalCount,
    bio: profile.bio,
    website: profile.websiteUrl,
    avatar: profile.avatarUrl,
    pinned,
    mergedPRs: profile.pullRequests.totalCount,
    acceptedAnswers: profile.repositoryDiscussionComments.totalCount,
    sponsoring: profile.sponsoring.totalCount,
    contributions: profile.contributionsCollection.contributionCalendar.totalContributions,
  },
  stars, forks, topRepos, calendar, badges,
  npm: npmPkgs,
  articles,
  goals,
  history,
};
await writeFile(path.join(ROOT, 'data', 'dashboard.js'), `window.DASHBOARD = ${JSON.stringify(out)};\n`);
console.log(`ok ${today}: ${errors.length} misure fallite`);
for (const e of errors) console.log(` - ${e}`);
