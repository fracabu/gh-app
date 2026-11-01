// Disegna la schermata da window.DASHBOARD. Una misura assente si mostra come
// "non misurato", mai come 0.
const D = window.DASHBOARD;
const app = document.getElementById('app');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => (n === null || n === undefined ? 'non misurato' : n.toLocaleString('it-IT'));
const dayLabel = (d, opts = { day: 'numeric', month: 'short' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('it-IT', opts);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : 'nessun cambio');
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const profileUrl = D ? `https://github.com/${encodeURIComponent(D.user)}` : '';

if (D) render();

function downloadsByDay() {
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
    missing: D.expectedPackages - Object.keys(D.npm || {}).length,
    perPkg: perPkg.sort((a, b) => b.total30 - a.total30),
    series: days.filter((d) => d >= cut30).map((d) => ({ day: d, ...byDay.get(d), rel: relDays.has(d) })),
    last14: sum(addDays(yesterday, -13), yesterday),
    prev14: sum(addDays(yesterday, -27), addDays(yesterday, -14)),
  };
}

function trafficSummary() {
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

function verdict(dl) {
  const snaps = D.history.snapshots;
  const base = snaps[D.baselineDay];
  const today = snaps[D.generatedAt.slice(0, 10)];
  const diff = (k) => (base?.[k] == null || today?.[k] == null ? null : today[k] - base[k]);
  const dF = diff('followers');
  const dS = diff('stars');
  const gained = (dF ?? 0) + (dS ?? 0);
  // Il giudizio vale solo con tutte le misure: su dati parziali si dice che sono parziali.
  const title = dF === null || dS === null || !dl.ok ? 'Dati incompleti'
    : gained < 5 && dl.last14 < 60 ? 'Ancora fermo' : gained < 25 ? 'Si muove' : 'In crescita';
  const f = dF === null ? 'follower non misurati' : `${signed(dF)} follower`;
  const s = dS === null ? 'stelle non misurate' : `${signed(dS)} ${Math.abs(dS) === 1 ? 'stella' : 'stelle'}`;
  const since = base ? ` dal ${dayLabel(D.baselineDay, { day: 'numeric', month: 'long' })}` : '';
  const dls = dl.ok ? `${dl.last14.toLocaleString('it-IT')} download fuori dalle release in 14 giorni` : 'Download non misurati';
  return { title, line: `${f} e ${s}${since}. ${dls}.` };
}

// ---------- Badge
function badgeRail() {
  if (!D.badges) return '<p class="warn pad">Badge non misurati: la pagina pubblica di GitHub non ha risposto. Ripeti la raccolta.</p>';
  const P = D.profile;
  const tiers = ['', 'bronzo', 'argento', 'oro'];
  const step = (val, steps) => { const i = steps.findIndex((s) => val < s); return i < 0 ? null : { target: steps[i], tier: tiers[i] }; };
  const stars = D.topRepos?.[0]?.stars ?? null;
  // Soglie dalle guide della community: GitHub non le pubblica. Vedi README.
  const defs = [
    { name: 'Pull Shark', slug: 'pull-shark', val: P?.mergedPRs, steps: [2, 16, 128, 1024], unit: 'PR unite' },
    { name: 'YOLO', slug: 'yolo', single: 'unire una PR senza revisione' },
    { name: 'Quickdraw', slug: 'quickdraw', single: 'chiudere in 5 minuti' },
    { name: 'Starstruck', slug: 'starstruck', val: stars, steps: [16], unit: `stelle su ${D.topRepos?.[0]?.name ?? ''}`, short: 'stelle' },
    { name: 'Galaxy Brain', slug: 'galaxy-brain', val: P?.acceptedAnswers, steps: [2, 8, 16, 32], unit: 'risposte accettate', short: 'risposte' },
    { name: 'Public Sponsor', slug: 'public-sponsor', val: P?.sponsoring, steps: [1], unit: 'progetti sponsorizzati', short: 'sponsor' },
    { name: 'Pair Extraordinaire', slug: 'pair-extraordinaire', unmeasured: true, single: 'non misurabile da qui' },
  ];
  const cards = defs.map((b) => {
    const owned = D.badges[b.name];
    const img = owned ? owned.img : `assets/badges/${b.slug}.png`;
    const measured = b.val !== undefined && b.val !== null;
    const next = measured && b.steps ? step(b.val, b.steps) : null;
    let status;
    if (b.steps && !measured) status = 'non misurato';
    else if (next) status = `${b.val} di ${next.target} ${b.short ?? 'PR'}${next.tier ? ` per il ${next.tier}` : ''}`;
    else if (owned) status = 'ottenuto';
    else status = b.single;
    const ring = next ? `<circle class="t" cx="50" cy="50" r="48" pathLength="100"/><circle class="v" cx="50" cy="50" r="48" pathLength="100" style="--p:${Math.min(100, (b.val / next.target) * 100)}"/>` : '';
    const title = next ? `${b.name}: ${b.val} di ${next.target} ${b.unit}` : `${b.name}: ${status}`;
    return `<li><a class="badge${owned ? '' : ' locked'}" href="${profileUrl}?tab=achievements" title="${esc(title)}">
      <span class="disc"><svg viewBox="0 0 100 100" aria-hidden="true">${ring}</svg><img src="${esc(img)}" alt=""></span>
      <b>${esc(b.name)}</b><small>${esc(status)}</small></a></li>`;
  }).join('');
  return `<ul class="rail pad">${cards}</ul>`;
}

// ---------- Numeri
function numbers(dl, tr) {
  const base = D.history.snapshots[D.baselineDay];
  const since = `dal ${dayLabel(D.baselineDay)}`;
  const followers = D.profile?.followers ?? null;
  const delta = (cur, b) => (cur === null || b == null ? '' : `${signed(cur - b)} ${since}`);
  const visit = tr.canCompare ? `${signed(tr.total - tr.prev)} sui 14 giorni prima` : `confronto dal ${dayLabel(tr.compareFrom)}`;
  const reactions = D.articles ? D.articles.reduce((s, a) => s + a.reactions, 0) : null;
  const cell = (val, label, note) => `<div class="${val === null ? 'long' : ''}"><dd>${num(val)}</dd><dt>${esc(label)}<span>${esc(note)}</span></dt></div>`;
  return `<dl class="nums">
    ${cell(followers, 'follower', delta(followers, base?.followers))}
    ${cell(D.stars ?? null, 'stelle', delta(D.stars ?? null, base?.stars))}
    ${cell(tr.total, `visite a ${tr.count} repo, 14 giorni`, visit)}
    ${cell(reactions, 'reazioni su dev.to', D.articles ? `${D.articles.length} articoli` : '')}
  </dl>`;
}

// ---------- npm
function chart(dl) {
  if (dl.missing === D.expectedPackages) return '<section class="chart"><h2>Download npm</h2><p class="warn">Download non misurati: le API di npm non hanno risposto. Ripeti la raccolta.</p></section>';
  const s = dl.series;
  const max = Math.max(5, ...s.map((d) => d.clean));
  const bars = s.map((d) => {
    const tip = d.rel
      ? `${dayLabel(d.day)}: release, ${d.raw} download totali, ${d.clean} fuori dai pacchetti rilasciati`
      : `${dayLabel(d.day)}: ${d.clean} download`;
    return `<div class="bar${d.rel ? ' rel' : ''}" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip)}"><i style="${d.rel ? '' : `height:${(d.clean / max) * 100}%`}"></i></div>`;
  }).join('');
  const head = dl.missing ? `${dl.missing} pacchetti non misurati` : `${dl.last14} in 14 giorni, ${signed(dl.last14 - dl.prev14)} sui 14 prima`;
  return `<section class="chart"><h2>Download npm <small>${esc(head)}</small></h2>
    <div class="bars" role="img" aria-label="Download giornalieri fuori dalle release, ultimi 30 giorni. Massimo ${max}.">${bars}</div>
    <div class="axis"><span>${s.length ? esc(dayLabel(s[0].day)) : ''}</span><span>massimo ${max} al giorno</span><span>${s.length ? esc(dayLabel(s.at(-1).day)) : ''}</span></div>
    <p class="key"><i class="a"></i>fuori dalle release<i class="b"></i>giorno di release, escluso</p></section>`;
}

// ---------- Da fare
function todo() {
  const icon = {
    ok: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="7" fill="var(--ink)"/><path d="M3.8 7.2 6 9.4l4.2-4.6" fill="none" stroke="var(--bg)" stroke-width="1.8"/></svg>',
    part: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="none" stroke="var(--ink)" stroke-width="1.5"/><path d="M7 1a6 6 0 0 1 0 12z" fill="var(--ink)"/></svg>',
    no: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="none" stroke="var(--ink-2)" stroke-width="1.5"/></svg>',
    unk: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1 13 13H1z" fill="none" stroke="var(--warn)" stroke-width="1.5"/></svg>',
  };
  const closed = D.goals.filter((g) => g.done === g.of).length;
  const items = D.goals.map((g) => {
    const state = g.done === null ? 'unk' : g.done === g.of ? 'ok' : g.done > 0 ? 'part' : 'no';
    const value = g.done === null ? 'non misurato' : g.of === 1 ? '' : `${g.done} di ${g.of}`;
    return `<li>${icon[state]}<span class="${state === 'ok' ? 'done' : ''}">${esc(g.label)}</span><span class="n">${value}</span></li>`;
  }).join('');
  return `<section><h2>Da fare <small>${closed} di ${D.goals.length} chiusi</small></h2><ul class="todo">${items}</ul></section>`;
}

// ---------- Calendario
function ground() {
  if (!D.calendar) return '<p class="warn pad">Calendario non misurato: controlla il login di <code>gh</code> e ripeti la raccolta.</p>';
  const values = D.calendar.flat().map(([, n]) => n).filter((n) => n > 0).sort((a, b) => a - b);
  const q = (p) => values[Math.floor((values.length - 1) * p)] ?? 0;
  const [a, b, c] = [q(0.25), q(0.5), q(0.75)];
  const level = (n) => (n === 0 ? 0 : n <= a ? 1 : n <= b ? 2 : n <= c ? 3 : 4);
  const weeks = D.calendar.map((w) => `<div class="week">${w.map(([d, n]) =>
    `<div class="cell" data-l="${level(n)}" data-tip="${esc(dayLabel(d, { day: 'numeric', month: 'long', year: 'numeric' }))}: ${n} ${n === 1 ? 'contributo' : 'contributi'}"></div>`).join('')}</div>`).join('');
  const first = D.calendar[0][0][0];
  const summary = `${num(D.profile?.contributions)} contributi dal ${dayLabel(first, { day: 'numeric', month: 'long', year: 'numeric' })} a oggi`;
  return `<figure class="ground">
    <figcaption class="pad"><span>${esc(summary)}</span>
      <span class="scale" aria-hidden="true">meno&nbsp;<i style="background:var(--h0)"></i><i style="background:var(--h1)"></i><i style="background:var(--h2)"></i><i style="background:var(--h3)"></i><i style="background:var(--h4)"></i>&nbsp;più</span></figcaption>
    <div class="cal" role="img" aria-label="${esc(summary)}. Valori per mese in Tutti i dati.">${weeks}</div></figure>`;
}

// ---------- Tutti i dati
function allData(dl, tr) {
  const table = (heads, rows) => `<table><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
  const months = new Map();
  for (const [d, n] of (D.calendar || []).flat()) months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) || 0) + n);
  const P = D.profile;
  return `<dialog id="data" aria-labelledby="data-t">
    <header><h2 id="data-t">Tutti i dati</h2><button class="ghost" id="close">Chiudi</button></header>
    ${D.errors.length ? `<p class="warn">Non misurato: ${esc(D.errors.join('; '))}.</p>` : ''}
    ${P ? `<p>${esc(P.bio ?? '')}</p><p>Pin attuali: ${esc((P.pinned || []).join(', '))}.</p>` : ''}
    <h3>Visite ai repo, 14 giorni</h3>
    ${table(['Repo', 'Visite'], tr.repos.map((r) => `<tr><td><a href="${profileUrl}/${esc(r.name)}">${esc(r.name)}</a></td><td>${r.views}</td></tr>`))}
    ${tr.refs.length ? `<p>Arrivano da ${tr.refs.slice(0, 5).map(([r, c]) => `${esc(r)} ${c}`).join(', ')}.</p>` : ''}
    <h3>Pacchetti npm</h3>
    ${table(['Pacchetto', 'Versione', 'Fuori release, 30 giorni'], dl.perPkg.map((p) => `<tr><td><a href="https://www.npmjs.com/package/${esc(p.name)}">${esc(p.name.replace('@fracabu/', ''))}</a></td><td>${esc(p.latest ?? '')}</td><td>${p.total30}</td></tr>`))}
    <p>Circa 10-30 download al mese sono rumore di fondo di npm.</p>
    <h3>Articoli su dev.to</h3>
    ${table(['Articolo', 'Reazioni', 'Commenti'], (D.articles || []).map((a) => `<tr><td><a href="${esc(a.url)}">${esc(a.title)}</a></td><td>${a.reactions}</td><td>${a.comments}</td></tr>`))}
    <h3>Rilevazioni</h3>
    ${table(['Giorno', 'Follower', 'Stelle'], Object.entries(D.history.snapshots).map(([d, s]) => `<tr><td>${esc(dayLabel(d, { day: 'numeric', month: 'short', year: 'numeric' }))}</td><td>${s.followers ?? ''}</td><td>${s.stars ?? ''}</td></tr>`))}
    <h3>Download per giorno</h3>
    ${table(['Giorno', 'Fuori release', 'Totali'], dl.series.map((d) => `<tr><td>${esc(dayLabel(d.day))}${d.rel ? ', release' : ''}</td><td>${d.clean}</td><td>${d.raw}</td></tr>`))}
    <h3>Contributi per mese</h3>
    ${table(['Mese', 'Contributi'], [...months].map(([m, n]) => `<tr><td>${esc(dayLabel(`${m}-15`, { month: 'long', year: 'numeric' }))}</td><td>${n}</td></tr>`))}
    <p>Le soglie dei badge vengono da guide della community: GitHub non le pubblica.</p>
  </dialog>`;
}

function render() {
  const dl = downloadsByDay();
  const tr = trafficSummary();
  const v = verdict(dl);
  const when = new Date(D.generatedAt);
  const stale = (Date.now() - when.getTime()) / 864e5 > 3;
  const stamp = when.toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const avatar = D.profile?.avatar ? `<img src="${esc(D.profile.avatar)}" alt="">` : '';
  app.innerHTML = `
    <div class="top pad">
      <a class="who" href="${profileUrl}">${avatar}${esc(D.user)}</a>
      <div class="right">
        <span class="${stale ? 'warn' : ''}">${stale ? 'Dati vecchi, esegui npm run collect. ' : ''}Aggiornato il ${esc(stamp)}</span>
        <button class="ghost" id="open">Tutti i dati</button>
      </div>
    </div>
    <div class="hero pad">
      <h1>${esc(v.title)}.</h1>
      <p>${esc(v.line)}${D.errors.length ? ` <span class="warn">${D.errors.length === 1 ? '1 misura fallita' : `${D.errors.length} misure fallite`}, dettagli in Tutti i dati.</span>` : ''}</p>
    </div>
    ${badgeRail()}
    <div class="lower pad">${numbers(dl, tr)}${chart(dl)}${todo()}</div>
    ${ground()}
    ${allData(dl, tr)}`;

  const dialog = document.getElementById('data');
  document.getElementById('open').addEventListener('click', () => dialog.showModal());
  document.getElementById('close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  const tip = document.getElementById('tip');
  const show = (el) => {
    tip.textContent = el.dataset.tip;
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 6)}px`;
  };
  const hide = () => { tip.style.display = 'none'; };
  app.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); else hide(); });
  app.addEventListener('mouseleave', hide);
  app.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); });
  app.addEventListener('focusout', hide);
}
