// Stampa la schermata da window.DASHBOARD come l'output di un comando.
// Una misura assente si scrive "n/d", mai 0.
const D = window.DASHBOARD;
const app = document.getElementById('app');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const span = (cls, s) => `<span class="${cls}">${esc(s)}</span>`;
const dim = (s) => span('d', s);
const R = (s, n) => String(s).padEnd(n);
const L = (s, n) => String(s).padStart(n);
const val = (n) => (n === null || n === undefined ? 'n/d' : String(n));
const dayLabel = (d, opts = { day: 'numeric', month: 'short' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('it-IT', opts);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `-${-n}` : '=');
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const link = (url, text) => `<a href="${esc(url)}">${esc(text)}</a>`;
const bar = (v, of, w) => { const n = Math.min(w, Math.round((v / of) * w)); return span('g', '█'.repeat(n)) + span('f', '░'.repeat(w - n)); };

if (D) render();

function downloads() {
  // Il giorno di una release e quello dopo sono mirror e scanner: si escludono per pacchetto.
  const byDay = new Map();
  const relDays = new Set();
  const perPkg = [];
  const yesterday = addDays(D.generatedAt.slice(0, 10), -1);
  const cut30 = addDays(yesterday, -29);
  for (const [name, p] of Object.entries(D.npm || {})) {
    const excluded = new Set(p.releaseDays.flatMap((d) => [d, addDays(d, 1)]));
    p.releaseDays.forEach((d) => relDays.add(d));
    let total30 = 0;
    for (const [day, n] of p.daily) {
      if (day > yesterday) continue;
      if (!byDay.has(day)) byDay.set(day, { clean: 0, raw: 0 });
      const slot = byDay.get(day);
      slot.raw += n;
      if (!excluded.has(day)) {
        slot.clean += n;
        if (day >= cut30) total30 += n;
      }
    }
    perPkg.push({ name, latest: p.latest, total30 });
  }
  const days = [...byDay.keys()].sort();
  const sum = (from, to) => days.filter((d) => d >= from && d <= to).reduce((s, d) => s + byDay.get(d).clean, 0);
  return {
    ok: Object.keys(D.npm || {}).length === D.expectedPackages,
    any: Object.keys(D.npm || {}).length > 0,
    perPkg: perPkg.sort((a, b) => b.total30 - a.total30),
    series: days.filter((d) => d >= cut30).map((d) => ({ day: d, ...byDay.get(d), rel: relDays.has(d) })),
    last14: sum(addDays(yesterday, -13), yesterday),
    prev14: sum(addDays(yesterday, -27), addDays(yesterday, -14)),
  };
}

function traffic() {
  const today = D.generatedAt.slice(0, 10);
  const from = addDays(today, -13);
  const prevFrom = addDays(today, -27);
  const repos = [];
  let total = 0; let prev = 0; let earliest = today;
  for (const [name, t] of Object.entries(D.history.traffic || {})) {
    let views = 0;
    for (const [d, [c]] of Object.entries(t.views)) {
      if (d < earliest) earliest = d;
      if (d >= from) views += c;
      else if (d >= prevFrom) prev += c;
    }
    total += views;
    repos.push({ name, views });
  }
  const refs = new Map();
  for (const t of Object.values(D.trafficReferrers || {})) {
    for (const [r, c] of t) refs.set(r, (refs.get(r) || 0) + c);
  }
  return {
    total, prev, count: repos.length, canCompare: earliest <= prevFrom, compareFrom: addDays(earliest, 27),
    repos: repos.sort((a, b) => b.views - a.views),
    refs: [...refs].sort((x, y) => y[1] - x[1]),
  };
}

function statusBlock(dl) {
  const snaps = D.history.snapshots;
  const base = snaps[D.baselineDay];
  const today = snaps[D.generatedAt.slice(0, 10)];
  const diff = (k) => (base?.[k] == null || today?.[k] == null ? null : today[k] - base[k]);
  const dF = diff('followers');
  const dS = diff('stars');
  const gained = (dF ?? 0) + (dS ?? 0);
  // Il giudizio vale solo con tutte le misure: su dati parziali si dice che sono parziali.
  const title = dF === null || dS === null || !dl.ok ? 'dati incompleti'
    : gained < 5 && dl.last14 < 60 ? 'ancora fermo' : gained < 25 ? 'si muove' : 'in crescita';
  const errs = D.errors.length ? `\n${span('w', `! ${D.errors.length === 1 ? '1 misura fallita' : `${D.errors.length} misure fallite`}: dettagli in --all`)}` : '';
  return `<pre>${dim('stato  ')}${span('b', title)}${errs}</pre>`;
}

function audience(tr) {
  const base = D.history.snapshots[D.baselineDay];
  const since = `dal ${dayLabel(D.baselineDay)}`;
  const followers = D.profile?.followers ?? null;
  const stars = D.stars ?? null;
  const delta = (cur, b) => (cur === null || b == null ? '' : `${signed(cur - b)} ${since}`);
  const reactions = D.articles ? D.articles.reduce((s, a) => s + a.reactions, 0) : null;
  const visitNote = tr.canCompare ? `${signed(tr.total - tr.prev)} sui 14 gg prima` : `14 gg, confronto dal ${dayLabel(tr.compareFrom)}`;
  const row = (k, v, note) => `  ${R(k, 10)}${span('b', L(val(v), 5))}  ${dim(note)}`;
  return `<pre>pubblico
${row('follower', followers, delta(followers, base?.followers))}
${row('stelle', stars, delta(stars, base?.stars))}
${row('visite', tr.total, visitNote)}
${row('reazioni', reactions, D.articles ? `${D.articles.length} articoli dev.to` : '')}</pre>`;
}

function badges() {
  if (!D.badges) return `<pre>badge\n  ${span('w', '! n/d: la pagina di GitHub non ha risposto')}</pre>`;
  const P = D.profile;
  const tiers = ['', ' bronzo', ' argento', ' oro'];
  const step = (v, steps) => { const i = steps.findIndex((s) => v < s); return i < 0 ? null : { target: steps[i], tier: tiers[i] }; };
  // Soglie dalle guide della community: GitHub non le pubblica. Vedi README.
  const defs = [
    { name: 'pull shark', key: 'Pull Shark', v: P?.mergedPRs, steps: [2, 16, 128, 1024], unit: 'pr' },
    { name: 'yolo', key: 'YOLO' },
    { name: 'quickdraw', key: 'Quickdraw' },
    { name: 'starstruck', key: 'Starstruck', v: D.topRepos?.[0]?.stars, steps: [16], unit: 'stelle' },
    { name: 'galaxy brain', key: 'Galaxy Brain', v: P?.acceptedAnswers, steps: [2, 8, 16, 32], unit: 'risp.' },
    { name: 'public sponsor', key: 'Public Sponsor', v: P?.sponsoring, steps: [1], unit: 'sponsor' },
    { name: 'pair extraordinaire', key: 'Pair Extraordinaire', noMeasure: true },
  ];
  const owned = defs.filter((b) => D.badges[b.key]).length;
  const rows = defs.map((b) => {
    const has = Boolean(D.badges[b.key]);
    const box = has ? span('g', '[x]') : dim('[ ]');
    if (b.noMeasure && !has) return `  ${box} ${b.name} ${dim('non misurabile')}`;
    if (!b.steps) return `  ${box} ${b.name}`;
    if (b.v === undefined || b.v === null) return `  ${box} ${R(b.name, 18)}${dim('n/d')}`;
    const next = step(b.v, b.steps);
    if (!next) return `  ${box} ${b.name}`;
    return `  ${box} ${R(b.name + next.tier, 18)}${bar(b.v, next.target, 12)} ${dim(`${b.v}/${next.target} ${b.unit}`)}`;
  });
  return `<pre>badge ${dim(`${owned} di ${defs.length}`)}\n${rows.join('\n')}</pre>`;
}

function npm(dl) {
  if (!dl.any) return `<pre>npm\n  ${span('w', '! n/d: le API di npm non hanno risposto')}</pre>`;
  const s = dl.series;
  const max = Math.max(5, ...s.map((d) => d.clean));
  const levels = '▁▂▃▄▅▆▇█';
  const spark = s.map((d) => {
    const tip = d.rel ? `${dayLabel(d.day)}: release, ${d.raw} totali, ${d.clean} fuori dai pacchetti rilasciati` : `${dayLabel(d.day)}: ${d.clean} download`;
    const ch = d.rel ? '│' : d.clean === 0 ? '.' : levels[Math.max(0, Math.ceil((d.clean / max) * 8) - 1)];
    const cls = d.rel ? 'd' : d.clean === 0 ? 'f' : 'g';
    return `<span class="${cls}" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${ch}</span>`;
  }).join('');
  const head = dl.ok ? `fuori release ${dl.last14} in 14 gg, ${signed(dl.last14 - dl.prev14)}` : `${D.expectedPackages - Object.keys(D.npm).length} pacchetti n/d`;
  const from = s.length ? dayLabel(s[0].day) : '';
  const to = s.length ? dayLabel(s.at(-1).day) : '';
  const axis = `${from}${' '.repeat(Math.max(1, 30 - from.length - to.length))}${to}`;
  return `<pre class="spark">npm ${dim(head)}
  ${spark}  ${dim(`max ${max}/g`)}
  ${dim(axis)}  ${dim('│ release')}</pre>`;
}

function todo() {
  const closed = D.goals.filter((g) => g.done === g.of).length;
  const rows = D.goals.map((g) => {
    const box = g.done === null ? span('w', '[?]') : g.done === g.of ? span('g', '[x]') : g.done > 0 ? span('g', '[~]') : dim('[ ]');
    const note = g.done === null ? 'n/d' : g.of === 1 ? '' : `${g.done}/${g.of}`;
    return `  ${box} ${R(g.label.toLowerCase(), 28)}${dim(note)}`;
  });
  return `<pre>da fare ${dim(`${closed} di ${D.goals.length}`)}\n${rows.join('\n')}</pre>`;
}

function calendar() {
  if (!D.calendar) return `<section><pre>contributi\n  ${span('w', '! n/d: controlla il login di gh e ripeti la raccolta')}</pre></section>`;
  const values = D.calendar.flat().map(([, n]) => n).filter((n) => n > 0).sort((a, b) => a - b);
  const q = (p) => values[Math.floor((values.length - 1) * p)] ?? 0;
  const [a, b, c] = [q(0.25), q(0.5), q(0.75)];
  const glyph = (n) => (n === 0 ? null : n <= a ? '░░' : n <= b ? '▒▒' : n <= c ? '▓▓' : '██');
  const total = D.calendar.length;
  const lines = [];
  for (let day = 0; day < 7; day++) {
    let line = '';
    D.calendar.forEach((week, i) => {
      const cell = week.find(([d]) => new Date(`${d}T12:00:00Z`).getUTCDay() === day);
      const old = i < total - 22 ? ' old' : '';
      if (!cell) { line += `<span class="f${old}">  </span>`; return; }
      const [d, n] = cell;
      const tip = `${dayLabel(d, { day: 'numeric', month: 'long', year: 'numeric' })}: ${n} ${n === 1 ? 'contributo' : 'contributi'}`;
      const g = glyph(n);
      line += `<span class="${g ? 'g' : 'f'}${old}" data-tip="${esc(tip)}">${g ?? '··'}</span>`;
    });
    lines.push(line);
  }
  const sum = `${val(D.profile?.contributions)} in un anno`;
  return `<section><pre>contributi ${dim(sum)}  ${dim('meno')} ${span('f', '··')}${span('g', '░░▒▒▓▓██')} ${dim('più')}</pre>
    <pre class="cal" role="img" aria-label="${esc(`Contributi: ${sum}. Valori per mese in --all.`)}">${lines.join('\n')}</pre></section>`;
}

function allData(dl, tr) {
  const months = new Map();
  for (const [d, n] of (D.calendar || []).flat()) months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) || 0) + n);
  const P = D.profile;
  const url = `https://github.com/${encodeURIComponent(D.user)}`;
  const block = (title, rows) => `<pre>${title}\n${rows.join('\n')}</pre>`;
  return `<details><summary>$ gh-app status --all</summary>
    ${D.errors.length ? block(span('w', 'misure fallite'), D.errors.map((e) => `  ${span('w', e)}`)) : ''}
    ${P ? block('profilo', [`  ${esc(P.bio ?? '')}`, `  ${dim('pin')} ${esc((P.pinned || []).join(', '))}`]) : ''}
    ${block('visite, 14 gg', tr.repos.map((r) => `  ${link(`${url}/${r.name}`, R(r.name, 28))}${L(r.views, 5)}`))}
    ${tr.refs.length ? block('provenienza', tr.refs.slice(0, 6).map(([r, c]) => `  ${R(esc(r), 28)}${L(c, 5)}`)) : ''}
    ${dl.any ? block(`pacchetti npm ${dim('versione, fuori release in 30 gg')}`, dl.perPkg.map((p) => `  ${link(`https://www.npmjs.com/package/${p.name}`, R(p.name.replace('@fracabu/', ''), 26))}${dim(R(p.latest ?? 'n/d', 7))}${L(p.total30, 4)}`)) : ''}
    ${block('articoli dev.to', (D.articles || []).map((a) => `  ${L(a.reactions, 3)} r ${L(a.comments, 2)} c  <a href="${esc(a.url)}">${esc(a.title)}</a>`))}
    ${block('rilevazioni', Object.entries(D.history.snapshots).map(([d, s]) => `  ${d}  ${dim('follower')} ${L(val(s.followers), 4)}  ${dim('stelle')} ${L(val(s.stars), 4)}`))}
    ${block('download per giorno', dl.series.map((d) => `  ${d.day}  ${L(d.clean, 4)} ${dim(`su ${d.raw}`)}${d.rel ? dim('  release') : ''}`))}
    ${block('contributi per mese', [...months].map(([m, n]) => `  ${m}  ${L(n, 5)}`))}
    <pre>${dim('# circa 10-30 download al mese sono rumore di fondo di npm\n# soglie dei badge da guide della community: GitHub non le pubblica')}</pre>
  </details>`;
}

function render() {
  const dl = downloads();
  const tr = traffic();
  const when = new Date(D.generatedAt);
  const stale = (Date.now() - when.getTime()) / 864e5 > 3;
  const stamp = when.toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  app.innerHTML = `
    <div class="top"><pre>${span('g', `${D.user}@github`)}:~$ gh-app status</pre><pre class="${stale ? 'w' : 'd'}">${stale ? 'dati vecchi: npm run collect  ' : ''}${esc(stamp)}</pre></div>
    <section>${statusBlock(dl)}</section>
    <div class="cols">
      <div>${audience(tr)}${badges()}</div>
      <div>${npm(dl)}${todo()}</div>
    </div>
    ${calendar()}
    ${allData(dl, tr)}
    <pre style="margin-top:1em">${span('g', '$')} <span class="cursor"></span></pre>`;

  const tip = document.getElementById('tip');
  const show = (el) => {
    tip.textContent = el.dataset.tip;
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 4)}px`;
  };
  const hide = () => { tip.style.display = 'none'; };
  app.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); else hide(); });
  app.addEventListener('mouseleave', hide);
  app.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); });
  app.addEventListener('focusout', hide);
}
