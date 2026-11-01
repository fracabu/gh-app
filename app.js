// Disegna la schermata da window.DASHBOARD. Una misura assente si mostra come
// "non misurato", mai come 0.
const D = window.DASHBOARD;
const app = document.getElementById('app');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => (n === null || n === undefined ? 'non misurato' : n.toLocaleString('it-IT'));
const dayLabel = (d, opts = { day: 'numeric', month: 'short' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('it-IT', opts);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : 'nessun cambio');
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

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
    perPkg.push({ name, latest: p.latest, total30, last: p.releaseDays.at(-1) });
  }
  const days = [...byDay.keys()].sort();
  const sum = (from, to) => days.filter((d) => d >= from && d <= to).reduce((s, d) => s + byDay.get(d).clean, 0);
  return {
    byDay, relDays, perPkg: perPkg.sort((a, b) => b.total30 - a.total30),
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
  return { total, prev, count: repos.length, canCompare: earliest <= prevFrom, compareFrom: addDays(earliest, 27), repos: repos.sort((a, b) => b.views - a.views).slice(0, 3) };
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
  const npmOk = Object.keys(D.npm || {}).length === D.expectedPackages;
  const start = dF === null || dS === null || !npmOk ? 'Dati incompleti'
    : gained < 5 && dl.last14 < 60 ? 'Ancora fermo' : gained < 25 ? 'Si muove' : 'In crescita';
  const downloads = npmOk ? `${dl.last14.toLocaleString('it-IT')} download fuori dalle release in 14 giorni` : 'download non misurati';
  const f = dF === null ? 'follower non misurati' : `${signed(dF)} follower`;
  const s = dS === null ? 'stelle non misurate' : `${signed(dS)} ${Math.abs(dS) === 1 ? 'stella' : 'stelle'}`;
  const parts = base ? `${f} e ${s} dal ${dayLabel(D.baselineDay, { day: 'numeric', month: 'long' })}` : `${f}, ${s}`;
  return `${start}: ${parts}, ${downloads}.`;
}

function calendarHtml() {
  if (!D.calendar) return '<p class="empty">Calendario non misurato: controlla il login di <code>gh</code> e ripeti la raccolta.</p>';
  const values = D.calendar.flat().map(([, n]) => n).filter((n) => n > 0).sort((a, b) => a - b);
  const q = (p) => values[Math.floor((values.length - 1) * p)] ?? 0;
  const [a, b, c] = [q(0.25), q(0.5), q(0.75)];
  const level = (n) => (n === 0 ? 0 : n <= a ? 1 : n <= b ? 2 : n <= c ? 3 : 4);
  const weeks = D.calendar.map((w, i) => `<div class="week" style="--w:${i}">${w.map(([d, n]) =>
    `<div class="cell" data-l="${level(n)}" data-tip="${esc(dayLabel(d, { day: 'numeric', month: 'long', year: 'numeric' }))}: ${n} ${n === 1 ? 'contributo' : 'contributi'}"></div>`).join('')}</div>`).join('');
  const first = D.calendar[0][0][0];
  const lastW = D.calendar.at(-1);
  const summary = `${num(D.profile.contributions)} contributi dal ${dayLabel(first, { day: 'numeric', month: 'long', year: 'numeric' })} a oggi`;
  return `<figure class="calendar" style="margin:0">
    <div class="cal-grid" role="img" aria-label="${esc(summary)}. Valori per mese nella tabella in fondo alla pagina.">${weeks}</div>
    <figcaption class="cal-foot"><span>${esc(summary)}</span>
      <span class="scale" aria-hidden="true">meno&nbsp;<i style="background:var(--h0)"></i><i style="background:var(--h1)"></i><i style="background:var(--h2)"></i><i style="background:var(--h3)"></i><i style="background:var(--h4)"></i>&nbsp;più</span>
    </figcaption></figure>`;
}

function audienceHtml(dl, tr) {
  const snaps = D.history.snapshots;
  const base = snaps[D.baselineDay];
  const since = `dal ${dayLabel(D.baselineDay)}`;
  const followers = D.profile?.followers ?? null;
  const delta = (cur, b) => (cur === null || b === null || b === undefined ? '' : `${signed(cur - b)} ${since}`);
  const visitDelta = tr.canCompare ? `${signed(tr.total - tr.prev)} sui 14 giorni prima` : `confronto dal ${dayLabel(tr.compareFrom)}`;
  const refs = new Map();
  for (const t of Object.values(D.trafficReferrers || {})) {
    for (const [r, c] of t) refs.set(r, (refs.get(r) || 0) + c);
  }
  const topRefs = [...refs].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([r, c]) => `${esc(r)} ${c}`).join(', ');
  const max = Math.max(1, ...tr.repos.map((r) => r.views));
  const art = D.articles?.[0];
  const reactions = D.articles ? D.articles.reduce((s, a) => s + a.reactions, 0) : null;
  return `<section><h2>Pubblico</h2>
    <dl class="stats">
      <div><dd>${num(followers)}</dd><dt>follower<span class="delta">${delta(followers, base?.followers)}</span></dt></div>
      <div><dd>${num(D.stars)}</dd><dt>stelle<span class="delta">${delta(D.stars, base?.stars)}</span></dt></div>
      <div><dd>${num(tr.total)}</dd><dt>visite in 14 giorni a ${tr.count} repo<span class="delta">${visitDelta}</span></dt></div>
      <div><dd>${num(reactions)}</dd><dt>reazioni su dev.to<span class="delta">${D.articles ? `${D.articles.length} articoli` : ''}</span></dt></div>
    </dl>
    <ul class="rows">${tr.repos.map((r) => `<li><span class="name"><a href="https://github.com/${esc(D.user)}/${esc(r.name)}">${esc(r.name)}</a></span><span class="val">${r.views}</span><span class="track"><b style="width:${(r.views / max) * 100}%"></b></span></li>`).join('')}</ul>
    ${topRefs ? `<p class="sub" style="margin-top:8px">Arrivano da ${topRefs}.</p>` : ''}
    ${art ? `<p class="sub" style="margin-top:4px"><a href="${esc(art.url)}" title="${esc(art.title)}">Ultimo articolo</a>, ${esc(dayLabel(art.date))}: ${art.reactions} ${art.reactions === 1 ? 'reazione' : 'reazioni'}, ${art.comments} commenti.</p>` : ''}
  </section>`;
}

function badgesHtml() {
  if (!D.badges) return '<section><h2>Badge</h2><p class="empty">Badge non misurati: la pagina pubblica non ha risposto.</p></section>';
  const tierName = { default: '', bronze: 'bronzo', silver: 'argento', gold: 'oro' };
  const owned = Object.entries(D.badges);
  const earned = (n) => Boolean(D.badges[n]);
  const nextOf = (val, steps, names) => { const i = steps.findIndex((s) => val < s); return i < 0 ? null : { target: steps[i], tier: names[i] }; };
  const tiers = ['', 'bronzo', 'argento', 'oro'];
  const rows = [];
  if (D.profile) {
    const ps = nextOf(D.profile.mergedPRs, [2, 16, 128, 1024], tiers);
    if (ps) rows.push({ name: `Pull Shark ${ps.tier}`.trim(), unit: 'PR', hint: 'Pull request unite', val: D.profile.mergedPRs, target: ps.target });
    const gb = nextOf(D.profile.acceptedAnswers, [2, 8, 16, 32], tiers);
    if (gb) rows.push({ name: `Galaxy Brain ${gb.tier}`.trim(), unit: 'risposte', hint: 'Risposte accettate nelle Discussions', val: D.profile.acceptedAnswers, target: gb.target });
    if (!earned('Public Sponsor')) rows.push({ name: 'Public Sponsor', unit: 'sponsor', hint: 'Progetti che sponsorizzi', val: D.profile.sponsoring, target: 1 });
  }
  if (!earned('Starstruck') && D.topRepos?.length) {
    rows.push({ name: 'Starstruck', unit: 'stelle', hint: `Stelle su ${D.topRepos[0].name}`, val: D.topRepos[0].stars, target: 16 });
  }
  rows.sort((a, b) => b.val / b.target - a.val / a.target);
  const shelf = owned.map(([name, b]) => `<a href="https://github.com/${esc(D.user)}?tab=achievements"><img src="${esc(b.img)}" alt="" width="76" height="76">${esc(name)}${tierName[b.tier] ? ` ${tierName[b.tier]}` : ''}</a>`).join('');
  return `<section><h2>Badge <small>${owned.length} ottenuti</small></h2>
    <div class="shelf">${shelf}</div>
    <p class="block-title">Il prossimo</p>
    <ul class="rows">${rows.map((r) => `<li title="${esc(r.hint)}"><span class="name">${esc(r.name)}</span><span class="val">${r.val} di ${r.target} ${esc(r.unit)}</span><span class="track"><b style="width:${Math.min(100, (r.val / r.target) * 100)}%"></b></span></li>`).join('')}</ul>
    ${earned('Pair Extraordinaire') ? '' : '<p class="sub" style="margin-top:6px">Pair Extraordinaire non si può misurare da qui.</p>'}
  </section>`;
}

function npmHtml(dl) {
  const missing = D.expectedPackages - Object.keys(D.npm || {}).length;
  if (missing === D.expectedPackages) return '<section><h2>npm</h2><p class="empty">Download non misurati: le API di npm non hanno risposto. Ripeti la raccolta.</p></section>';
  const s = dl.series;
  const max = Math.max(5, ...s.map((d) => d.clean));
  const bars = s.map((d) => {
    const tip = d.rel
      ? `${dayLabel(d.day)}: release, ${d.raw} download totali, ${d.clean} fuori dai pacchetti rilasciati`
      : `${dayLabel(d.day)}: ${d.clean} download`;
    return `<div class="bar${d.rel ? ' rel' : ''}" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip)}"><i style="${d.rel ? '' : `height:${(d.clean / max) * 100}%`}"></i></div>`;
  }).join('');
  const delta = dl.last14 - dl.prev14;
  const rows = dl.perPkg.map((p) => `<tr><td><a href="https://www.npmjs.com/package/${esc(p.name)}">${esc(p.name.replace('@fracabu/', ''))}</a></td><td>${esc(p.latest ?? '')}</td><td>${p.total30}</td></tr>`).join('');
  return `<section><h2>npm <small>${missing ? `${missing} pacchetti non misurati` : `${dl.last14} in 14 giorni, ${signed(delta)} sui 14 prima`}</small></h2>
    <div class="bars" role="img" aria-label="Download giornalieri fuori dalle release, ultimi 30 giorni. Massimo ${max}.">${bars}</div>
    <div class="axis"><span>${s.length ? esc(dayLabel(s[0].day)) : ''}</span><span>massimo ${max} al giorno</span><span>${s.length ? esc(dayLabel(s.at(-1).day)) : ''}</span></div>
    <p class="legend"><i class="a"></i>fuori dalle release<i class="b"></i>giorno di release, escluso</p>
    <table><thead><tr><th>Pacchetto</th><th>Versione</th><th>30 giorni</th></tr></thead><tbody>${rows}</tbody></table>
  </section>`;
}

function goalsHtml() {
  const icon = {
    ok: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="7" fill="var(--mark)"/><path d="M3.8 7.2 6 9.4l4.2-4.6" fill="none" stroke="var(--bg)" stroke-width="1.8"/></svg>',
    part: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="none" stroke="var(--mark)" stroke-width="1.6"/><path d="M7 1a6 6 0 0 1 0 12z" fill="var(--mark)"/></svg>',
    no: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="none" stroke="var(--ink-2)" stroke-width="1.6"/></svg>',
    unk: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1 13 13H1z" fill="none" stroke="var(--warn)" stroke-width="1.6"/></svg>',
  };
  const closed = D.goals.filter((g) => g.done === g.of).length;
  const items = D.goals.map((g) => {
    const state = g.done === null ? 'unk' : g.done === g.of ? 'ok' : g.done > 0 ? 'part' : 'no';
    const value = g.done === null ? 'non misurato' : g.of === 1 ? '' : `${g.done} di ${g.of}`;
    const klass = state === 'ok' ? 'ok' : state === 'unk' ? 'unk' : '';
    return `<li class="${klass}">${icon[state]}<span>${esc(g.label)}</span><span class="n">${value}</span></li>`;
  }).join('');
  return `<section><h2>Da fare <small>${closed} di ${D.goals.length} chiusi</small></h2><ul class="todo">${items}</ul></section>`;
}

function tablesHtml(dl) {
  const months = new Map();
  for (const [d, n] of (D.calendar || []).flat()) months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) || 0) + n);
  const monthRows = [...months].map(([m, n]) => `<tr><td>${esc(dayLabel(`${m}-15`, { month: 'long', year: 'numeric' }))}</td><td>${n}</td></tr>`).join('');
  const dayRows = dl.series.map((d) => `<tr><td>${esc(dayLabel(d.day))}${d.rel ? ', release' : ''}</td><td>${d.clean}</td><td>${d.raw}</td></tr>`).join('');
  const snapRows = Object.entries(D.history.snapshots).map(([d, s]) => `<tr><td>${esc(dayLabel(d, { day: 'numeric', month: 'short', year: 'numeric' }))}</td><td>${s.followers ?? ''}</td><td>${s.stars ?? ''}</td></tr>`).join('');
  return `<details><summary>Vedi i dati in tabella</summary><div class="tables">
    <table><thead><tr><th>Mese</th><th>Contributi</th></tr></thead><tbody>${monthRows}</tbody></table>
    <table><thead><tr><th>Giorno</th><th>Fuori release</th><th>Totali</th></tr></thead><tbody>${dayRows}</tbody></table>
    <table><thead><tr><th>Rilevazione</th><th>Follower</th><th>Stelle</th></tr></thead><tbody>${snapRows}</tbody></table>
  </div></details>`;
}

function render() {
  const dl = downloadsByDay();
  const tr = trafficSummary();
  const when = new Date(D.generatedAt);
  const ageDays = (Date.now() - when.getTime()) / 864e5;
  const stamp = when.toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  app.innerHTML = `
    <h1 class="verdict">${esc(verdict(dl))}</h1>
    ${calendarHtml()}
    <div class="panels">${audienceHtml(dl, tr)}${badgesHtml()}${npmHtml(dl)}${goalsHtml()}</div>
    <footer>
      <span>Aggiornato il ${esc(stamp)}.${ageDays > 3 ? ' Dati vecchi: esegui <code>npm run collect</code>.' : ''}</span>
      ${tablesHtml(dl)}
      ${D.errors.length ? `<span class="err">Non misurato: ${esc(D.errors.join('; '))}.</span>` : ''}
    </footer>`;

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
