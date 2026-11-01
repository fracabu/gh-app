// Cruscotto di telemetria da window.DASHBOARD. Ogni numero e ogni filo vengono da dati
// misurati: niente valori decorativi. Una misura assente si scrive N/D, mai 0.
const D = window.DASHBOARD;
const app = document.getElementById('app');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = (n) => (n === null || n === undefined ? 'N/D' : String(n));
const dayLabel = (d, opts = { day: '2-digit', month: 'short' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('it-IT', opts);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `-${-n}` : '=');
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const today = D ? D.generatedAt.slice(0, 10) : '';
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

if (D) render();

// ---------- Calcoli
function downloads() {
  // Il giorno di una release e quello dopo sono mirror e scanner: si escludono per pacchetto.
  const byDay = new Map();
  const relDays = new Set();
  const perPkg = [];
  const yesterday = addDays(today, -1);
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
      if (!excluded.has(day)) { slot.clean += n; if (day >= cut30) total30 += n; }
    }
    perPkg.push({ name, latest: p.latest, total30 });
  }
  const days = [...byDay.keys()].sort();
  const sum = (from, to) => days.filter((d) => d >= from && d <= to).reduce((s, d) => s + byDay.get(d).clean, 0);
  return {
    ok: Object.keys(D.npm || {}).length === D.expectedPackages,
    any: Object.keys(D.npm || {}).length > 0,
    relDays,
    perPkg: perPkg.sort((a, b) => b.total30 - a.total30),
    series: days.filter((d) => d >= cut30).map((d) => ({ day: d, ...byDay.get(d), rel: relDays.has(d) })),
    last14: sum(addDays(yesterday, -13), yesterday),
    prev14: sum(addDays(yesterday, -27), addDays(yesterday, -14)),
  };
}

function traffic() {
  const from = addDays(today, -13);
  const prevFrom = addDays(today, -27);
  const repos = [];
  const views = new Map(); const clones = new Map();
  let total = 0; let prev = 0; let earliest = today;
  for (const [name, t] of Object.entries(D.history.traffic || {})) {
    let v = 0;
    for (const [d, [c]] of Object.entries(t.views)) {
      if (d < earliest) earliest = d;
      if (d >= from) { v += c; views.set(d, (views.get(d) || 0) + c); } else if (d >= prevFrom) prev += c;
    }
    for (const [d, [c]] of Object.entries(t.clones)) if (d >= from) clones.set(d, (clones.get(d) || 0) + c);
    total += v;
    repos.push({ name, views: v });
  }
  const refs = new Map();
  for (const t of Object.values(D.trafficReferrers || {})) for (const [r, c] of t) refs.set(r, (refs.get(r) || 0) + c);
  const days = Array.from({ length: 14 }, (_, i) => addDays(from, i));
  return {
    total, prev, count: repos.length, canCompare: earliest <= prevFrom, compareFrom: addDays(earliest, 27),
    repos: repos.sort((a, b) => b.views - a.views),
    refs: [...refs].sort((x, y) => y[1] - x[1]),
    days, views: days.map((d) => views.get(d) || 0), clones: days.map((d) => clones.get(d) || 0),
  };
}

function status(dl) {
  const snaps = D.history.snapshots;
  const base = snaps[D.baselineDay];
  const now = snaps[today];
  const diff = (k) => (base?.[k] == null || now?.[k] == null ? null : now[k] - base[k]);
  const dF = diff('followers'); const dS = diff('stars');
  const gained = (dF ?? 0) + (dS ?? 0);
  // Il giudizio vale solo con tutte le misure: su dati parziali si dice che sono parziali.
  const title = dF === null || dS === null || !dl.ok ? 'DATI INCOMPLETI'
    : gained < 5 && dl.last14 < 60 ? 'ANCORA FERMO' : gained < 25 ? 'SI MUOVE' : 'IN CRESCITA';
  return { title, dF, dS };
}

function calendarStats() {
  const days = (D.calendar || []).flat().filter(([d]) => d <= today);
  let best = null; let run = 0; let longest = 0; let active = 0;
  for (const [d, n] of days) {
    if (n > 0) { active++; run++; longest = Math.max(longest, run); } else run = 0;
    if (!best || n > best[1]) best = [d, n];
  }
  return { days, best, active, longest };
}

// ---------- Pannelli
function chips(tr) {
  const failed = (s) => D.errors.some((e) => e.startsWith(s));
  const list = [
    ['gh.graphql', Boolean(D.profile)],
    ['repos.list', D.stars !== null && D.stars !== undefined],
    [`traffic.api ${tr.count}`, !failed('traffico')],
    ['badges.scrape', Boolean(D.badges)],
    [`npm.range ${Object.keys(D.npm || {}).length}/${D.expectedPackages}`, Object.keys(D.npm || {}).length === D.expectedPackages],
    ['devto.api', Boolean(D.articles)],
    ['fastify.ecosystem', !failed('Ecosystem')],
    ['goals.audit', D.goals.every((g) => g.done !== null)],
  ];
  return `<div class="chips">${list.map(([n, ok]) => `<span class="chip ${ok ? 'ok' : 'ko'}" title="${ok ? 'Misura riuscita' : 'Misura fallita'}">${esc(n)}</span>`).join('')}<button class="chip btn up" id="open">--all</button></div>`;
}

function readout(tr, cal) {
  const base = D.history.snapshots[D.baselineDay];
  const followers = D.profile?.followers ?? null;
  const stars = D.stars ?? null;
  const dl = (cur, b) => (cur === null || b == null ? '' : ` <span class="t">${signed(cur - b)}</span>`);
  const reactions = D.articles ? D.articles.reduce((s, a) => s + a.reactions, 0) : null;
  const r = (k, v, x = '') => `<div><span class="d up">${k}</span><b>${esc(val(v))}${x}</b></div>`;
  return `<section class="panel"><h2><span>Telemetry readout</span><span>vs ${esc(dayLabel(D.baselineDay))}</span></h2><div class="read">
    ${r('Follower', followers, dl(followers, base?.followers))}${r('Stelle', stars, dl(stars, base?.stars))}
    ${r('Visite 14g', tr.total)}${r('Merged PR', D.profile?.mergedPRs)}
    ${r('Contributi', D.profile?.contributions)}${r('Giorni attivi', cal.active || null)}
    ${r('Reazioni', reactions)}${r('Senza picco', D.peak && D.profile ? D.profile.contributions - D.peak.count : null)}
  </div></section>`;
}

function npmPanel(dl) {
  if (!dl.any) return '<section class="panel"><h2>npm downloads</h2><p class="p">N/D: le API di npm non hanno risposto.</p></section>';
  const s = dl.series;
  const max = Math.max(5, ...s.map((d) => d.clean));
  const bars = s.map((d) => {
    const tip = d.rel ? `${dayLabel(d.day)}: release, ${d.raw} totali, ${d.clean} fuori dai pacchetti rilasciati` : `${dayLabel(d.day)}: ${d.clean} download`;
    return `<span class="${d.rel ? 'rel' : ''}" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip)}"><i style="${d.rel ? '' : `height:${(d.clean / max) * 100}%`}"></i></span>`;
  }).join('');
  const head = dl.ok ? `${dl.last14} / 14g ${signed(dl.last14 - dl.prev14)}` : 'parziale';
  return `<section class="panel"><h2><span>npm fuori release | 30g</span><b class="a">${esc(head)}</b></h2>
    <div class="bars" role="img" aria-label="Download giornalieri fuori dalle release, massimo ${max}">${bars}</div>
    <div class="axis"><span>${s.length ? esc(dayLabel(s[0].day)) : ''}</span><span>max ${max}/g <span class="p">| release</span></span><span>${s.length ? esc(dayLabel(s.at(-1).day)) : ''}</span></div></section>`;
}

function repoPanel(tr) {
  const top = tr.repos.slice(0, 5);
  const max = Math.max(1, ...top.map((r) => r.views));
  return `<section class="panel repo"><h2><span>Visite per repo | 14g</span><b class="t">${tr.total}</b></h2>${top.map((r) =>
    `<div class="hrow"><a class="n" href="https://github.com/${esc(D.user)}/${esc(r.name)}">${esc(r.name)}</a><div class="track"><i style="width:${(r.views / max) * 100}%"></i></div><div class="val">${r.views}</div></div>`).join('')}</section>`;
}

function cyclePanel() {
  const closed = D.goals.filter((g) => g.done === g.of).length;
  const rows = D.goals.map((g) => {
    const pct = g.done === null ? 0 : (g.done / g.of) * 100;
    const st = g.done === null ? ['N/D', 'p'] : g.done === g.of ? ['DONE', 't'] : g.done > 0 ? [`${g.done}/${g.of}`, 'a'] : [g.of > 1 ? `0/${g.of}` : 'TODO', 'd'];
    return `<div class="cyc"><span class="n">${esc(g.label)}</span><div class="track"><i style="width:${pct}%"></i></div><span class="st ${st[1]}">${st[0]}</span></div>`;
  }).join('');
  return `<section class="panel grow"><h2><span>Cycle state | da fare</span><b>${closed}/${D.goals.length}</b></h2>${rows}</section>`;
}

function badgePanel() {
  if (!D.badges) return '<section class="panel"><h2>Badge</h2><p class="p">N/D: la pagina di GitHub non ha risposto.</p></section>';
  const P = D.profile;
  const tiers = ['', ' bronzo', ' argento', ' oro'];
  const step = (v, steps) => { const i = steps.findIndex((s) => v < s); return i < 0 ? null : { target: steps[i], tier: tiers[i] }; };
  // Soglie dalle guide della community: GitHub non le pubblica. Vedi README.
  const defs = [
    { name: 'Pull Shark', v: P?.mergedPRs, steps: [2, 16, 128, 1024] },
    { name: 'YOLO' }, { name: 'Quickdraw' },
    { name: 'Starstruck', v: D.topRepos?.[0]?.stars, steps: [16] },
    { name: 'Galaxy Brain', v: P?.acceptedAnswers, steps: [2, 8, 16, 32] },
    { name: 'Public Sponsor', v: P?.sponsoring, steps: [1] },
    { name: 'Pair Extraordinaire', noMeasure: true },
  ];
  const owned = defs.filter((b) => D.badges[b.name]).length;
  const rows = defs.map((b) => {
    const has = Boolean(D.badges[b.name]);
    const measured = b.v !== undefined && b.v !== null;
    const next = measured && b.steps ? step(b.v, b.steps) : null;
    let rail = '<div class="rail" style="opacity:.25"></div>'; let text = has ? 'OTTENUTO' : b.noMeasure ? 'N/D' : 'N/D';
    if (next) {
      const pct = Math.min(100, (b.v / next.target) * 100);
      rail = `<div class="rail"><span class="dot" style="left:${pct}%"></span><span class="goal"></span></div>`;
      text = `${b.v}/${next.target}`;
    } else if (has) rail = '<div class="rail" style="background:var(--teal)"></div>';
    const label = `${b.name}${next ? next.tier : ''}`;
    return `<div class="slide${has ? ' has' : ''}" title="${esc(label)}: ${esc(text)}"><span class="name">${esc(label)}</span>${rail}<span class="val">${esc(text)}</span></div>`;
  }).join('');
  return `<section class="panel"><h2><span>Badge | verso il prossimo livello</span><b class="t">${owned}/${defs.length}</b></h2>${rows}</section>`;
}

function streamPanel(tr) {
  const W = 500; const H = 120; const pad = 4;
  const max = Math.max(1, ...tr.views, ...tr.clones);
  const pts = (arr) => arr.map((v, i) => `${pad + (i * (W - 2 * pad)) / (arr.length - 1)},${H - 14 - (v / max) * (H - 26)}`).join(' ');
  const dots = (arr, c, name) => arr.map((v, i) => `<circle cx="${pad + (i * (W - 2 * pad)) / (arr.length - 1)}" cy="${H - 14 - (v / max) * (H - 26)}" r="7" fill="transparent" data-tip="${esc(`${dayLabel(tr.days[i])}: ${v} ${name}`)}"/>`).join('');
  return `<section class="panel"><h2><span>Traffic stream | 14g</span><span><span class="v">visite ${tr.views.reduce((a, b) => a + b, 0)}</span> <span class="t">clone ${tr.clones.reduce((a, b) => a + b, 0)}</span></span></h2>
    <svg class="stream" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Visite e clone giornalieri, ultimi 14 giorni">
      <line x1="0" x2="${W}" y1="${H - 14}" y2="${H - 14}" stroke="${css('--line')}" vector-effect="non-scaling-stroke"/>
      <polyline points="${pts(tr.clones)}" fill="none" stroke="${css('--teal')}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
      <polyline points="${pts(tr.views)}" fill="none" stroke="${css('--violet')}" stroke-width="2" vector-effect="non-scaling-stroke"/>
      ${dots(tr.views, 'violet', 'visite')}
      <text x="0" y="${H - 2}" fill="${css('--dim')}" font-size="10">${esc(dayLabel(tr.days[0]))}</text>
      <text x="${W}" y="${H - 2}" text-anchor="end" fill="${css('--dim')}" font-size="10">max ${max}/g | ${esc(dayLabel(tr.days.at(-1)))}</text>
    </svg></section>`;
}

function refPanel(tr) {
  const top = tr.refs.slice(0, 4);
  const total = tr.refs.reduce((s, [, c]) => s + c, 0);
  const ramp = [css('--amber'), css('--violet'), css('--teal'), css('--pink')];
  const C = 2 * Math.PI * 34;
  let off = 0;
  const arcs = top.map(([, c], i) => {
    const len = (c / total) * C;
    const s = `<circle cx="50" cy="50" r="34" fill="none" stroke="${ramp[i]}" stroke-width="11" stroke-dasharray="${Math.max(0, len - 1)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 50 50)"/>`;
    off += len;
    return s;
  }).join('');
  const rows = top.map(([r, c], i) => `<div class="hrow" style="grid-template-columns:9px minmax(0,1fr) 4ch"><i style="width:8px;height:8px;background:${ramp[i]}"></i><span class="n">${esc(r)}</span><span class="val">${c}</span></div>`).join('');
  return `<section class="panel"><h2>Provenienza | 14g</h2>${total ? `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:8px;align-items:center;height:calc(100% - 20px)">
    <svg class="donut" style="height:100%" viewBox="0 0 100 100" role="img" aria-label="Provenienza delle visite, totale ${total}">${arcs}<text x="50" y="54" text-anchor="middle" fill="${css('--ink')}" font-size="14" font-weight="500">${total}</text></svg><div>${rows}</div></div>` : '<p class="d">Nessun dato.</p>'}</section>`;
}

function allData(dl, tr) {
  const table = (heads, rows) => `<table><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
  const months = new Map();
  for (const [d, n] of (D.calendar || []).flat()) months.set(d.slice(0, 7), (months.get(d.slice(0, 7)) || 0) + n);
  const P = D.profile;
  return `<dialog id="data" aria-labelledby="dt"><header><span id="dt" class="a up">Tutti i dati</span><button class="chip btn up" id="close" style="margin:0">chiudi</button></header>
    ${D.errors.length ? `<p class="p">Misure fallite: ${esc(D.errors.join('; '))}.</p>` : ''}
    ${P ? `<p>${esc(P.bio ?? '')}<br>Pin: ${esc((P.pinned || []).join(', '))}</p>` : ''}
    <h3>Visite per repo, 14 giorni</h3>${table(['Repo', 'Visite'], tr.repos.map((r) => `<tr><td><a href="https://github.com/${esc(D.user)}/${esc(r.name)}">${esc(r.name)}</a></td><td>${r.views}</td></tr>`))}
    <h3>Pacchetti npm</h3>${table(['Pacchetto', 'Versione', 'Fuori release, 30g'], dl.perPkg.map((p) => `<tr><td><a href="https://www.npmjs.com/package/${esc(p.name)}">${esc(p.name)}</a></td><td>${esc(p.latest ?? '')}</td><td>${p.total30}</td></tr>`))}
    <h3>Articoli dev.to</h3>${table(['Articolo', 'Reazioni', 'Commenti'], (D.articles || []).map((a) => `<tr><td><a href="${esc(a.url)}">${esc(a.title)}</a></td><td>${a.reactions}</td><td>${a.comments}</td></tr>`))}
    <h3>Rilevazioni</h3>${table(['Giorno', 'Follower', 'Stelle'], Object.entries(D.history.snapshots).map(([d, s]) => `<tr><td>${d}</td><td>${val(s.followers)}</td><td>${val(s.stars)}</td></tr>`))}
    <h3>Download per giorno</h3>${table(['Giorno', 'Fuori release', 'Totali'], dl.series.map((d) => `<tr><td>${d.day}${d.rel ? ' (release)' : ''}</td><td>${d.clean}</td><td>${d.raw}</td></tr>`))}
    <h3>Contributi per mese</h3>${table(['Mese', 'Contributi'], [...months].map(([m, n]) => `<tr><td>${m}</td><td>${n}</td></tr>`))}
    <p>Circa 10-30 download al mese sono rumore di fondo di npm. Le soglie dei badge vengono da guide della community: GitHub non le pubblica. I clone sono gonfiati dai workflow di pubblicazione.</p></dialog>`;
}

// ---------- L'anello: un filo per ogni contributo reale
function drawRing(canvas, cal, dl, spinLabel) {
  const days = cal.days;
  if (!days.length) return;
  let seed = 90210;
  const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const N = days.length;
  const sorted = days.map(([, n]) => n).filter((n) => n > 0).sort((a, b) => a - b);
  const hot = sorted[Math.floor(sorted.length * 0.9)] ?? 1;
  const recentFrom = addDays(today, -29);
  const R = 1; const r = 0.46;
  const groups = { base: [], hot: [], recent: [] };
  days.forEach(([d, n], i) => {
    const th = (i / N) * Math.PI * 2;
    const g = d >= recentFrom ? 'recent' : n >= hot ? 'hot' : 'base';
    for (let k = 0; k < n; k++) {
      const span = (0.25 + rnd() * 1.5) * (rnd() < 0.5 ? -1 : 1);
      groups[g].push([th, rnd() * 6.283, th + span / 2, rnd() * 6.283, th + span, rnd() * 6.283]);
    }
  });
  const rays = days.map(([, n], i) => ({ th: (i / N) * Math.PI * 2, n, ph: rnd() * 6.283, len: 0.06 + Math.min(Math.sqrt(n), 8) * 0.045 })).filter((x) => x.n > 0);
  const marks = days.map(([d], i) => ({ d, th: (i / N) * Math.PI * 2, ph: rnd() * 6.283 })).filter((x) => dl.relDays.has(x.d));
  const months = days.map(([d], i) => ({ d, th: (i / N) * Math.PI * 2 })).filter((x) => x.d.endsWith('-01'));
  const colors = { base: 'rgba(190,215,245,.13)', hot: 'rgba(45,212,191,.3)', recent: 'rgba(245,176,65,.07)' };
  const ctx = canvas.getContext('2d');
  let W = 0; let H = 0; let scale = 1; let cx = 0; let cy = 0;
  const resize = () => {
    const b = canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = b.width; H = b.height;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    scale = Math.min(W, H) / 3.5; cx = W / 2; cy = H / 2;
    draw(lastSpin);
  };
  const tiltX = 0.62; const tiltY = 0.42;
  const cX = Math.cos(tiltX); const sX = Math.sin(tiltX); const cY = Math.cos(tiltY); const sY = Math.sin(tiltY);
  let lastSpin = 0;
  let cs = 1; let ss = 0;
  const proj = (th, ph, rad = R, tube = r) => {
    const q = rad + tube * Math.cos(ph);
    const x0 = q * Math.cos(th); const y0 = q * Math.sin(th); const z0 = tube * Math.sin(ph);
    const x1 = x0 * cs - y0 * ss; const y1 = x0 * ss + y0 * cs;
    const y2 = y1 * cX - z0 * sX; const z2 = y1 * sX + z0 * cX;
    const x3 = x1 * cY + z2 * sY; const z3 = -x1 * sY + z2 * cY;
    const p = 3.4 / (3.4 - z3);
    return [cx + x3 * scale * p, cy + y2 * scale * p];
  };
  let anchors = [];
  function draw(spin) {
    lastSpin = spin; cs = Math.cos(spin); ss = Math.sin(spin);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = 0.7;
    for (const key of ['base', 'hot', 'recent']) {
      ctx.strokeStyle = colors[key];
      ctx.beginPath();
      for (const s of groups[key]) {
        const a = proj(s[0], s[1]); const m = proj(s[2], s[3]); const b = proj(s[4], s[5]);
        ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(m[0], m[1], b[0], b[1]);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(210,225,245,.42)'; ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const x of rays) {
      const a = proj(x.th, x.ph, R + r, 0); const b = proj(x.th, x.ph, R + r + x.len, 0);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = css('--pink');
    for (const m of marks) { const p = proj(m.th, m.ph, R, r * 0.7); ctx.beginPath(); ctx.arc(p[0], p[1], 3.2, 0, 6.283); ctx.fill(); }
    ctx.fillStyle = css('--dim'); ctx.font = '10.5px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
    for (const m of months) { const p = proj(m.th, 0, R + r + 0.3, 0); ctx.fillText(dayLabel(m.d, { month: 'short' }).toUpperCase(), p[0], p[1]); }
    anchors = rays.map((x, i) => ({ i, p: proj(x.th, x.ph, R, r) }));
    if (spinLabel) spinLabel.textContent = `SPIN ${((spin * 180 / Math.PI) % 360).toFixed(1)}°`;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  // Passa sopra l'anello per leggere il giorno piu vicino
  const hoverDays = days.filter(([, n]) => n > 0);
  canvas.addEventListener('mousemove', (e) => {
    const b = canvas.getBoundingClientRect(); const mx = e.clientX - b.left; const my = e.clientY - b.top;
    let best = null; let bd = 26 * 26;
    for (const a of anchors) { const dx = a.p[0] - mx; const dy = a.p[1] - my; const q = dx * dx + dy * dy; if (q < bd) { bd = q; best = a; } }
    const tip = document.getElementById('tip');
    if (!best) { tip.style.display = 'none'; return; }
    const [d, n] = hoverDays[best.i];
    tip.textContent = `${dayLabel(d, { day: '2-digit', month: 'long', year: 'numeric' })}: ${n} ${n === 1 ? 'contributo' : 'contributi'}`;
    tip.style.display = 'block'; tip.style.left = `${e.clientX + 12}px`; tip.style.top = `${e.clientY - 26}px`;
  });
  canvas.addEventListener('mouseleave', () => { document.getElementById('tip').style.display = 'none'; });
}

// ---------- L'anello in WebGL: un filo per ogni contributo reale, sulla superficie di un toro
async function mountRing(stage, cal, dl, spinLabel) {
  const days = cal.days;
  if (!days.length) throw new Error('nessun dato');
  const THREE = await import('three');
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
    import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),
    import('three/addons/postprocessing/OutputPass.js'),
  ]);
  const canvas = document.createElement('canvas');
  canvas.className = 'gl';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  stage.prepend(canvas);
  stage.querySelector('#ring').style.display = 'none';
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));

  let seed = 90210;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const N = days.length;
  const sorted = days.map(([, n]) => n).filter((n) => n > 0).sort((a, b) => a - b);
  const hot = sorted[Math.floor(sorted.length * 0.9)] ?? 1;
  const recentFrom = addDays(today, -29);
  const R = 1; const r = 0.5; const SEGS = 16;
  const palette = {
    base: new THREE.Color(0.11, 0.15, 0.23),
    hot: new THREE.Color(0.03, 0.30, 0.27),
    recent: new THREE.Color(0.40, 0.23, 0.03),
  };
  const pos = []; const col = []; const pPos = []; const pCol = [];
  const point = (th, ph, tube) => { const q = R + tube * Math.cos(ph); return [q * Math.cos(th), q * Math.sin(th), tube * Math.sin(ph)]; };
  days.forEach(([d, n], i) => {
    const th0 = (i / N) * Math.PI * 2;
    const c = palette[d >= recentFrom ? 'recent' : n >= hot ? 'hot' : 'base'];
    // Ogni contributo ha il suo filo, ma un giorno enorme non deve accecare il resto
    const dimmed = 1 / Math.sqrt(1 + n / 30);
    const reach = 1 + Math.min(1, n / 400);
    for (let k = 0; k < n; k++) {
      const span = (0.25 + rnd() * 1.7) * reach * (rnd() < 0.5 ? -1 : 1);
      const ph0 = rnd() * Math.PI * 2;
      const ph1 = ph0 + (rnd() - 0.5) * 5.5;
      const chord = rnd() < 0.1; // una parte dei fili attraversa il tubo invece di seguirne la pelle
      let prev = null;
      for (let s = 0; s <= SEGS; s++) {
        const t = s / SEGS; const bow = Math.sin(Math.PI * t);
        const tube = r * (chord ? 1 - 0.75 * bow : 1 + 0.03 * bow);
        const p = point(th0 + span * t, ph0 + (ph1 - ph0) * t, tube);
        if (prev) {
          const a = (0.35 + 0.65 * bow) * dimmed;
          pos.push(...prev, ...p);
          col.push(c.r * a, c.g * a, c.b * a, c.r * a, c.g * a, c.b * a);
        }
        prev = p;
      }
      const start = point(th0, ph0, r);
      pPos.push(...start);
      const b = (c === palette.base ? 2 : 3) * dimmed;
      pCol.push(Math.min(1, c.r * b), Math.min(1, c.g * b), Math.min(1, c.b * b));
    }
    // La peluria esterna: raggi lunghi quanto il lavoro di quel giorno
    for (let k = 0; k < Math.min(n, 10); k++) {
      const ph = (rnd() - 0.5) * 1.5;
      const a = point(th0, ph, r);
      const len = 1 + (0.05 + Math.min(Math.sqrt(n), 8) * 0.05 * rnd());
      pos.push(...a, a[0] * len, a[1] * len, a[2] * len);
      col.push(0.5, 0.56, 0.66, 0.02, 0.03, 0.05);
    }
  });

  const dot = document.createElement('canvas');
  dot.width = dot.height = 32;
  const dc = dot.getContext('2d');
  const grad = dc.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.45, 'rgba(255,255,255,.9)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  dc.fillStyle = grad; dc.fillRect(0, 0, 32, 32);
  const sprite = new THREE.CanvasTexture(dot);

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  const ptGeo = new THREE.BufferGeometry();
  ptGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  ptGeo.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));
  const points = new THREE.Points(ptGeo, new THREE.PointsMaterial({ size: 2.4, sizeAttenuation: false, map: sprite, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));

  const spinner = new THREE.Group();
  spinner.add(lines, points);
  const marks = days.map(([d], i) => ({ d, i })).filter((m) => dl.relDays.has(m.d));
  if (marks.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(marks.flatMap((m) => point((m.i / N) * Math.PI * 2, 0.9, r * 1.02)), 3));
    const releases = new THREE.Points(g, new THREE.PointsMaterial({ size: 11, sizeAttenuation: false, map: sprite, color: 0xFF4A92, transparent: true, depthWrite: false, depthTest: false }));
    releases.renderOrder = 2;
    spinner.add(releases);
  }
  const tilt = new THREE.Group();
  tilt.add(spinner);
  tilt.rotation.set(-0.62, 0.42, 0);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(css('--panel'));
  scene.add(tilt);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.45, 0.5);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // Mesi attorno all'anello e punti per il passaggio del mouse
  const monthEls = days.map(([d], i) => ({ d, i })).filter((m) => m.d.endsWith('-01')).map((m) => {
    const el = document.createElement('span');
    el.className = 'month up';
    el.textContent = dayLabel(m.d, { month: 'short' });
    stage.append(el);
    const a = (m.i / N) * Math.PI * 2;
    return { el, v: new THREE.Vector3((R + r + 0.42) * Math.cos(a), (R + r + 0.42) * Math.sin(a), 0) };
  });
  const active = days.map(([d, n], i) => ({ d, n, v: new THREE.Vector3(...point((i / N) * Math.PI * 2, 0, r)) })).filter((a) => a.n > 0);

  let W = 1; let H = 1;
  const v = new THREE.Vector3();
  const toScreen = (from) => { v.copy(from).applyMatrix4(spinner.matrixWorld).project(camera); return [(v.x + 1) * W / 2, (1 - v.y) * H / 2]; };
  const frame = () => {
    composer.render();
    spinner.updateWorldMatrix(true, false);
    for (const m of monthEls) { const [x, y] = toScreen(m.v); m.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`; }
    spinLabel.textContent = `SPIN ${(((spinner.rotation.z * 180) / Math.PI) % 360).toFixed(1)}° | TRASCINA`;
  };
  const resize = () => {
    const b = stage.getBoundingClientRect();
    W = Math.max(1, b.width); H = Math.max(1, b.height);
    renderer.setSize(W, H, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(W, H);
    camera.aspect = W / H;
    camera.position.set(0, 0, 6.2 / Math.min(1, camera.aspect));
    camera.updateProjectionMatrix();
    frame();
  };
  new ResizeObserver(resize).observe(stage);
  resize();

  // Trascina per inclinare, passa sopra per leggere il giorno
  let drag = null;
  const tip = document.getElementById('tip');
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, rx: tilt.rotation.x, ry: tilt.rotation.y }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      tilt.rotation.x = Math.max(-1.5, Math.min(1.5, drag.rx + (e.clientY - drag.y) * 0.006));
      tilt.rotation.y = Math.max(-1.5, Math.min(1.5, drag.ry + (e.clientX - drag.x) * 0.006));
      tip.style.display = 'none';
      frame();
      return;
    }
    const b = canvas.getBoundingClientRect(); const mx = e.clientX - b.left; const my = e.clientY - b.top;
    let best = null; let bd = 26 * 26;
    for (const a of active) { const [x, y] = toScreen(a.v); const q = (x - mx) ** 2 + (y - my) ** 2; if (q < bd) { bd = q; best = a; } }
    if (!best) { tip.style.display = 'none'; return; }
    tip.textContent = `${dayLabel(best.d, { day: '2-digit', month: 'long', year: 'numeric' })}: ${best.n} ${best.n === 1 ? 'contributo' : 'contributi'}`;
    tip.style.display = 'block'; tip.style.left = `${e.clientX + 12}px`; tip.style.top = `${e.clientY - 26}px`;
  });
  canvas.addEventListener('pointerleave', () => { tip.style.display = 'none'; });

  window.__ring = { mode: 'webgl', strands: pPos.length / 3, frames: 0 };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let last = performance.now();
  const loop = (t) => {
    requestAnimationFrame(loop);
    spinner.rotation.z += ((t - last) / 1000) * 0.06; last = t;
    frame();
    window.__ring.frames++;
  };
  requestAnimationFrame(loop);
}

function render() {
  const dl = downloads();
  const tr = traffic();
  const cal = calendarStats();
  const st = status(dl);
  const when = new Date(D.generatedAt);
  const stale = (Date.now() - when.getTime()) / 864e5 > 3;
  const stamp = when.toLocaleString('it-IT', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const delta = st.dF === null || st.dS === null ? 'DELTA N/D' : `${signed(st.dF)} FOLLOWER ${signed(st.dS)} STELLE`;
  const first = cal.days[0]?.[0];
  const best = cal.best;
  app.innerHTML = `
    <div class="bar-top up"><span>| <a href="https://github.com/${esc(D.user)}">${esc(D.user)}</a> / github profile telemetry</span>
      <span class="${stale ? 'p' : 'd'}">${stale ? 'dati vecchi: npm run collect | ' : ''}Aggiornato ${esc(stamp)} | ${D.errors.length} errori</span></div>
    <div class="title"><span class="a">${esc(st.title)}</span><span class="d">+</span><span class="v">${esc(delta)}</span><small>DAL ${esc(dayLabel(D.baselineDay).toUpperCase())}</small></div>
    ${chips(tr)}
    <div class="mid">
      <section class="panel stage">
        ${cal.days.length ? `<canvas id="ring" role="img" aria-label="Anello dei contributi: ${esc(val(D.profile?.contributions))} fili, uno per contributo, disposti per giorno. Valori per mese in --all."></canvas>
        <div class="hud tl up">Contribution ring | 1 filo = 1 contributo</div>
        <div class="hud tr up"><span id="spin"></span><br>${cal.days.length} giorni | ${cal.active} attivi | serie max ${cal.longest}g</div>
        ${best ? `<div class="hud bl"><div class="callout up">Picco ${esc(dayLabel(best[0]))}: ${best[1]} contributi, ${Math.round((best[1] / cal.days.reduce((s, [, n]) => s + n, 0)) * 100)}% dell'anno<span>${D.peak?.repo ? `${esc(D.peak.repo.name)}: ${D.peak.repo.commits} commit${D.peak.repo.created === D.peak.day ? ', repo creato quel giorno' : ''}` : `dal ${esc(dayLabel(first))}`}</span></div></div>` : ''}
        <div class="legend up"><i style="background:rgba(190,215,245,.7)"></i>contributi<i style="background:var(--teal)"></i>top 10%<i style="background:var(--amber)"></i>ultimi 30g<i style="background:var(--pink);border-radius:50%"></i>release npm</div>`
        : '<p class="p" style="padding:10px">CALENDARIO N/D: controlla il login di gh e ripeti la raccolta.</p>'}
      </section>
      <div class="side">${readout(tr, cal)}${npmPanel(dl)}${repoPanel(tr)}${cyclePanel()}</div>
    </div>
    <div class="low">${badgePanel()}${streamPanel(tr)}${refPanel(tr)}</div>
    ${allData(dl, tr)}`;

  const dialog = document.getElementById('data');
  document.getElementById('open').addEventListener('click', () => dialog.showModal());
  document.getElementById('close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  const canvas = document.getElementById('ring');
  if (canvas) {
    const spin = document.getElementById('spin');
    // Se WebGL o la rete mancano resta l'anello 2D, fermo ma con gli stessi dati
    mountRing(canvas.parentElement, cal, dl, spin).catch((e) => {
      console.warn('Anello WebGL non disponibile:', e);
      window.__ring = { mode: '2d' };
      canvas.style.display = '';
      drawRing(canvas, cal, dl, null);
      spin.textContent = 'VERSIONE FISSA: WEBGL O RETE ASSENTI';
    });
  }

  const tip = document.getElementById('tip');
  const show = (el) => {
    tip.textContent = el.dataset.tip;
    tip.style.display = 'block';
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    tip.style.top = `${Math.max(8, r.top - tip.offsetHeight - 4)}px`;
  };
  app.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); else if (e.target.id !== 'ring') tip.style.display = 'none'; });
  app.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) show(el); });
  app.addEventListener('focusout', () => { tip.style.display = 'none'; });
}
