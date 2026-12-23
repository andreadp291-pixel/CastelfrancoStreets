/* Editor dei progetti stradali: disegno in scala sopra la mappa.
   Ogni elemento è { t: tipo, p: [[x, y], ...], ...proprietà }: metri dall'origine del progetto, x verso est e y verso sud.
   Usa da index.html: apiFetch, can, navigate, setStatus, escapeHtml, drawGeometry, interventions, map, currentUser. */
const Progetti = (() => {
  'use strict';

  // ─── Geometria (metri) ───
  const D = 180 / Math.PI;
  const f = n => Math.round(n * 1000) / 1000;
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const num = v => Number.isFinite(+v) ? +v : 0;
  const unit = (a, b) => { const l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const cross = (u, v) => u[0] * v[1] - u[1] * v[0];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1];
  const move = (p, u, d) => [p[0] + u[0] * d, p[1] + u[1] * d];

  // Arrotonda i vertici con archi di raggio r, ridotto dove i lati sono troppo corti
  function fillet(p, r, closed) {
    const n = p.length;
    if (!(r > 0) || n < 3) return p;
    const out = [];
    p.forEach((b, i) => {
      if (!closed && (i === 0 || i === n - 1)) { out.push(b); return; }
      const a = p[(i - 1 + n) % n], c = p[(i + 1) % n], u = unit(b, a), v = unit(b, c);
      const ang = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
      if (ang > 3.12 || ang < .02) { out.push(b); return; }
      const room = (q, end) => dist(b, q) * (end && !closed ? .99 : .5);
      const t = Math.min(r / Math.tan(ang / 2), room(a, i === 1), room(c, i === n - 2)), rr = t * Math.tan(ang / 2);
      const o = move(b, unit([0, 0], [u[0] + v[0], u[1] + v[1]]), rr / Math.sin(ang / 2)), s = move(b, u, t), e = move(b, v, t);
      const a0 = Math.atan2(s[1] - o[1], s[0] - o[0]);
      let d = Math.atan2(e[1] - o[1], e[0] - o[0]) - a0;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      const steps = Math.max(2, Math.ceil(Math.abs(d) / .12));
      for (let k = 0; k <= steps; k++) out.push([o[0] + rr * Math.cos(a0 + d * k / steps), o[1] + rr * Math.sin(a0 + d * k / steps)]);
    });
    return out;
  }
  const lengths = p => p.reduce((at, q, i) => (at.push(i ? at[i - 1] + dist(p[i - 1], q) : 0), at), []);
  const lengthOf = p => lengths(p).at(-1);
  // punto a distanza s lungo la linea: [x, y, direzione]
  function along(p, at, s) {
    let i = 1;
    while (i < p.length - 1 && at[i] < s) i++;
    const u = unit(p[i - 1], p[i]);
    return [...move(p[i - 1], u, s - at[i - 1]), u];
  }
  // linea chiusa: l'ultimo punto ripete il primo
  const isRing = p => p.length > 3 && dist(p[0], p.at(-1)) < 1e-6;
  function offset(p, d) {
    const n = p.length, ring = isRing(p);
    return p.map((q, i) => {
      const u = i ? unit(p[i - 1], q) : ring ? unit(p[n - 2], q) : unit(q, p[1]), v = i < n - 1 ? unit(q, p[i + 1]) : ring ? unit(q, p[1]) : u;
      const m = unit([0, 0], [u[0] + v[0], u[1] + v[1]]);
      return move(q, [-m[1], m[0]], d / Math.max(.4, dot(m, u)));
    });
  }
  // punto più vicino su una linea: { d: distanza, s: posizione lungo la linea, q: punto, u: direzione }
  function nearest(p, x) {
    let best = { d: Infinity }, at = 0;
    for (let i = 1; i < p.length; i++) {
      const l = dist(p[i - 1], p[i]), u = unit(p[i - 1], p[i]);
      const s = Math.max(0, Math.min(l, dot([x[0] - p[i - 1][0], x[1] - p[i - 1][1]], u))), q = move(p[i - 1], u, s), d = dist(q, x);
      if (d < best.d) best = { d, s: at + s, q, u };
      at += l;
    }
    return best;
  }

  // ─── Forme: cerchio e angoli retti ───
  // Un cerchio è un poligono di 12 lati con raggio delle curve massimo: gli archi si toccano e la linea è tonda.
  const LATI = 12, TONDO = 500, APOTEMA = Math.cos(Math.PI / LATI);
  const mean = p => [0, 1].map(j => p.reduce((t, q) => t + q[j], 0) / p.length);
  const surface = p => p.reduce((t, q, i) => t + cross(q, p[(i + 1) % p.length]), 0) / 2;
  const circlePts = (c, R, a0 = 0) => Array.from({ length: LATI }, (_, i) => { const a = a0 + i * 2 * Math.PI / LATI; return [c[0] + R / APOTEMA * Math.cos(a), c[1] + R / APOTEMA * Math.sin(a)]; });
  // { c, R } se l'elemento è un cerchio, altrimenti null
  function circleOf(it) {
    if (it.p.length !== LATI || !(it.r >= TONDO) || !(it.chiusa || TIPI[it.t].geo === 'area')) return null;
    const c = mean(it.p), d = it.p.map(q => dist(c, q));
    return Math.max(...d) - Math.min(...d) < .04 ? { c, R: d.reduce((a, b) => a + b) / LATI * APOTEMA } : null;
  }
  function rounded(p) {
    const o = p[0], q = p.map(x => [x[0] - o[0], x[1] - o[1]]), A = surface(q);
    const c = Math.abs(A) < .5 ? mean(p) : [0, 1].map(j => o[j] + q.reduce((t, a, i) => { const b = q[(i + 1) % q.length]; return t + (a[j] + b[j]) * cross(a, b); }, 0) / (6 * A));
    return circlePts(c, Math.max(.5, p.reduce((t, x) => t + dist(c, x), 0) / p.length));
  }
  // Porta i lati su due direzioni perpendicolari, quelle prevalenti. Una forma chiusa che così si schiaccerebbe diventa il suo rettangolo.
  function squared(p, closed) {
    const n = p.length, c = mean(p), edges = (closed ? p : p.slice(0, -1)).map((q, i) => [q, p[(i + 1) % n]]);
    const sum = edges.reduce(([x, y], [a, b]) => { const t = 4 * Math.atan2(b[1] - a[1], b[0] - a[0]), l = dist(a, b); return [x + l * Math.cos(t), y + l * Math.sin(t)]; }, [0, 0]);
    const th = Math.atan2(sum[1], sum[0]) / 4, co = Math.cos(th), si = Math.sin(th);
    const q = p.map(([x, y]) => [(x - c[0]) * co + (y - c[1]) * si, (y - c[1]) * co - (x - c[0]) * si]);
    const back = l => l.map(([x, y]) => [c[0] + x * co - y * si, c[1] + x * si + y * co]);
    // tratti consecutivi nella stessa direzione: j = coordinata costante (1 = orizzontale)
    const runs = [];
    edges.forEach((e, i) => {
      const a = q[i], b = q[(i + 1) % n], j = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 1 : 0, l = dist(a, b) || 1e-6, last = runs.at(-1);
      if (last?.j === j) { last.l += l; last.t += l * (a[j] + b[j]) / 2; } else runs.push({ j, l, t: l * (a[j] + b[j]) / 2 });
    });
    if (closed && runs.length > 1 && runs[0].j === runs.at(-1).j) { const z = runs.pop(); runs[0].l += z.l; runs[0].t += z.t; }
    const corner = (a, b) => { const x = []; x[a.j] = a.t / a.l; x[b.j] = b.t / b.l; return x; };
    if (closed) {
      if (runs.length >= 4) return back(runs.map((x, i) => corner(runs.at(i - 1), x)));
      const [x0, x1, y0, y1] = [0, 1].flatMap(j => [Math.min(...q.map(v => v[j])), Math.max(...q.map(v => v[j]))]);
      return back([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
    }
    const end = (v, x) => { const e = [...v]; e[x.j] = x.t / x.l; return e; };
    return back([end(q[0], runs[0]), ...runs.slice(1).map((x, i) => corner(runs[i], x)), end(q.at(-1), runs.at(-1))]);
  }

  // ─── Pezzi SVG ───
  const C = { asfalto: '#686b6f', rialzo: '#7e2636', rampa: '#5f1a28', bianco: '#fff', giallo: '#f2c230', blu: '#2f6fb5', rosso: '#b04a38', marciapiede: '#cbc6bc', cordolo: '#8b877f', verde: '#86a873', scuro: '#1c1b19' };
  const path = (p, closed) => 'M' + p.map(q => f(q[0]) + ' ' + f(q[1])).join('L') + (closed ? 'Z' : '');
  const line = (p, w, color, dash, more = '') => `<path d="${isRing(p) ? path(p.slice(0, -1), true) : path(p)}" fill="none" stroke="${color}" stroke-width="${f(w)}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" ${more}/>`;
  const area = (p, fill, stroke, w = .15) => `<path d="${path(p, true)}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round"/>`;
  const rect = (x, y, w, h, fill, more = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}" ${more}/>`;
  const at = (p, deg, body, scale = 1) => `<g transform="translate(${f(p[0])} ${f(p[1])}) rotate(${f(deg)}) scale(${f(scale)})">${body}</g>`;
  const text = (s, size, fill, more = '') => `<text text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-weight="700" font-size="${size}" fill="${fill}" ${more}>${escapeHtml(String(s ?? ''))}</text>`;
  const angle = u => Math.atan2(u[1], u[0]) * D;

  // pittogrammi in un riquadro di circa 100 unità, centrati
  const strokes = (d, c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const BICI = c => strokes('M-41 13a17 17 0 1 0 34 0a17 17 0 1 0 -34 0M7 13a17 17 0 1 0 34 0a17 17 0 1 0 -34 0M-24 13L-11 -12H15L0 13H-24M0 13L-14 -20M-22 -20H-8M24 13L12 -24H22', c, 5);
  const PEDONE = c => `<circle cx="4" cy="-36" r="8" fill="${c}"/>` + strokes('M2 -20L-2 6', c, 13) + strokes('M-3 8L-16 38M0 8L10 20L14 40M2 -20L-15 -8L-19 6M4 -20L13 -6L24 -2', c, 7);
  const CARROZZINA = c => `<circle cx="-6" cy="-36" r="7" fill="${c}"/>` + strokes('M-6 -24V4H14L22 30M-6 -12H12M-12 -4a19 19 0 1 0 22 25', c, 7);

  const piccolo = (body, s, x = 0, y = 0) => `<g transform="translate(${x} ${y}) scale(${s})">${body}</g>`;

  // ─── Cartelli: figure di Wikimedia Commons in cartelli/, elenco CARTELLI in cartelli/cartelli.js ───
  // le luci gialle lampeggianti (art. 165 reg. CdS) si disegnano qui e si trattano come segnali da mettere in cima al palo
  const LAMPADE = { lampuno: ['Lampeggiante singolo', 'Lampeggianti', 500, 190], lampdue: ['Lampeggiante doppio', 'Lampeggianti', 500, 190] };
  Object.assign(CARTELLI, LAMPADE);
  const lampada = it => Object.hasOwn(LAMPADE, it.s);
  // nei disegni salvati prima, il valore dei limiti di velocità era a parte in "testo"
  const segno = it => [it.s, `${it.s}${it.testo || 30}`].find(k => Object.hasOwn(CARTELLI, k)) || 'pericolo';
  const figura = k => `cartelli/${k}.png`;
  // valori che si possono cambiare: [originale, x, y, larghezza, altezza, fondo, colore, gradi] del riquadro da riscrivere, in pixel della figura
  const VALORI = {
    zona: ['30', 174, 249, 150, 110], finezona: ['30', 174, 249, 150, 110], minimo: ['30', 98, 130, 306, 240, '#00408b', '#fff'],
    larghezza: ['2,30 m', 133, 140, 239, 218], altezza: ['3,50 m', 130, 138, 238, 225], lunghezza: ['10 m', 178, 316, 134, 72], massa: ['7 t', 130, 145, 245, 225],
    massaasse: ['6,5 t', 177, 86, 146, 152], distanza: ['70 m', 163, 122, 170, 68], nocamionsette: ['7,5 t', 205, 182, 155, 84, '#000', '#fff'],
    preprecedenza: ['320 m', 60, 28, 380, 98], prestop: ['STOP 320 m', 45, 28, 410, 98], preparcheggio: ['300 m', 40, 780, 420, 110],
    discesa: ['10%', 187, 220, 156, 76, '#fff', '#000', 26.6], salita: ['10%', 157, 220, 156, 76, '#fff', '#000', -26.6],
    pdistanza: ['320 m', 60, 28, 380, 112], pestesa: ['380 m', 108, 28, 284, 112], pvalidita: ['0-24', 45, 45, 410, 160],
    centroabitato: ['TARANTO', 25, 24, 450, 100], finecentro: ['MONTECOMPATRI', 14, 14, 472, 118], nomevia: ['via Roma', 25, 24, 450, 108]
  };
  const largo = s => [...s].reduce((n, c) => n + (/[\s.,:;'’|!-]/.test(c) ? .3 : /[mwMW%]/.test(c) ? .9 : /[A-ZÀ-Ý]/.test(c) ? .72 : .57), 0); // in em, Arial grassetto
  // la figura del segnale, con il valore riscritto se è cambiato
  function faccia(it) {
    if (lampada(it)) return (it.s === 'lampdue' ? rect(95, 80, 310, 30, C.scuro) : '') + (it.s === 'lampdue' ? [95, 405] : [250]).map(x => rect(x - 90, 5, 180, 180, C.scuro, 'rx="34" stroke="#fff" stroke-width="6"') + `<circle cx="${x}" cy="95" r="68" fill="#ffc400"/><circle cx="${x}" cy="95" r="36" fill="#ffe680"/>`).join('');
    const k = segno(it), [, , w, h] = CARTELLI[k], v = VALORI[k], val = String(it.testo || '').trim(), base = `<image href="${figura(k)}" width="${w}" height="${h}"/>`;
    if (!v || !val || val === v[0]) return base;
    const [, x, y, bw, bh, bg = '#fff', fg = '#000', deg = 0] = v, size = Math.min(bh * .95, bw * .94 / largo(val)), tall = Math.min(1.5, bh * .95 / size);
    const zone = /zona$/.test(k), disc = zone && Object.hasOwn(CARTELLI, 'limite' + val);
    return base + (disc ? `<image href="${figura('limite' + val)}" x="126" y="181" width="246" height="246"/>`
      : `<g transform="rotate(${deg} ${x + bw / 2} ${y + bh / 2})">${rect(x, y, bw, bh, bg, zone ? 'rx="36"' : '')}${k === 'finecentro' ? '<path d="M14 112V139L486 38V10Z" fill="#d40000"/>' : ''}<g transform="translate(${x + bw / 2} ${y + bh / 2}) scale(1 ${f(tall)})">${text(val, f(size), fg)}</g></g>`)
      + (k === 'finezona' ? '<path d="M63 424H133L436 184H365Z" fill="#d40000" stroke="#fff" stroke-width="6"/>' : '');
  }
  const FAMIGLIE = [...new Set(Object.values(CARTELLI).map(v => v[1]))], PANNELLI = 'Pannelli integrativi';
  const famiglia = g => Object.fromEntries(Object.entries(CARTELLI).filter(([, v]) => v[1] === g).map(([k, v]) => [k, v[0]]));
  // pannelli sotto il segnale, larghi 96: prima quello con la figura, poi il testo libero (che fa da valore se la figura ne ha uno)
  function pannelli(it) {
    let h = 0, body = '';
    const fig = Object.hasOwn(CARTELLI, it.sotto || '') && it.sotto, txt = fig && VALORI[fig] ? '' : it.pannello;
    if (txt) { h = 27; body = `<rect x="-48" y="-25" width="96" height="24" fill="#fff" stroke="#1c1b19" stroke-width="2"/>${text(txt, Math.min(17, 88 / largo(String(txt))), '#1c1b19', 'y="-12"')}`; }
    if (fig) { const [, , w, l] = CARTELLI[fig], z = Math.min(96 / w, 60 / l); body += `<g transform="translate(${f(-w * z / 2)} ${f(-h - l * z)}) scale(${z.toFixed(4)})">${faccia({ s: fig, testo: it.pannello })}</g>`; h += l * z + 3; }
    return { h, body };
  }
  // ─── Preavvisi da comporre: ogni freccia è un testo "gradi|principale|fondo|segnale|destinazioni" nelle proprietà ba…bh ───
  const BRACCI = [...'abcdefgh'].map(c => 'b' + c);
  const STRADE = { blu: ['#00408b', '#fff'], bianco: ['#fff', '#000'], verde: ['#0a8a2d', '#fff'], marrone: ['#7a4420', '#fff'], giallo: ['#ffe600', '#000'] };
  const NOMI_STRADE = { blu: 'Extraurbana (blu)', bianco: 'Urbana (bianco)', verde: 'Autostrada (verde)', marrone: 'Turistica (marrone)', giallo: 'Deviazione temporanea (giallo)' };
  const bracci = it => BRACCI.filter(k => it[k]).map(k => { const [g, main, fondo, segnale, ...t] = String(it[k]).split('|'); return { g: num(g), main: main === '1', fondo, segnale, testo: t.join('|') }; });
  function setBracci(it, list) {
    BRACCI.forEach(k => delete it[k]);
    list.slice(0, BRACCI.length).forEach((b, i) => { it[BRACCI[i]] = [b.g, b.main ? 1 : 0, b.fondo || '', b.segnale || '', b.testo].join('|').slice(0, 200); });
    return it;
  }
  const segnalino = (k, x, y, lato) => { const [, , w, h] = CARTELLI[k], z = lato / Math.max(w, h); return `<g transform="translate(${f(x - w * z / 2)} ${f(y - h * z / 2)}) scale(${z.toFixed(4)})">${faccia({ s: k })}</g>`; };
  // ogni riga è fatta di parole e simboli, scritti "[ospedale]" nel testo: la figura è "iospedale"
  const righe = b => b.testo.split('/').map(s => s.trim()).filter(Boolean).map(row => {
    const parts = row.split(/(\[\w+\])/).map(s => s.trim()).filter(Boolean).map(s => { const k = 'i' + s.slice(1, -1); return s[0] === '[' && Object.hasOwn(CARTELLI, k) ? { k } : { s }; });
    const lato = parts.every(p => p.k) ? 18 : 13; // da soli i simboli sono più grandi
    parts.forEach(p => { p.w = p.k ? lato : largo(p.s) * 9; });
    return { parts, lato, w: parts.reduce((n, p) => n + p.w + 3, -3), h: parts.some(p => p.k) ? lato + 2 : 11 };
  });
  const lunghe = rows => Math.max(0, ...rows.map(r => r.w)), alte = rows => rows.reduce((n, r) => n + r.h, 0);
  function scritte(rows, x, y, fg) {
    let top = y - alte(rows) / 2;
    return rows.map(r => {
      let left = x - r.w / 2; const c = top + r.h / 2; top += r.h;
      return r.parts.map(p => { const m = left + p.w / 2; left += p.w + 3; return p.k ? segnalino(p.k, m, c, r.lato) : at([m, c], 0, text(p.s, 9, fg)); }).join('');
    }).join('');
  }
  const PUNTA = 'M0 -9L7 3L0 .5L-7 3Z'; // la punta sta in 0,-9
  // cartello di corsia: una colonna per freccia, da sinistra a destra; "principale" qui vuol dire che la corsia va anche diritto
  function corsie(it) {
    const [bg, fg] = STRADE[it.fondo] || STRADE.blu, list = bracci(it).map(b => ({ ...b, rows: righe(b), box: STRADE[b.fondo] })), sign = list.some(b => Object.hasOwn(CARTELLI, b.segnale || '')) ? 20 : 0;
    const top = Math.max(0, ...list.map(b => alte(b.rows) + (b.box ? 6 : 0))), h = 58 + sign + top, y = -h + 6;
    let x = 0, body = '';
    const arms = list.map((b, i) => {
      const w = Math.max(30, lunghe(b.rows) + 6, b.main || Math.abs(b.g) > 115 ? 46 : 0) + 12, cx = x + w / 2, turn = Math.abs(b.g) > 9, back = Math.abs(b.g) > 115, k = b.g < 0 ? -1 : 1, u = [Math.sin(b.g / D), -Math.cos(b.g / D)];
      const o = [cx, turn ? -16 : -6], tip = back ? [cx + k * 17, -8] : turn ? [o[0] + u[0] * (b.main ? 23 : 17), o[1] + u[1] * (b.main ? 12 : 17) - (b.main ? 0 : 3)] : [cx, -40], neck = [tip[0] - u[0] * 8, tip[1] - u[1] * 8];
      if (i) body += line([[x, y + 7], [x, -1]], 2, fg, '7 5');
      if (back) body += `<path d="M${f(cx)} 0V-22A8.5 8.5 0 0 ${k > 0 ? 1 : 0} ${f(cx + k * 17)} -22V-16" fill="none" stroke="${fg}" stroke-width="5"/>`;
      else if (turn) body += `<path d="M${f(cx)} 0V${b.main ? -4 : -12}Q${f(cx)} ${b.main ? -13 : -19} ${f(neck[0])} ${f(neck[1])}" fill="none" stroke="${fg}" stroke-width="5"/>`;
      if (!turn || b.main) body += `<path d="M${f(cx)} 0V-33" stroke="${fg}" stroke-width="5"/>` + at([cx, -31], 0, `<path d="${PUNTA}" fill="${fg}"/>`);
      if (turn) body += at(back ? [tip[0], tip[1] - 9] : [tip[0] - u[0] * 9, tip[1] - u[1] * 9], back ? 180 : b.g, `<path d="${PUNTA}" fill="${fg}"/>`);
      if (Object.hasOwn(CARTELLI, b.segnale || '')) body += segnalino(b.segnale, cx, -54, 17);
      const rh = alte(b.rows) + (b.box ? 6 : 0), cy = -45 - sign - rh / 2;
      if (rh && b.box) body += rect(cx - w / 2 + 5, cy - rh / 2, w - 10, rh, b.box[0], `stroke="${fg}" stroke-width=".7"`);
      body += scritte(b.rows, cx, cy, b.box ? b.box[1] : fg);
      x += w;
      return { ...b, o, tip };
    });
    return { x: -4, y, w: x + 8, h, arms, body: rect(-4, y, x + 8, h, bg, 'rx="5"') + rect(-2.4, y + 1.6, x + 4.8, h - 3.2, 'none', `rx="3.8" stroke="${fg}" stroke-width="1.4"`) + body };
  }
  // cartelli a freccia, uno sotto l'altro: a punta fuori città, rettangolari con la freccia in città o per andare diritto
  function frecce(it) {
    const list = bracci(it).map(b => ({ ...b, rows: righe(b), sign: Object.hasOwn(CARTELLI, b.segnale || '') ? 13 : 0 }));
    const w = Math.max(60, ...list.map(b => lunghe(b.rows) + b.sign + 32));
    let y = 0, body = '';
    const arms = list.map(b => {
      const color = STRADE[b.fondo] ? b.fondo : it.fondo, [bg, fg] = STRADE[color] || STRADE.blu, h = Math.max(11, alte(b.rows)) + 9, c = y + h / 2, k = b.g < 0 ? -1 : 1;
      const sharp = color !== 'bianco' && Math.abs(b.g) > 44 && Math.abs(b.g) < 136, X = v => f(w / 2 + k * v), e = w / 2, n = Math.min(14, h * .7);
      if (sharp) body += `<path d="M${X(-e)} ${f(y)}H${X(e - n)}L${X(e)} ${f(c)}L${X(e - n)} ${f(y + h)}H${X(-e)}Z" fill="${bg}"/><path d="M${X(1.4 - e)} ${f(y + 1.4)}H${X(e - n - .6)}L${X(e - 2)} ${f(c)}L${X(e - n - .6)} ${f(y + h - 1.4)}H${X(1.4 - e)}Z" fill="none" stroke="${fg}" stroke-width="1.2"/><path d="M${X(e - n - 3)} ${f(y + 1.4)}H${X(e - n - .6)}L${X(e - 2)} ${f(c)}L${X(e - n - .6)} ${f(y + h - 1.4)}H${X(e - n - 3)}L${X(e - n + 3)} ${f(c)}Z" fill="${fg}"/>`;
      else body += rect(0, y, w, h, bg, 'rx="3"') + rect(1.4, y + 1.4, w - 2.8, h - 2.8, 'none', `rx="2" stroke="${fg}" stroke-width="1.2"`) + at([w / 2 + k * (e - 12), c], b.g, `<path d="M0 8V-2" stroke="${fg}" stroke-width="3.4"/><path d="M0 -8.5L5.5 1L0 -1L-5.5 1Z" fill="${fg}"/>`);
      const mid = w / 2 - k * 9;
      if (b.sign) body += segnalino(b.segnale, w / 2 - k * (e - 11), c, b.sign);
      body += scritte(b.rows, mid + k * b.sign / 2, c, fg);
      const o = sharp ? [w / 2, c] : [w / 2 + k * (e - 12), c], u = [Math.sin(b.g / D), -Math.cos(b.g / D)];
      y += h + 2;
      return { ...b, o, tip: sharp ? [w / 2 + k * (e - 7), c] : move(o, u, 5) };
    });
    return { x: 0, y: 0, w, h: Math.max(1, y - 2), arms, body };
  }
  const FORME = { '': 'Incrocio o rotatoria', corsie: 'Cartello di corsia', freccia: 'Cartello a freccia' };
  // chi legge arriva dal basso, il centro dell'incrocio è in 0,0; le frecce si allungano finché le scritte non si toccano
  function preavviso(it) {
    if (it.forma === 'corsie') return corsie(it);
    if (it.forma === 'freccia') return frecce(it);
    const [bg, fg] = STRADE[it.fondo] || STRADE.blu, r0 = it.rot ? 11 : 0;
    const arms = bracci(it).map(b => {
      const u = [Math.sin(b.g / D), -Math.cos(b.g / D)], rows = righe(b), box = STRADE[b.fondo], pad = box ? 3 : 0;
      return { ...b, u, rows, box, L: b.segnale ? 44 : 30, w: lunghe(rows) + 2 * pad, h: alte(rows) + 2 * pad };
    });
    const place = a => { const [x, y] = [a.u[0] * (a.L + 3), a.u[1] * (a.L + 3)], side = Math.max(-1, Math.min(1, a.u[0] / .35)); a.c = [x + side * a.w / 2, y + a.u[1] * a.h / 2]; };
    const covers = (a, [x, y], m) => Math.abs(x - a.c[0]) < a.w / 2 + m && Math.abs(y - a.c[1]) < a.h / 2 + m;
    const shaft = a => Array.from({ length: 12 }, (_, i) => [a.u[0] * a.L * (i + 1) / 12, a.u[1] * a.L * (i + 1) / 12]);
    arms.forEach(place);
    for (let turn = 0, moved = true; moved && turn < 60; turn++) {
      moved = false;
      arms.forEach((a, i) => {
        if (!a.rows.length) return;
        const hit = [[0, 14], [0, 22], [0, 30]].some(q => covers(a, q, 5)) || arms.some((b, j) => j !== i && (shaft(b).some(q => covers(a, q, 6))
          || b.rows.length && Math.abs(a.c[0] - b.c[0]) < (a.w + b.w) / 2 + 4 && Math.abs(a.c[1] - b.c[1]) < (a.h + b.h) / 2 + 2 && (Math.abs(a.u[0]) < Math.abs(b.u[0]) || Math.abs(a.u[0]) === Math.abs(b.u[0]) && i < j)));
        if (hit) { a.L += 3; place(a); moved = true; }
      });
    }
    const xs = [-10, 10], ys = [-r0 - 4, 32];
    arms.forEach(a => { const e = [a.u[0] * a.L, a.u[1] * a.L]; xs.push(e[0] - 7, e[0] + 7); ys.push(e[1] - 7, e[1] + 7); if (a.rows.length) { xs.push(a.c[0] - a.w / 2, a.c[0] + a.w / 2); ys.push(a.c[1] - a.h / 2, a.c[1] + a.h / 2); } });
    const x = Math.min(...xs) - 8, y = Math.min(...ys) - 8, w = Math.max(...xs) + 8 - x, h = Math.max(...ys) + 6 - y;
    const body = rect(x, y, w, h, bg, 'rx="5"') + rect(x + 1.6, y + 1.6, w - 3.2, h - 3.2, 'none', `rx="3.8" stroke="${fg}" stroke-width="1.4"`)
      + (it.rot ? `<circle r="11" fill="none" stroke="${fg}" stroke-width="4.5"/>` : `<circle r="2.8" fill="${fg}"/>`) + `<path d="M0 32V${r0}" stroke="${fg}" stroke-width="5.6"/>`
      + arms.map((a, i) => {
        const t = a.main ? 5.6 : 3.4, head = a.main ? 7 : 5.5;
        return `<g transform="rotate(${f(a.g)})"><path d="M0 ${-r0}V${f(9 - a.L)}" stroke="${fg}" stroke-width="${t}"/><path d="M0 ${f(-a.L)}L${head} ${f(12 - a.L)}L0 ${f(9.5 - a.L)}L${-head} ${f(12 - a.L)}Z" fill="${fg}"/></g>`
          + (Object.hasOwn(CARTELLI, a.segnale || '') ? segnalino(a.segnale, a.u[0] * ((r0 + a.L) / 2 - 2), a.u[1] * ((r0 + a.L) / 2 - 2), 17) : '')
          + (a.rows.length && a.box ? rect(a.c[0] - a.w / 2, a.c[1] - a.h / 2, a.w, a.h, a.box[0], `stroke="${fg}" stroke-width=".7"`) : '')
          + scritte(a.rows, ...a.c, a.box ? a.box[1] : fg);
      }).join('');
    return { x, y, w, h, body, arms: arms.map(a => ({ ...a, o: [0, 0], tip: [a.u[0] * (a.L - 5), a.u[1] * (a.L - 5)] })) };
  }
  const misura = it => { if (it.t === 'preavviso') return preavviso(it); const [, , w, h] = CARTELLI[segno(it)]; return { x: 0, y: 0, w, h, body: faccia(it) }; };
  const cartello = it => it.t === 'cartello' || it.t === 'preavviso';
  // Più segnali sullo stesso palo, dall'alto in basso: il primo è l'elemento stesso, gli altri sono testi "segnale|figura|pannello|valore" in qa…qd
  const POSTI = ['qa', 'qb', 'qc', 'qd'], TESTO_PALO = 78; // i valori salvati hanno al massimo 200 caratteri
  const palo = it => [{ s: it.s, sotto: it.sotto || '', pannello: it.pannello || '', testo: it.testo || '' }, ...POSTI.filter(k => it[k]).map(k => { const [s, sotto, pannello, ...t] = String(it[k]).split('|'); return { s, sotto, pannello, testo: t.join('|') }; })];
  function setPalo(it, list) {
    const [{ testo, ...first }, ...rest] = list;
    Object.assign(it, first);
    if (testo) it.testo = testo; else delete it.testo;
    POSTI.forEach(k => delete it[k]);
    rest.slice(0, POSTI.length).forEach((o, i) => { it[POSTI[i]] = [o.s, o.sotto, String(o.pannello).replaceAll('|', '/').slice(0, TESTO_PALO), String(o.testo).slice(0, TESTO_PALO)].join('|'); });
    return it;
  }
  // le luci vanno in cima e sostituiscono quelle che c'erano, i segnali sotto agli altri; null se non c'è posto
  function conSegnale(list, o) {
    const add = { sotto: '', pannello: '', testo: '', ...o }, next = lampada(add) ? [add, ...list.filter(x => !lampada(x))] : [...list, add];
    return next.length > POSTI.length + 1 ? null : next;
  }
  // segnali e pannelli impilati al centro del palo, dal basso; h = altezza totale
  function pila(it) {
    const list = it.t === 'preavviso' ? [it] : palo(it).map(o => ({ ...o, t: it.t, dim: it.dim })), u = it.dim / (it.t === 'preavviso' ? 160 : 100);
    let y = .35, body = '';
    list.reverse().forEach((o, i) => {
      if (i) y += it.dim * .04;
      const { x, y: top, w, h, body: face } = misura(o), z = it.dim / Math.max(w, h), sotto = pannelli(o);
      if (sotto.body) body += `<g transform="translate(0 ${f(-y)}) scale(${u.toFixed(4)})">${sotto.body}</g>`;
      y += sotto.h * u;
      body += `<g transform="translate(${f(-(x + w / 2) * z)} ${f(-y - (top + h) * z)}) scale(${z.toFixed(5)})">${face}</g>`;
      y += h * z;
    });
    return { body: (list.length > 1 ? rect(-it.dim * .02, -y + it.dim * .1, it.dim * .04, y - it.dim * .1, '#8d9296') : '') + body, h: y };
  }
  const tall = it => pila(it).h;
  // il punto è il palo; la figura gira con il cartello e si legge dritta nel verso di chi lo incontra
  function suPalo(it) {
    return rect(-.45, -.08, .9, .16, C.scuro) + `<circle r=".16" fill="${C.scuro}" stroke="#fff" stroke-width=".06"/>${pila(it).body}`;
  }

  // ─── Elementi disegnabili ───
  // geo: line (più punti), pair (due punti), area, point. z: ordine di disegno. props: [chiave, etichetta, tipo], con tipo
  // [min, max, passo], oggetto di scelte, 'bool' o 'text'. pv: metri inquadrati nell'icona.
  const LARG = (min, max) => ['w', 'Larghezza (m)', [min, max, .05]], RAGGIO = ['r', 'Raggio delle curve (m)', [0, 500, .5]];
  const COLORE = { bianco: 'Bianco', giallo: 'Giallo', blu: 'Blu' };
  const FONDO = { asfalto: 'Asfalto', rosso: 'Rosso' };
  const SOTTO = ['sotto', 'Pannello con figura', { '': 'Nessuno', ...famiglia(PANNELLI) }], TESTO_SOTTO = ['pannello', 'Testo del pannello', 'text'];
  const TESTATE = { lampuno: 'Freccia e lampeggiante singolo', lampdue: 'Freccia e lampeggiante doppio', freccia: 'Solo freccia', nessuno: 'Nessuno' };
  const ISOLA = [['isola', 'Isola salvagente al centro', 'bool'], ['li', 'Larghezza dell’isola (m)', [1, 6, .1]], ['allarga', 'Allarga la strada accanto all’isola', 'bool'], ['testate', 'Segnali sulle testate dell’isola', TESTATE]];
  const TIPI = {
    verde: { n: 'Area verde', geo: 'area', z: 10, def: { r: 0 }, props: [RAGGIO], draw: (it, p) => area(p, C.verde, '#5f7f4e') },
    piazza: { n: 'Area pavimentata', geo: 'area', z: 11, def: { r: 0 }, props: [RAGGIO], draw: (it, p) => area(p, '#d9cdbb', C.cordolo) },
    marciapiede: { n: 'Marciapiede', geo: 'line', z: 15, def: { w: 1.5, r: 5 }, props: [LARG(.5, 20), RAGGIO], draw: (it, p) => line(p, it.w, C.cordolo) + line(p, it.w - .3, C.marciapiede) },
    strada: { n: 'Strada', geo: 'line', z: 20, def: { w: 7, r: 12, rr: 6, linea: 'tratteggiata', margini: true, frecce: false, cede: 'auto', corsie: 1, bici: 'nessuna', wb: 1.5, fondo: 'rosso' },
      props: [LARG(2, 40), RAGGIO, ['rr', 'Raccordo agli incroci (m)', [0, 40, .5]], ['linea', 'Mezzeria', { tratteggiata: 'Tratteggiata', continua: 'Continua', nessuna: 'Nessuna (senso unico)' }], ['margini', 'Strisce di margine', 'bool'], ['frecce', 'Frecce del senso unico', 'bool'],
        ['cede', 'Agli incroci', { auto: 'Automatico', triangoli: 'Dà la precedenza', stop: 'Si ferma allo stop', nessuno: 'Ha la precedenza' }],
        ['corsie', 'Corsie per senso di marcia', [1, 4, 1]], ['bici', 'Corsie ciclabili', { nessuna: 'Nessuna', lati: 'Una per lato' }], ['wb', 'Larghezza di ogni ciclabile (m)', [.8, 4, .05]], ['fondo', 'Fondo delle ciclabili', FONDO]] },
    rotatoria: { n: 'Rotatoria', geo: 'point', z: 20, def: { d: 28, anello: 8, sorm: 1.5, bici: 'nessuna', wb: 2, doppio: false, fondo: 'rosso', stacco: 5, pedoni: false, isole: true, testate: 'lampuno', prec: true },
      props: [['d', 'Diametro esterno (m)', [8, 100, .5]], ['anello', 'Larghezza dell’anello (m)', [3, 20, .1]], ['sorm', 'Fascia sormontabile (m)', [0, 30, .1]],
        ['bici', 'Ciclabile', { nessuna: 'Nessuna', corsia: 'Corsia nell’anello', pista: 'Pista esterna separata' }], ['wb', 'Larghezza della ciclabile (m)', [.8, 6, .05]], ['doppio', 'Pista a doppio senso', 'bool'], ['fondo', 'Fondo della ciclabile', FONDO], ['stacco', 'Distanza della pista dall’anello (m)', [0, 20, .1]],
        ['pedoni', 'Attraversamenti pedonali sui bracci', 'bool'], ['isole', 'Isole spartitraffico sui bracci', 'bool'], ['testate', 'Segnali sulle isole', TESTATE], ['prec', 'Linee di precedenza sui bracci', 'bool']] },
    slargo: { n: 'Piazzola di ritorno', geo: 'point', z: 20, pv: 26, def: { d: 18 }, props: [['d', 'Diametro (m)', [6, 60, .5]]] },
    golfo: { n: 'Golfo di fermata bus', geo: 'pair', z: 21, pv: 30, def: { w: 3, racc: 10, gira: false }, props: [['w', 'Profondità (m)', [2, 6, .1]], ['racc', 'Raccordi (m)', [0, 40, .5]], ['gira', 'Dall’altro lato', 'bool']],
      draw: (it, p) => { const L = dist(p[0], p[1]), c = Math.min(num(it.racc), L * .4), k = it.gira ? -1 : 1, y = k * it.w, sign = L - 2 * c;
        return at(p[0], angle(unit(p[0], p[1])), `<path d="M0 ${-.2 * k}V0L${f(c)} ${f(y)}H${f(L - c)}L${f(L)} 0V${-.2 * k}Z" fill="${C.asfalto}"/><path d="M0 0L${f(c)} ${f(y)}H${f(L - c)}L${f(L)} 0" fill="none" stroke="#fff" stroke-width=".12"/><path d="M0 0H${f(L)}" stroke="#fff" stroke-width=".12" stroke-dasharray="1 1"/>`
          + (sign > 3 ? rect(c, k > 0 ? .3 : y + .3, sign, it.w - .6, 'none', `stroke="${C.giallo}" stroke-width=".12"`) + at([L / 2, y / 2], k > 0 ? 0 : 180, text('BUS', Math.min(1.6, it.w * .55), C.giallo)) : '')); } },
    passo: { n: 'Passo carrabile', geo: 'pair', z: 16, pv: 7, def: { w: 1.5 }, props: [['w', 'Profondità (m)', [.5, 10, .1]]],
      draw: (it, p) => { const L = dist(p[0], p[1]), h = it.w / 2; return at(p[0], angle(unit(p[0], p[1])), rect(0, -h, L, it.w, '#a39d92', `stroke="${C.cordolo}" stroke-width=".1"`) + `<path d="M0 ${-h}L${f(Math.min(.8, L / 3))} ${h}M${f(L)} ${-h}L${f(L - Math.min(.8, L / 3))} ${h}" stroke="${C.cordolo}" stroke-width=".1"/>`); } },
    binario: { n: 'Binario ferroviario', geo: 'line', z: 30, pv: 12, def: { r: 100, sede: true }, props: [['sede', 'Massicciata (da togliere sui passaggi a livello)', 'bool'], RAGGIO],
      draw: (it, p) => (it.sede ? line(p, 3.4, '#a59c90') + line(p, 2.5, '#6d5a48', '.26 .4') : '') + [-1, 1].map(s => line(offset(p, s * .75), .14, '#2d3035')).join('') },
    acqua: { n: 'Canale o specchio d’acqua', geo: 'area', z: 12, def: { r: 0 }, props: [RAGGIO], draw: (it, p) => area(p, '#9cc3d9', '#6f9db6') },
    edificio: { n: 'Edificio', geo: 'area', z: 56, def: { r: 0 }, props: [], draw: (it, p) => area(p, '#c6a996', '#6f5445', .2) },
    ciclabile: { n: 'Pista ciclabile', geo: 'line', z: 25, def: { w: 2.5, r: 6, doppio: true, fondo: 'rosso' }, props: [LARG(.8, 8), RAGGIO, ['doppio', 'Doppio senso', 'bool'], ['fondo', 'Fondo', FONDO]],
      top: (it, p) => (it.doppio ? line(p, .12, C.bianco, '1 1') : '')
        + marks(p, 18, it.doppio, u => at([0, 0], u, piccolo(BICI('#fff'), .012), 1), it.doppio ? it.w / 4 : 0) },
    ciclopedonale: { n: 'Percorso ciclopedonale', geo: 'line', z: 25, def: { w: 3, r: 6, corsie: false, sep: false, wb: 2.5, doppio: true, fondo: 'rosso', gira: false },
      props: [LARG(1, 10), RAGGIO, ['corsie', 'Due corsie, una per senso', 'bool'], ['sep', 'Pedoni e bici su corsie separate', 'bool'], ['wb', 'Larghezza della parte ciclabile (m)', [.8, 8, .05]], ['doppio', 'Ciclabile a doppio senso', 'bool'], ['fondo', 'Fondo ciclabile', FONDO], ['gira', 'Scambia i lati', 'bool']],
      top: (it, p) => it.sep ? halves(it, p) : (it.corsie ? line(p, .12, C.bianco, '1 1') : '')
        + marks(p, passo(p), it.corsie, u => at([0, 0], u, piccolo(BICI('#fff'), .012, 0, .65) + piccolo(PEDONE('#fff'), .012, 0, -.65), 1), it.corsie ? it.w / 4 : 0) },
    corsiabici: { n: 'Corsia ciclabile su strada', geo: 'line', z: 26, def: { w: 1.5, r: 12, fondo: 'asfalto', valicabile: false }, props: [LARG(.8, 4), RAGGIO, ['fondo', 'Fondo', FONDO], ['valicabile', 'Striscia tratteggiata (valicabile)', 'bool']],
      draw: (it, p) => (it.fondo === 'rosso' ? line(p, it.w, C.rosso) : '') + [-1, 1].map(s => line(offset(p, s * (it.w / 2 - .06)), .12, C.bianco, it.valicabile && '1 1')).join('') + marks(p, 18, false, u => at([0, 0], u, piccolo(BICI('#fff'), .012), 1)) },
    corsiabus: { n: 'Corsia bus', geo: 'line', z: 26, def: { w: 3.5, r: 12 }, props: [LARG(2.5, 8), RAGGIO],
      draw: (it, p) => [-1, 1].map(s => line(offset(p, s * (it.w / 2 - .1)), .2, C.giallo)).join('') + marks(p, 25, false, u => at([0, 0], u, text('BUS', 1.5, C.giallo), 1)) },
    sosta: { n: 'Sosta', geo: 'line', z: 28, def: { w: 2, passo: 5, incl: 90, r: 0, colore: 'bianco' },
      props: [['w', 'Profondità della fascia (m)', [1.5, 8, .05]], ['passo', 'Passo degli stalli (m)', [1, 15, .05]], ['incl', 'Inclinazione', { 90: '90°', 60: '60°', 45: '45°' }], ['colore', 'Strisce', { bianco: 'Bianche (libera)', blu: 'Blu (a pagamento)', giallo: 'Gialle (riservata)' }], RAGGIO],
      draw: (it, p) => {
        const L = lengths(p), { n, skew } = stalls(it, p), c = C[it.colore] || C.bianco, end = n * it.passo;
        const side = (s, k) => { const [x, y, u] = along(p, L, s); return move([x, y], [-u[1], u[0]], k * it.w / 2); };
        const edge = (a, b, k) => { const out = []; for (let s = a; s < b; s += 1) out.push(side(s, k)); out.push(side(b, k)); return line(out, .12, c); };
        return n < 1 ? line(p, .12, c, '.5 .5') : edge(0, end, -1) + edge(skew, end + skew, 1) + Array.from({ length: n + 1 }, (_, i) => line([side(i * it.passo, -1), side(i * it.passo + skew, 1)], .12, c)).join('');
      } },
    linea: { n: 'Striscia', geo: 'line', z: 40, pv: 5, def: { w: .12, r: 0, stile: 'continua', colore: 'bianco' }, props: [['w', 'Larghezza (m)', [.05, 1, .01]], ['stile', 'Tratto', { continua: 'Continua', tratteggiata: 'Tratteggiata' }], ['colore', 'Colore', COLORE], RAGGIO],
      draw: (it, p, icon) => line(p, it.w, C[it.colore] || C.bianco, it.stile === 'tratteggiata' && (icon ? '1 1' : '3 3')) },
    zebratura: { n: 'Zebratura', geo: 'area', z: 40, def: { r: 0 }, props: [RAGGIO], draw: (it, p) => area(p, 'url(#dsZebra)', C.bianco) },
    arresto: { n: 'Linea di arresto', geo: 'pair', z: 41, half: true, pv: 8, def: { w: .5 }, props: [['w', 'Larghezza (m)', [.3, 1, .05]]], draw: (it, p) => line(p, it.w, C.bianco) },
    triangoli: { n: 'Linea di dare precedenza', geo: 'pair', z: 41, half: true, pv: 5, def: { gira: false }, props: [['gira', 'Inverti il verso', 'bool']],
      draw: (it, p) => { const L = dist(p[0], p[1]), m = it.mini ? .8 : 1, n = Math.floor((L / m + .25) / .75), x0 = (L / m - n * .75 + .25) / 2, h = it.gira ? -.65 : .65;
        return at(p[0], angle(unit(p[0], p[1])), `<path fill="#fff" d="${Array.from({ length: n }, (_, i) => `M${f(m * (x0 + i * .75))} ${f(-m * h / 2)}h${.5 * m}l${-.25 * m} ${f(m * h)}z`).join('')}"/>`); } },
    casa: { n: 'Zona di attestamento ciclabile (casa avanzata)', geo: 'pair', z: 41, half: true, pv: 15, def: { w: 4, fondo: 'rosso' }, props: [['w', 'Profondità (m)', [2, 8, .1]], ['fondo', 'Fondo', FONDO]],
      draw: (it, p) => { const L = dist(p[0], p[1]); return at(p[0], angle(unit(p[0], p[1])), (it.fondo === 'rosso' ? rect(0, 0, L, it.w, C.rosso) : '') + rect(0, 0, L, .3, '#fff') + rect(0, it.w - .5, L, .5, '#fff') + at([L / 2, it.w / 2], 0, piccolo(BICI('#fff'), Math.min(L, it.w) * .0065))); } },
    bande: { n: 'Bande trasversali', geo: 'pair', z: 41, across: true, pv: 9, def: { n: 5, passo: .6 }, props: [['n', 'Numero di bande', [2, 20, 1]], ['passo', 'Distanza (m)', [.3, 5, .1]]],
      draw: (it, p) => at(p[0], angle(unit(p[0], p[1])), Array.from({ length: Math.min(20, it.n) }, (_, i) => rect(0, (i - (it.n - 1) / 2) * it.passo - .1, dist(p[0], p[1]), .2, '#fff')).join('')) },
    stallo: { n: 'Stallo riservato', geo: 'point', z: 40, align: true, pv: 9, def: { a: 0, s: 'disabili', w: 3.2, l: 5, colore: 'giallo' }, props: [['s', 'Riservato a', { disabili: 'Persone con disabilità', carico: 'Carico e scarico', elettrica: 'Ricarica elettrica', moto: 'Moto' }], ['w', 'Larghezza (m)', [.8, 8, .05]], ['l', 'Lunghezza (m)', [1.5, 20, .1]], ['colore', 'Strisce', COLORE]],
      draw: it => { const c = C[it.colore] || C.giallo, m = Math.min(it.w, it.l); return rect(-it.w / 2, -it.l / 2, it.w, it.l, 'rgba(104,107,111,.55)', `stroke="${c}" stroke-width=".12"`) + (it.s === 'disabili' ? piccolo(CARROZZINA(c), m * .0075) : text({ carico: 'C/S', elettrica: 'EV', moto: 'MOTO' }[it.s], m * (it.s === 'moto' ? .3 : .45), c)); } },
    cordolo: { n: 'Cordolo separatore', geo: 'line', z: 44, pv: 7, def: { w: .5, r: 0 }, props: [LARG(.1, 3), RAGGIO], draw: (it, p) => line(p, it.w, C.cordolo) + line(p, it.w * .65, '#e4e0d8') },
    tattile: { n: 'Percorso tattile', geo: 'line', z: 44, pv: 5, def: { w: .6, r: 0 }, props: [LARG(.3, 2), RAGGIO], draw: (it, p) => line(p, it.w, '#e2b93b') + [-1, 0, 1].map(s => line(offset(p, s * it.w * .28), it.w * .08, '#a37f16')).join('') },
    goccia: { n: 'Isola a goccia', geo: 'point', z: 45, align: true, pv: 14, def: { a: 0, w: 2.2, l: 8, testate: 'lampuno' }, props: [['w', 'Larghezza (m)', [.5, 10, .1]], ['l', 'Lunghezza (m)', [2, 40, .5]], ['testate', 'Segnale sulla punta', TESTATE]],
      draw: it => `<path d="M${f(-it.w / 2)} ${f(-it.l / 2)}Q0 ${f(-it.l / 2 - .5)} ${f(it.w / 2)} ${f(-it.l / 2)}L.2 ${f(it.l / 2)}H-.2Z" fill="#b9b4aa" stroke="#f4f2ee" stroke-width=".25" stroke-linejoin="round"/>` },
    piattaforma: { n: 'Incrocio rialzato', geo: 'area', z: 21, def: { r: 0 }, props: [RAGGIO], draw: (it, p) => area(p, C.rialzo, C.rampa, 1.2) + area(p, 'none', '#fff', '.3" stroke-dasharray=".6 .6') },
    dosso: { n: 'Dosso', geo: 'pair', z: 41, across: true, pv: 8, def: { w: 1.2 }, props: [['w', 'Larghezza (m)', [.6, 10, .1]]],
      draw: (it, p) => line(p, it.w, C.scuro) + line(p, it.w, C.giallo, '.5 .5') },
    pedoni: { n: 'Attraversamento pedonale', geo: 'pair', z: 42, across: true, pv: 11, def: { w: 4, quadrotti: false, rialzato: false, isola: false, li: 2, allarga: true, testate: 'lampuno' }, props: [['w', 'Lunghezza delle strisce (m)', [1, 15, .1]], ['quadrotti', 'Ciclopedonale: quadrotti ai due lati', 'bool'], ['rialzato', 'Rialzato', 'bool'], ...ISOLA],
      draw: (it, p) => crossing(it, p, L => zebra(L, -it.w / 2, it.w, rifugio(it)) + (it.quadrotti ? quadrotti(L, [-1, 1].map(s => s * (it.w / 2 + .75)), rifugio(it)) : '')) },
    attrbici: { n: 'Attraversamento ciclabile', geo: 'pair', z: 42, across: true, pv: 9, def: { w: 2.5, doppio: true, fondo: 'rosso', rialzato: false, isola: false, li: 2, allarga: true, testate: 'lampuno' }, props: [['w', 'Larghezza interna (m)', [.5, 8, .1]], ['doppio', 'Doppio senso', 'bool'], ['fondo', 'Fondo', FONDO], ['rialzato', 'Rialzato', 'bool'], ...ISOLA],
      draw: (it, p) => crossing(it, p, L => bikeCrossing(L, 0, it, [-1, 1])) },
    attrmisto: { n: 'Attraversamento pedonale e ciclabile', geo: 'pair', z: 42, across: true, pv: 13, def: { w: 4, wb: 2.5, doppio: true, fondo: 'rosso', rialzato: false, isola: false, li: 2, allarga: true, testate: 'lampuno' },
      props: [['w', 'Strisce pedonali (m)', [1, 15, .1]], ['wb', 'Larghezza ciclabile (m)', [.5, 8, .1]], ['doppio', 'Ciclabile a doppio senso', 'bool'], ['fondo', 'Fondo ciclabile', FONDO], ['rialzato', 'Rialzato', 'bool'], ...ISOLA],
      // affiancati basta la striscia ciclabile dal lato esterno (art. 146 reg. CdS)
      draw: (it, p) => { const tot = ingombro(it); return crossing(it, p, L => zebra(L, -tot / 2, it.w, rifugio(it)) + bikeCrossing(L, -tot / 2 + it.w + it.wb / 2, { ...it, w: it.wb }, [1])); } },
    isola: { n: 'Isola spartitraffico', geo: 'area', z: 45, def: { r: .5, testate: 'lampuno' }, props: [RAGGIO, ['testate', 'Segnali sulle testate', TESTATE]], draw: (it, p) => area(p, '#b9b4aa', '#f4f2ee', .25) },
    freccia: { n: 'Freccia di corsia', geo: 'point', z: 50, align: true, pv: 6, def: { a: 0, verso: 'dritto' }, props: [['verso', 'Direzione', { dritto: 'Diritto', destra: 'Destra', sinistra: 'Sinistra', drittodestra: 'Diritto e destra', drittosinistra: 'Diritto e sinistra' }]],
      // gambo, curva e punte sono figure separate: in un solo tracciato le sovrapposizioni lasciavano buchi
      draw: it => { const s = /sinistra/.test(it.verso) ? -1 : 1, on = /^dritto/.test(it.verso), y = on ? .6 : -1.3;
        return `<g fill="#fff">${on ? '<path d="M-.1 2.5V-1.1H.1V2.5ZM-.38 -1H.38L0 -2.5Z"/>' : ''}${it.verso === 'dritto' ? '' : `<path d="M0 2.5V${f(y + .7)}Q0 ${y} ${.5 * s} ${y}" fill="none" stroke="#fff" stroke-width=".2"/><path d="M${.45 * s} ${f(y - .75)}L${1.15 * s} ${y}L${.45 * s} ${f(y + .75)}Z"/>`}</g>`; } },
    simbolo: { n: 'Simbolo a terra', geo: 'point', z: 50, align: true, pv: 2.6, def: { a: 0, s: 'bici', dim: 1.8, colore: 'bianco' }, props: [['s', 'Simbolo', { bici: 'Bicicletta', pedone: 'Pedone', disabili: 'Persone con disabilità' }], ['dim', 'Dimensione (m)', [.5, 6, .1]], ['colore', 'Colore', COLORE]],
      draw: it => piccolo(({ pedone: PEDONE, disabili: CARROZZINA }[it.s] || BICI)(C[it.colore] || C.bianco), it.dim / 90) },
    scritta: { n: 'Scritta a terra', geo: 'point', z: 50, align: true, pv: 6.5, def: { a: 0, testo: 'STOP', dim: 1.6, colore: 'bianco' }, props: [['testo', 'Testo', 'text'], ['dim', 'Altezza (m)', [.3, 6, .1]], ['colore', 'Colore', COLORE]],
      draw: it => text(it.testo, it.dim, C[it.colore] || C.bianco, 'transform="scale(1 1.4)"') },
    siepe: { n: 'Siepe', geo: 'line', z: 58, def: { w: 1, r: 0 }, props: [LARG(.3, 5), RAGGIO], draw: (it, p) => line(p, it.w, '#4c6b3c') + line(p, it.w * .6, '#6d8f58', '.5 .4') },
    paletti: { n: 'Paletti', geo: 'line', z: 59, pv: 7, def: { passo: 1.5, r: 0 }, props: [['passo', 'Distanza (m)', [.5, 10, .1]], RAGGIO],
      draw: (it, p) => { const L = lengths(p); return Array.from({ length: Math.min(2000, Math.floor(L.at(-1) / it.passo + .001) + 1) }, (_, i) => { const q = along(p, L, i * it.passo); return `<circle cx="${f(q[0])}" cy="${f(q[1])}" r=".16" fill="${C.scuro}" stroke="#fff" stroke-width=".07"/>`; }).join(''); } },
    guardrail: { n: 'Barriera di sicurezza', geo: 'line', z: 59, pv: 7, def: { r: 0 }, props: [RAGGIO], draw: (it, p) => line(p, .34, '#565d64') + line(p, .16, '#dfe3e6', '1.6 .4') },
    recinzione: { n: 'Parapetto o recinzione', geo: 'line', z: 59, pv: 7, def: { r: 0 }, props: [RAGGIO], draw: (it, p) => line(p, .1, C.scuro) + line(p, .4, C.scuro, '.1 1.4') },
    caditoia: { n: 'Caditoia', geo: 'point', z: 43, pv: 1.8, def: { a: 0 }, props: [], draw: () => rect(-.3, -.3, .6, .6, '#3b3d40') + [-.18, 0, .18].map(x => rect(x - .03, -.22, .06, .44, '#a9adb1')).join('') },
    cestino: { n: 'Cestino', geo: 'point', z: 60, pv: 2, def: { a: 0 }, props: [], draw: () => '<circle r=".3" fill="#4c6b3c" stroke="#1c1b19" stroke-width=".06"/><circle r=".16" fill="#1c1b19"/>' },
    ricarica: { n: 'Colonnina di ricarica', geo: 'point', z: 60, pv: 2.4, def: { a: 0 }, props: [], draw: () => rect(-.35, -.35, .7, .7, '#2e9e4f', 'rx=".1" stroke="#fff" stroke-width=".06"') + '<path d="M.06 -.27L-.17 .05H-.02L-.07 .27L.17 -.07H.02Z" fill="#fff"/>' },
    panchina: { n: 'Panchina', geo: 'point', z: 60, pv: 2.6, def: { a: 0 }, props: [], draw: () => rect(-.9, -.25, 1.8, .5, '#8a5a2b', 'stroke="#4a2f14" stroke-width=".06"') + rect(-.9, -.33, 1.8, .12, '#4a2f14') },
    rastrelliera: { n: 'Rastrelliera bici', geo: 'point', z: 60, pv: 5, def: { a: 0, posti: 5 }, props: [['posti', 'Posti', [2, 40, 1]]],
      draw: it => { const w = it.posti * .7; return rect(-w / 2, -.9, w, 1.8, 'rgba(255,255,255,.55)') + Array.from({ length: Math.min(40, it.posti) }, (_, i) => rect(-w / 2 + .32 + i * .7, -.75, .07, 1.5, C.scuro)).join(''); } },
    fermata: { n: 'Pensilina', geo: 'point', z: 60, pv: 5.5, def: { a: 0 }, props: [], draw: () => rect(-2, -.75, 4, 1.5, 'rgba(140,175,200,.75)', 'stroke="#1c1b19" stroke-width=".1"') + rect(-1.6, -.5, 3.2, .35, '#8a5a2b') },
    lampione: { n: 'Lampione', geo: 'point', z: 61, pv: 4, def: { a: 0 }, props: [], draw: () => '<circle r="1.1" cy="-1" fill="#f2c230" opacity=".45"/><path d="M0 0V-1.1" stroke="#1c1b19" stroke-width=".12"/><circle r=".2" fill="#1c1b19"/><circle cy="-1.1" r=".25" fill="#f2c230" stroke="#1c1b19" stroke-width=".06"/>' },
    semaforo: { n: 'Semaforo', geo: 'point', z: 61, align: true, pv: 4, def: { a: 0 }, props: [], draw: () => rect(-.5, -1.35, 1, 2.7, C.scuro, 'rx=".25"') + ['#d42a2a', '#f2c230', '#2e9e4f'].map((c, i) => `<circle cy="${-.82 + i * .82}" r=".32" fill="${c}"/>`).join('') },
    auto: { n: 'Auto', geo: 'point', z: 62, align: true, pv: 6, def: { a: 0 }, props: [], draw: () => rect(-.9, -2.25, 1.8, 4.5, '#d6dade', 'rx=".5" stroke="#1c1b19" stroke-width=".08"') + rect(-.72, -1.2, 1.44, .8, '#55606b', 'rx=".15"') + rect(-.72, 1.1, 1.44, .55, '#55606b', 'rx=".15"') },
    autobus: { n: 'Autobus', geo: 'point', z: 62, align: true, pv: 14, def: { a: 0 }, props: [], draw: () => rect(-1.27, -6, 2.55, 12, '#e8a33c', 'rx=".35" stroke="#1c1b19" stroke-width=".1"') + rect(-1.1, -5.8, 2.2, .9, '#55606b') },
    albero: { n: 'Albero', geo: 'point', z: 64, pv: 6, def: { dim: 5 }, props: [['dim', 'Chioma (m)', [1, 25, .5]]], draw: it => `<circle r="${f(it.dim / 2)}" fill="#5c8a4a" fill-opacity=".72" stroke="#3b5c2e" stroke-width=".12"/><circle r=".22" fill="#4a2f14"/>` },
    cartello: { n: 'Cartello', geo: 'point', z: 70, align: true, margin: 6, def: { a: 0, s: 'stop', sotto: '', pannello: '', dim: 5 }, props: [['s', 'Segnale', Object.fromEntries(FAMIGLIE.map(g => [g, famiglia(g)]))], ['testo', 'Valore', 'text'], SOTTO, TESTO_SOTTO, ['dim', 'Dimensione nel disegno (m)', [1, 12, .5]]], draw: suPalo },
    preavviso: { n: 'Preavviso o direzione', geo: 'point', z: 70, align: true, margin: 8, def: { a: 0, forma: '', fondo: 'blu', rot: false, sotto: '', pannello: '', dim: 9 }, props: [['forma', 'Tipo di cartello', FORME], ['fondo', 'Tipo di strada', NOMI_STRADE], ['rot', 'Rotatoria', 'bool'], SOTTO, TESTO_SOTTO, ['dim', 'Dimensione nel disegno (m)', [2, 25, .5]]], draw: suPalo },
    testo: { n: 'Testo', geo: 'point', z: 80, pv: 9, def: { a: 0, testo: 'Testo', dim: 2 }, props: [['testo', 'Testo', 'text'], ['dim', 'Altezza (m)', [.3, 20, .1]]], draw: it => text(it.testo, it.dim, C.scuro, `stroke="#fff" stroke-width="${f(it.dim * .22)}" paint-order="stroke" stroke-linejoin="round"`) },
    quota: { n: 'Quota', geo: 'pair', z: 80, pv: 9, def: { dim: 1.2 }, props: [['dim', 'Altezza del testo (m)', [.3, 10, .1]]],
      draw: (it, p) => { const L = dist(p[0], p[1]); let a = angle(unit(p[0], p[1])); const flip = a > 90 || a <= -90; if (flip) a += 180;
        const label = L.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const bars = d => at(flip ? p[1] : p[0], a, `<path d="M0 0H${f(L)}M0 -.45V.45M${f(L)} -.45V.45" fill="none" ${d}/>`);
        return bars('stroke="#fff" stroke-width=".28"') + bars('stroke="#1c1b19" stroke-width=".09"') + at([(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2], a, text(label, it.dim, C.scuro, `y="${f(-it.dim * .75)}" stroke="#fff" stroke-width="${f(it.dim * .22)}" paint-order="stroke"`)); } }
  };
  // Voci della tavolozza: [tipo, nome, proprietà di partenza]
  const PREAVVISI = [
    ['Incrocio', [[0, 'BASSANO'], [90, 'TREVISO'], [-90, 'CITTADELLA']]], ['Incrocio a T, strada a destra', [[0, 'BASSANO'], [90, 'TREVISO']]], ['Incrocio a T, strada a sinistra', [[0, 'BASSANO'], [-90, 'CITTADELLA']]],
    ['Incrocio a T, di fronte', [[90, 'TREVISO'], [-90, 'CITTADELLA']]], ['Bivio', [[35, 'TREVISO'], [-35, 'CITTADELLA']]], ['Incrocio obliquo', [[0, 'BASSANO'], [45, 'TREVISO'], [-90, 'CITTADELLA']]],
    ['Rotatoria a 4 bracci', [[0, 'BASSANO'], [90, 'TREVISO'], [-90, 'CITTADELLA']], { rot: true }], ['Rotatoria a 3 bracci', [[0, 'BASSANO'], [90, 'TREVISO']], { rot: true }],
    ['Preavviso urbano', [[0, 'centro [centro]'], [90, 'stazione [stazione]'], [-90, '[ospedale] ospedale']], { fondo: 'bianco' }], ['Preavviso di deviazione', [[0, ''], [60, 'deviazione']], { fondo: 'giallo' }],
    ['Corsie: sinistra e diritto', [[-60, 'CITTADELLA'], [0, 'BASSANO']], { forma: 'corsie' }], ['Corsie: diritto e destra', [[0, 'BASSANO'], [60, 'TREVISO']], { forma: 'corsie' }], ['Corsie: sinistra, diritto, destra', [[-60, 'CITTADELLA'], [0, 'BASSANO'], [60, 'TREVISO']], { forma: 'corsie' }],
    ['Corsie: diritto o destra', [[-60, 'CITTADELLA'], [60, 'BASSANO/TREVISO', true]], { forma: 'corsie' }], ['Corsie urbane', [[-60, 'centro'], [60, 'stazione']], { forma: 'corsie', fondo: 'bianco' }],
    ['Freccia a destra', [[90, 'TREVISO 28']], { forma: 'freccia', dim: 6 }], ['Freccia a sinistra', [[-90, 'CITTADELLA 14']], { forma: 'freccia', dim: 6 }], ['Freccia urbana a destra', [[90, '[stazione] stazione']], { forma: 'freccia', fondo: 'bianco', dim: 6 }], ['Freccia urbana a sinistra', [[-90, 'ospedale [ospedale]']], { forma: 'freccia', fondo: 'bianco', dim: 6 }],
    ['Gruppo di frecce', [[0, 'BASSANO 18'], [90, 'TREVISO 28'], [-90, 'CITTADELLA 14']], { forma: 'freccia', dim: 7 }]
  ].map(([n, l, more]) => ['preavviso', n, setBracci({ ...more }, l.map(([g, testo, main = !g && !more?.forma]) => ({ g, main, testo })))]);
  const COMPONI = 'Preavviso da comporre';
  const TAVOLOZZA = {
    Strade: [['strada'], ['strada', 'Strada a senso unico', { w: 3.5, linea: 'nessuna', frecce: true }], ['strada', 'Senso unico a 2 corsie', { w: 7, linea: 'nessuna', frecce: true, corsie: 2 }], ['strada', 'Strada con ciclabili ai lati', { w: 10, bici: 'lati' }], ['rotatoria'], ['rotatoria', 'Rotatoria con corsia ciclabile', { d: 32, anello: 9, bici: 'corsia', wb: 1.5 }], ['rotatoria', 'Rotatoria con pista ciclabile', { bici: 'pista', pedoni: true }], ['rotatoria', 'Mini rotatoria sormontabile', { d: 18, anello: 7, sorm: 2, isole: false }], ['slargo'], ['marciapiede'], ['sosta', 'Sosta in linea', { w: 2, passo: 5 }], ['sosta', 'Sosta a pettine', { w: 5, passo: 2.5 }], ['sosta', 'Sosta a spina', { w: 4.8, passo: 3.3, incl: 45 }], ['stallo'], ['corsiabus'], ['golfo'], ['isola'], ['goccia'], ['passo'], ['binario'], ['verde'], ['piazza'], ['acqua'], ['edificio']],
    Ciclabili: [['ciclabile', 'Pista a doppio senso'], ['ciclabile', 'Pista a senso unico', { w: 1.5, doppio: false }], ['ciclopedonale'], ['ciclopedonale', 'Ciclopedonale a 2 corsie', { corsie: true }], ['ciclopedonale', 'Ciclopedonale a corsie separate', { w: 4, sep: true }], ['ciclabile', 'Anello ciclabile', { chiusa: true, r: TONDO }, 'cerchio'], ['corsiabici'], ['strada', 'Strada con ciclabili ai lati', { w: 10, bici: 'lati' }], ['rotatoria', 'Rotatoria con pista ciclabile', { bici: 'pista', pedoni: true }], ['casa'], ['cordolo'], ['rastrelliera'], ['simbolo', 'Simbolo bicicletta']],
    Attraversamenti: [['pedoni'], ['pedoni', 'Pedonale rialzato', { rialzato: true }], ['attrbici'], ['attrbici', 'Ciclabile rialzato', { rialzato: true }], ['attrmisto'], ['attrmisto', 'Pedonale e ciclabile rialzato', { rialzato: true }], ['pedoni', 'Attraversamento ciclopedonale', { quadrotti: true }], ['pedoni', 'Ciclopedonale rialzato', { quadrotti: true, rialzato: true }], ['pedoni', 'Pedonale con isola salvagente', { isola: true }], ['attrbici', 'Ciclabile con isola salvagente', { isola: true }], ['attrmisto', 'Pedonale e ciclabile con isola salvagente', { isola: true }], ['pedoni', 'Ciclopedonale con isola salvagente', { quadrotti: true, isola: true }], ['piattaforma', 'Incrocio rialzato', {}, 'cerchio']],
    'Segnaletica a terra': [['arresto'], ['triangoli'], ['linea', 'Striscia continua'], ['linea', 'Striscia tratteggiata', { stile: 'tratteggiata' }], ['zebratura'], ['freccia'], ['freccia', 'Freccia destra', { verso: 'destra' }], ['freccia', 'Freccia sinistra', { verso: 'sinistra' }], ['scritta', 'Scritta STOP'], ['simbolo', 'Simbolo disabili', { s: 'disabili', colore: 'giallo' }], ['dosso'], ['bande'], ['tattile']],
    Cartelli: Object.entries(CARTELLI).flatMap(([s, [n]]) => /zona$/.test(s) ? ['30', '20'].map(v => ['cartello', `${s === 'zona' ? 'Zona' : 'Fine zona'} ${v}`, { s, testo: v }]) : [['cartello', n, { s }]]).concat(PREAVVISI),
    Arredo: [['albero'], ['siepe'], ['lampione'], ['panchina'], ['paletti'], ['recinzione'], ['guardrail'], ['cestino'], ['ricarica'], ['caditoia'], ['fermata'], ['semaforo'], ['auto'], ['autobus']],
    Note: [['quota'], ['testo']]
  };

  // percorso a corsie separate: distanza dall'asse della parte ciclabile e di quella pedonale, positiva a destra
  function split(it) {
    const g = it.gira ? -1 : 1, wb = Math.min(num(it.wb), it.w - .5);
    return { wb, bici: g * (it.w - wb) / 2, piedi: -g * wb / 2, mezzo: g * (it.w / 2 - wb) };
  }
  // un simbolo ogni 18 m, e almeno uno sui tratti corti
  const passo = p => Math.min(18, lengthOf(p) * .95);
  function halves(it, p) {
    const { wb, bici, piedi, mezzo } = split(it), bike = offset(p, bici), foot = it.w - wb, ogni = passo(p);
    return line(offset(p, piedi + Math.sign(bici) * .06), foot - .12, C.marciapiede) + line(offset(p, mezzo), .12, C.bianco) + (it.doppio ? line(bike, .12, C.bianco, '1 1') : '')
      + marks(bike, ogni, it.doppio, u => at([0, 0], u, piccolo(BICI('#fff'), .012), 1), it.doppio ? wb / 4 : 0) + marks(offset(p, piedi), ogni, false, u => at([0, 0], u, piccolo(PEDONE(C.scuro), .012), 1));
  }
  // simboli ripetuti lungo una linea; con both, anche nel verso opposto sull'altra metà
  function marks(p, step, both, body, side = 0) {
    const L = lengths(p), n = Math.floor(L.at(-1) / step);
    return Array.from({ length: Math.min(500, n) }, (_, i) => {
      const [x, y, u] = along(p, L, (i + .5) * L.at(-1) / n), r = [-u[1], u[0]];
      return at(move([x, y], r, side), 0, body(angle(u) + 90)) + (both ? at(move([x, y], r, -side), 0, body(angle(u) - 90)) : '');
    }).join('');
  }
  function stalls(it, p) {
    const skew = +it.incl === 90 || !+it.incl ? 0 : it.w / Math.tan(it.incl / D);
    return { skew, n: Math.max(0, Math.floor((lengthOf(p) - skew) / it.passo + .001)) };
  }
  // inizio delle strisce da 50 cm lungo L, saltando gap metri al centro (il passaggio nell'isola)
  const strips = (L, gap) => { const n = Math.floor(L + .5), x0 = (L - n + .5) / 2; return Array.from({ length: Math.max(0, n) }, (_, i) => x0 + i).filter(x => !gap || Math.abs(x + .25 - L / 2) >= gap / 2 + .24); };
  const zebra = (L, y, w, gap = 0) => `<path fill="#fff" d="${strips(L, gap).map(x => `M${f(x)} ${f(y)}h.5v${f(w)}h-.5z`).join('')}"/>`;
  // file di quadrotti da 50 cm con centro alle quote ys
  const quadrotti = (L, ys, gap = 0) => `<path fill="#fff" d="${ys.flatMap(y => strips(L, gap).map(x => `M${f(x)} ${f(y - .25)}h.5v.5h-.5z`)).join('')}"/>`;
  // ingombro dei quadrotti oltre le strisce pedonali: 50 cm di stacco e 50 di quadrotto
  const bordo = it => it.t === 'pedoni' && it.quadrotti ? 1 : 0;
  // Isola salvagente sull'asse: quanto è larga (0 = non c'è) e quanto sporge oltre le strisce prima della cuspide zebrata
  const rifugio = it => it.isola && TIPI[it.t]?.z === 42 ? num(it.li) || 2 : 0;
  const testata = it => 1.5 + rifugio(it) / 2;
  // misura dell'attraversamento lungo la strada, quadrotti compresi
  const ingombro = it => num(it.w) + (it.t === 'attrmisto' ? num(it.wb) + .5 : it.t === 'attrbici' ? 1 : 2 * bordo(it));
  // a raso dove si passa (art. 176 reg. CdS), con le testate rialzate ai due lati
  function island(it, L) {
    const li = rifugio(it), h = ingombro(it) / 2, x = L / 2 - li / 2, end = h + testata(it);
    return [1, -1].map(s => `<path fill="url(#dsZebra)" stroke="#fff" stroke-width=".12" d="M${f(x)} ${f(s * (end - li / 2))}L${f(L / 2)} ${f(s * (end + 4))}L${f(x + li)} ${f(s * (end - li / 2))}z"/>`
      + `<path fill="#b9b4aa" stroke="#f4f2ee" stroke-width=".25" d="M${f(x + .12)} ${f(s * (h + .12))}V${f(s * (h + 1.5))}A${f(li / 2 - .12)} ${f(li / 2 - .12)} 0 0 ${s > 0 ? 0 : 1} ${f(x + li - .12)} ${f(s * (h + 1.5))}V${f(s * (h + .12))}z"/>`).join('');
  }
  // segnale di testata nel punto q, per chi viaggia nel verso go
  const headSign = (it, s, q, go, dim = 2.2) => {
    const sign = { s, sotto: '', pannello: '', testo: '' };
    return { ...setPalo({ t: 'cartello', dim }, it.testate === 'freccia' ? [sign] : conSegnale([sign], { s: it.testate || 'lampuno' })), a: angle(go) + 90, p: [q] };
  };
  // Segnali sulle testate, girati verso chi arriva: passaggio obbligatorio a destra (art. 177 reg. CdS); a senso unico uno solo, con i passaggi ai due lati
  function headSigns(it, p, roads) {
    if (it.testate === 'nessuno') return [];
    if (it.t === 'goccia' || it.t === 'isola') return islandSigns(it, p, roads);
    if (!rifugio(it)) return [];
    const road = refugeOn({ ...it, p }, roads), one = road?.R.it.linea === 'nessuna', u = unit(...p), n = road ? road.n.u : [-u[1], u[0]];
    return (one ? [1] : [1, -1]).map(k => {
      const go = n.map(v => v * k);
      return headSign(it, one ? 'passaggi' : 'passaggio', move(mean(p), go, .3 - ingombro(it) / 2 - testata(it)), go);
    });
  }
  // Isole disegnate a mano. Goccia: sulla punta. Spartitraffico: ai due capi se sta sull'asse di una strada a doppio senso,
  // altrimenti solo dal lato di chi arriva e con i passaggi ai due lati; senza una strada sotto si segue il lato lungo
  function islandSigns(it, p, roads) {
    const c = mean(it.p), road = roads.map(R => ({ R, it: R.it, ...nearest(R.p, c) })).filter(o => o.d < o.it.w / 2 + extra(o.R.spread, o.s, 1)).sort((a, b) => a.d - b.d)[0], one = road?.it.linea === 'nessuna';
    if (it.t === 'goccia') {
      const a = num(it.a) / D, go = [Math.sin(a), -Math.cos(a)];
      return [headSign(it, one ? 'passaggi' : 'passaggio', move(c, go, .3 - it.l / 2), go, Math.min(2.2, it.l / 1.6))];
    }
    const far = p.flatMap(a => p.map(b => [a, b])).reduce((m, x) => dist(...x) > dist(...m) ? x : m), u = road ? road.u : unit(...far), side = road && (one || !inside(p, road.q));
    const go = side ? travel(road, c) : u, along = p.map(q => dot(q, go)), lo = Math.min(...along), hi = Math.max(...along), dim = Math.min(2.2, (hi - lo) / (side ? 1.6 : 3.2));
    if (!(dim > 0)) return [];
    return (side ? [1] : [1, -1]).map(k => {
      const end = k > 0 ? lo : hi, tip = mean(p.filter((_, i) => Math.abs(along[i] - end) < .3));
      return headSign(it, side ? 'passaggi' : 'passaggio', move(tip, go, k * .3), go.map(v => v * k), dim);
    });
  }
  function bikeCrossing(L, y, it, sides) {
    return (it.fondo === 'rosso' ? rect(0, y - it.w / 2, L, it.w, C.rosso) : '')
      + quadrotti(L, sides.map(s => y + s * (it.w / 2 + .25)), rifugio(it))
      + at([L / 2, y], 0, (it.doppio ? [[-1, 90], [1, -90]] : [[0, 90]]).map(([k, a]) => at([k * (rifugio(it) ? (L + rifugio(it)) / 4 : 1.2), k * it.w / 5], a, piccolo(BICI('#fff'), .011))).join(''));
  }
  const RAMPA = 1.2;
  // asse = da un marciapiede all'altro; rialzato = piattaforma con rampe da 1,2 m
  function crossing(it, p, body) {
    const L = dist(p[0], p[1]), w = ingombro(it), li = rifugio(it);
    return at(p[0], angle(unit(p[0], p[1])), (it.rialzato ? rect(0, -w / 2, L, w, C.rialzo) + ramp(L, w / 2, 1) + ramp(L, -w / 2, -1) : '') + (li ? rect(L / 2 - li / 2, -w / 2, li, w, C.marciapiede) : '') + body(L) + (li ? island(it, L) : ''));
  }
  // rampa lunga L che parte da y e scende verso s (1 o -1), con due file sfalsate di quadrati gialli da 50 cm
  function ramp(L, y, s) {
    const n = Math.max(1, Math.floor(L / .5) - 1 | 1), x0 = (L - n * .5) / 2; // sempre dispari: scacchiera simmetrica
    return rect(0, s > 0 ? y : y - RAMPA, L, RAMPA, C.rampa) + `<path fill="${C.giallo}" d="${Array.from({ length: n }, (_, i) => `M${f(x0 + i * .5)} ${f(y + s * (.35 + i % 2 * .5) - .25)}h.5v.5h-.5z`).join('')}"/>`;
  }

  // ─── Scena: gli elementi in ordine, con le strade fuse tra loro agli incroci ───
  const closedLine = p => [...p, p[0]];
  const shape = it => TIPI[it.t].geo === 'line' ? it.chiusa ? closedLine(fillet(it.p, num(it.r), true)) : fillet(it.p, num(it.r)) : TIPI[it.t].geo === 'area' ? fillet(it.p, num(it.r), true) : it.p;
  const known = it => TIPI[it.t] && it.p.length >= ({ line: it.chiusa ? 3 : 2, pair: 2, area: 3, point: 1 })[TIPI[it.t].geo];
  // raccordi fra due strade che si toccano: per ogni coppia di bracci, l'angolo fra i due bordi con un arco
  // meets raccoglie i punti d'incontro { A, B, a, b, x }, anche quelli senza raccordo
  function junctions(roads, meets = []) {
    const out = [];
    roads.forEach((A, i) => roads.slice(i + 1).forEach(B => {
      const hits = [];
      const add = (x, a, b) => { if (!hits.some(h => dist(h.x, x) < 2)) hits.push({ x, a, b }); };
      for (let j = 1, sa = 0; j < A.p.length; sa += dist(A.p[j - 1], A.p[j]), j++) for (let k = 1, sb = 0; k < B.p.length; sb += dist(B.p[k - 1], B.p[k]), k++) {
        const a = A.p[j - 1], b = B.p[k - 1], r = [A.p[j][0] - a[0], A.p[j][1] - a[1]], s = [B.p[k][0] - b[0], B.p[k][1] - b[1]], q = [b[0] - a[0], b[1] - a[1]], den = cross(r, s);
        if (Math.abs(den) < 1e-9) continue;
        const t = cross(q, s) / den, u = cross(q, r) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) add([a[0] + r[0] * t, a[1] + r[1] * t], sa + Math.hypot(...r) * t, sb + Math.hypot(...s) * u);
      }
      // una strada che finisce dentro l'altra, anche senza toccarne l'asse
      for (const [M, N, swap] of [[A, B], [B, A, true]]) if (!M.it.chiusa) for (const s of [0, M.L.at(-1)]) {
        const e = s ? M.p.at(-1) : M.p[0], n = nearest(N.p, e);
        if (n.d < N.it.w / 2) add(n.q, swap ? n.s : s, swap ? s : n.s);
      }
      hits.forEach(h => {
        meets.push({ A, B, ...h });
        const arms = (R, s) => [-1, 1].map(k => {
          const tot = R.L.at(-1), to = s + k * Math.min(3, R.it.w / 2);
          return { k, len: R.it.chiusa ? tot / 2 : k > 0 ? tot - s : s, u: along(R.p, R.L, R.it.chiusa ? (to + tot) % tot : Math.max(0, Math.min(tot, to)))[2].map(n => n * k) };
        }).filter(m => m.len > 1);
        for (const a of arms(A, h.a)) for (const b of arms(B, h.b)) {
          const th = Math.acos(Math.max(-1, Math.min(1, dot(a.u, b.u))));
          if (th < .35 || th > 2.8) continue;
          const la = B.it.w / 2 / Math.sin(th), lb = A.it.w / 2 / Math.sin(th);
          const t = Math.min(Math.min(num(A.it.rr), num(B.it.rr)) / Math.tan(th / 2), a.len - la, b.len - lb), r = t * Math.tan(th / 2);
          if (!(t > .1)) continue;
          const c = move(move(h.x, a.u, la), b.u, lb);
          out.push({ it: A.it, sides: [{ R: A, other: B, at: h.a, k: a.k, u: a.u, v: b.u, until: la + t }, { R: B, other: A, at: h.b, k: b.k, u: b.u, v: a.u, until: lb + t }], x: h.x, from: move(c, a.u, t), to: move(c, b.u, t), r, sweep: cross(a.u, b.u) > 0 ? 0 : 1, margini: A.it.margini && B.it.margini });
        }
      });
    }));
    return out;
  }
  // ─── Rotatorie: i bracci sono le strade che attraversano la circonferenza ───
  // u: direzione verso l'esterno, n: perpendicolare, c: scarto dell'asse dal centro
  function armsAt(o, r, roads) {
    return roads.flatMap(({ it, p, L, spread }) => p.slice(1).flatMap((b, i) => {
      const a = p[i], v = unit(a, b), l = dist(a, b), m = [a[0] - o[0], a[1] - o[1]], h = dot(m, v), q = h * h - dot(m, m) + r * r;
      if (q <= 0 || !l) return [];
      return [-1, 1].map(k => ({ k, t: -h + k * Math.sqrt(q) })).filter(({ t }) => t >= 0 && t < l).map(({ k, t }) => {
        const u = v.map(x => x * k), n = [-u[1], u[0]], s = L[i] + t;
        // half: larghezza del braccio dal suo asse al bordo, dal lato indicato e a d metri più in fuori
        return { it, u, n, s, k, half: (side, d = 0) => it.w / 2 + extra(spread, s + k * d, side * k), c: dot([a[0] + v[0] * t - o[0], a[1] + v[1] * t - o[1]], n), len: k > 0 ? L.at(-1) - s : s, enters: it.linea !== 'nessuna' || k < 0, both: it.linea !== 'nessuna' };
      });
    })).filter(a => a.len > 1 && Math.abs(a.c) + a.it.w / 2 < r);
  }
  const sideBike = it => it.bici === 'lati' ? num(it.wb) : 0;
  const carHalf = it => it.w / 2 - sideBike(it); // metà carreggiata, senza le corsie ciclabili
  const lanes = it => Math.max(1, Math.round(num(it.corsie)));
  // isola spartitraffico sul braccio: si ferma prima degli attraversamenti
  function islandOn(o, a) {
    const S = roundSizes(o), stop = S.pista ? S.pista - o.wb / 2 - .5 : S.zebraAt ? S.zebraAt - 2 : S.R + 11, l = Math.min(a.len, stop - S.R) - 1.6;
    return o.isole && a.both && a.it.w >= 6 && l > 1.5 ? { w: Math.min(2.4, a.it.w * .28), l } : null;
  }
  // Accanto all'isola il braccio si allarga, così le corsie non si stringono: ingresso di almeno 3,50 m, uscita di 4,00 o 4,50 m (DM 19/4/2006, tab. 6)
  function spreads(road, rounds) {
    return rounds.filter(o => o.t === 'rotatoria').flatMap(o => armsAt(o.p[0], o.d / 2, [road]).flatMap(a => {
      const isle = islandOn(o, a), wide = min => isle.w / 2 + Math.max(0, min - carHalf(a.it));
      return isle ? [{ c: o.p[0], at: a.s, k: a.k, R: o.d / 2, len: Math.min(a.len, Math.max(20, isle.l * 2.2)), enter: wide(3.5), exit: wide(o.d < 25 ? 4 : 4.5) }] : [];
    }));
  }
  // allargamento a s metri dall'inizio della strada; side: 1 = destra nel verso del disegno, -1 = sinistra
  function extra(spread, s, side) {
    return Math.max(0, ...(spread || []).map(({ at, k, R, len, enter, exit, flat = 3 }) => {
      const d = (s - at) * k, t = Math.max(0, d - flat) / (len - flat);
      return d < -R || d > len ? 0 : (side * k > 0 ? exit : enter) * (1 - t * t * (3 - 2 * t));
    }));
  }
  function widenings(R, roads) {
    const { it, p, L, spread } = R;
    return spread.map(({ c, R: ring, at, k, len }) => {
      const n = Math.ceil(len), side = (z, inset) => Array.from({ length: n + 5 }, (_, i) => { const s = Math.max(0, Math.min(L.at(-1), at + k * Math.min(len, i - 4))), [x, y, u] = along(p, L, s); return move([x, y], [-u[1], u[0]], z * (it.w / 2 + extra(spread, s, z) - inset)); });
      const edge = z => pieces(side(z, .06), q => dist(c, q) < ring || roads.some(o => o !== R && nearest(o.p, q).d < o.it.w / 2));
      return `<path d="${path([...side(1, 0), ...side(-1, 0).reverse()], true)}" fill="${C.asfalto}"/>` + (it.margini ? [1, -1].flatMap(edge).map(e => line(e, .12, C.bianco)).join('') : '');
    }).join('');
  }
  // tratti di una serie di punti che non cadono dove out è vero
  function pieces(pts, out) {
    const runs = [];
    let run = null;
    pts.forEach(q => { if (out(q)) run = null; else { if (!run) runs.push(run = []); run.push(q); } });
    return runs.filter(x => x.length > 1);
  }
  // punto del braccio alla distanza r dal centro, spostato di lat dall'asse
  const armPoint = (o, a, lat, r) => move(move(o, a.n, a.c + lat), a.u, Math.sqrt(Math.max(0, r * r - (a.c + lat) ** 2)));
  // cerchio di raggio rr tangente al bordo del braccio (lato s) e alla circonferenza: K centro, al distanza del punto di tangenza
  function tangent(o, R, a, s, rr) {
    const foot = Math.sqrt(R * R - a.c * a.c), reach = m => Math.sqrt(Math.max(0, (R + rr) ** 2 - (m + rr) ** 2));
    const m = s * a.c + a.half(s, reach(s * a.c + a.half(s)) - foot), al = reach(m);
    return { foot, m, al, K: move(move(o, a.u, al), a.n, s * (m + rr)) };
  }
  // innesto delle corsie ciclabili laterali nella ciclabile della rotatoria: curva concentrica al bordo del braccio
  function bikeJoins(road, rounds) {
    const wb = sideBike(road.it);
    return !wb ? [] : rounds.filter(o => /corsia|pista/.test(o.bici)).flatMap(o => {
      const c = o.p[0], pista = roundSizes(o).pista, R = pista ? pista + o.wb / 2 : o.d / 2, rr = pista ? 3 : Math.max(.1, num(road.it.rr));
      return armsAt(c, R, [road]).flatMap(a => [-1, 1].flatMap(s => {
        const { foot, al, K } = tangent(c, R, a, s, rr), until = al - foot, q = rr + wb / 2;
        if (until + .6 > a.len) return [];
        const a0 = Math.atan2(-a.n[1] * s, -a.n[0] * s), to = unit(K, c), turn = Math.atan2(to[1], to[0]) - a0, d = turn - TAU * Math.round(turn / TAU);
        const [x, y, u] = along(road.p, road.L, a.s + a.k * (until + .6)), start = move([x, y], [-u[1], u[0]], s * a.k * (a.half(s, until + .6) - wb / 2));
        // dopo la curva prosegue fin dentro la ciclabile della rotatoria, che la copre
        const curve = arcPts(K, q, a0, a0 + d);
        return [{ at: a.s, k: a.k, R, until, side: s * a.k, p: [start, ...curve], fill: pista ? flares(c, R, [{ ...road, it: { ...road.it, rr } }]).map(b => b.fill).join('') : '' }];
      }));
    });
  }
  // raccordo tra il bordo del braccio e la circonferenza: arco tangente a tutti e due
  function flares(o, R, roads, deep = 2) {
    return armsAt(o, R, roads).flatMap(a => [-1, 1].map(s => {
      const rr = num(a.it.rr), { foot, m, al, K } = tangent(o, R, a, s, rr);
      if (!(rr > .1) || al - foot > a.len) return null;
      const from = move(move(o, a.u, al), a.n, s * m), to = move(o, unit(o, K), R);
      const arc = `${f(from[0])} ${f(from[1])}A${f(rr)} ${f(rr)} 0 0 ${cross([from[0] - K[0], from[1] - K[1]], [to[0] - K[0], to[1] - K[1]]) > 0 ? 1 : 0} ${f(to[0])} ${f(to[1])}`, ax = move(move(o, a.u, al), a.n, a.c);
      const base = move(move(o, a.n, a.c), a.u, foot - deep); // resta dentro l'anello
      const a0 = Math.atan2(from[1] - K[1], from[0] - K[0]), a1 = Math.atan2(to[1] - K[1], to[0] - K[0]), pts = arcPts(K, rr, a0, a0 + Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)), .02);
      return { fill: `M${f(base[0])} ${f(base[1])}L${f(ax[0])} ${f(ax[1])}L${arc}Z`, edge: a.it.margini ? 'M' + arc : '', pts, area: [base, ax, ...pts], right: s * a.k, o, R };
    }).filter(Boolean));
  }
  // arco da a0 ad a1 (radianti) in senso antiorario per chi guarda, cioè nel verso di marcia
  const arcPts = (o, r, a0, a1, step = .06) => { const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step)); return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [o[0] + r * Math.cos(a), o[1] + r * Math.sin(a)]; }); };
  const TAU = 2 * Math.PI;
  // tratti di circonferenza liberi fra un braccio e l'altro
  function freeArcs(o, r, arms, pad) {
    if (!arms.length) return [closedLine(arcPts(o, r, 0, -TAU).slice(0, -1))];
    const cuts = arms.map(a => { const [x, y] = [1, -1].map(s => { const q = armPoint(o, a, s * (a.half(s) + pad), r); return Math.atan2(q[1] - o[1], q[0] - o[0]); }); return { from: x, span: ((x - y) % TAU + TAU) % TAU }; }).sort((a, b) => b.from - a.from);
    const out = [];
    let end = cuts[0].from - cuts[0].span;
    [...cuts.slice(1), { from: cuts[0].from - TAU, span: 0 }].forEach(c => { if (c.from < end - .02) out.push(arcPts(o, r, end, c.from)); end = Math.min(end, c.from - c.span); });
    return out;
  }
  const tint = it => it.t === 'ciclopedonale' && !it.sep ? '#a88a74' : C[it.fondo] || C.rosso;
  const lane = it => it.bici === 'corsia' ? num(it.wb) : 0;
  // distanze dal centro di pista e strisce pedonali; reach = ingombro totale
  function roundSizes(it) {
    const R = it.d / 2, pista = it.bici === 'pista' ? R + num(it.stacco) + it.wb / 2 : 0, zebraAt = it.pedoni ? (pista ? pista + it.wb / 2 + 2.8 : R + 7) : 0;
    return { R, pista, zebraAt, reach: zebraAt ? zebraAt + 2 : pista ? pista + it.wb / 2 : R };
  }
  // linee di precedenza di chi arriva in bici sull'anello ciclabile, dalle piste e dalle corsie ai lati delle strade
  function bikeYields(it, paths, roads) {
    const o = it.p[0], { pista } = roundSizes(it), R = pista ? pista + it.wb / 2 : it.d / 2;
    if (!it.prec || !pista && !lane(it)) return [];
    // si risale il percorso finché la linea sta tutta fuori dall'anello; lats: scarti dall'asse guardando verso l'esterno
    const line = (p, L, s, k, lats) => {
      for (let d = 0; d < 10 && s + k * d >= 0 && s + k * d <= L.at(-1); d += .1) {
        const [x, y, v] = along(p, L, s + k * d), u = v.map(z => z * k), pair = lats.map(l => move([x, y], [-u[1], u[0]], l));
        if (pair.every(q => dist(o, q) > R + .45)) return [pair];
      }
      return [];
    };
    return [...paths.filter(P => goesTo(P.it) !== 'piedi').flatMap(P => armsAt(o, R, [P]).flatMap(a => {
      const w = P.it, sep = goesTo(w) === 'lati' && split(w), misto = goesTo(w) === 'misto', y = sep ? a.k * sep.bici : 0, h = (sep ? sep.wb : w.w) / 2 - .12, half = misto ? w.corsie : w.doppio;
      return half || misto || a.k < 0 ? line(P.p, P.L, a.s, a.k, [half ? y - .06 : y + h, y - h]) : [];
    })), ...roads.flatMap(({ it: w, joins }) => (joins || []).filter(j => j.p && j.R === R && dist(o, j.p.at(-1)) < R && (w.linea === 'nessuna' ? j.k < 0 : j.side * j.k < 0)).flatMap(j => {
      const L = lengths(j.p), h = sideBike(w) / 2 - .12;
      return line(j.p, L, L.at(-1), -1, [h, -h]);
    }))];
  }
  // attraversamenti che la rotatoria mette sui bracci, come elementi normali
  function roundCrossings(it, roads) {
    const o = it.p[0], { pista, zebraAt } = roundSizes(it), pair = (r, extra) => armsAt(o, r, roads).map(a => ({ ...extra, p: [-1, 1].map(s => armPoint(o, a, s * a.half(s), r)) }));
    const straight = r => armsAt(o, r, roads).map(a => { const x = move(move(o, a.u, Math.sqrt(r * r - a.c * a.c)), a.n, a.c); return { t: 'pedoni', w: 4, p: [-1, 1].map(s => move(x, a.n, s * a.half(s))) }; });
    return [...(pista ? pair(pista, { t: 'attrbici', w: it.wb, doppio: it.doppio, fondo: it.fondo }) : []), ...(zebraAt ? straight(zebraAt) : [])];
  }

  // la strada finisce entro near metri da s, senza un'altra che la prosegue dritta
  const endsAt = (R, s, near, roads) => atEnd(R, s, near) && !follower(R, s, roads);
  const atEnd = (R, s, near) => !R.it.chiusa && Math.min(s, R.L.at(-1) - s) <= near;
  // la strada che prosegue dritta questa, oltre l'estremo più vicino a s
  function follower(R, s, roads) {
    const first = s < R.L.at(-1) / 2;
    const tip = (o, start) => start ? [o.p[0], unit(o.p[1], o.p[0])] : [o.p.at(-1), unit(o.p.at(-2), o.p.at(-1))], [e, u] = tip(R, first);
    return roads.find(o => o !== R && !o.it.chiusa && [true, false].some(b => { const [q, v] = tip(o, b); return dist(e, q) < 2 && dot(u, v) < -.8; }));
  }
  // Chi cede agli incroci. In automatico: la strada che finisce contro un'altra dà la precedenza; dove due strade si incrociano
  // si ferma allo stop la più stretta, a parità quella disegnata dopo.
  function yields(meets, roads, items) {
    const out = [], near = (t, x, d) => items.some(o => t.test(o.t) && dist(mean(o.p), x) < d);
    meets.forEach(({ A, B, a, b, x }) => {
      if (near(/^semaforo$/, x, 20)) return;
      const side = (R, s, M) => {
        const end = atEnd(R, s, M.it.w / 2), next = end && follower(R, s, roads), all = next ? [R, next] : [R];
        return { R, M, s, dead: end && !next, w: Math.max(...all.map(o => carHalf(o.it))), i: Math.min(...all.map(o => o.i)), cede: all.map(o => o.it.cede || 'auto').find(c => c !== 'auto') || 'auto' };
      };
      const p = side(A, a, B), q = side(B, b, A);
      [[p, q], [q, p]].forEach(([me, other]) => {
        const mine = me.cede !== 'auto', free = other.cede === 'nessuno';
        const gives = me.cede === 'nessuno' || me.dead && other.dead ? false : me.dead ? true : other.dead ? free
          : mine || free || other.cede === 'auto' && (me.w < other.w - .01 || Math.abs(me.w - other.w) <= .01 && me.i > other.i);
        if (!gives) return;
        const { R, M, s } = me, total = R.L.at(-1), one = R.it.linea === 'nessuna', half = carHalf(R.it);
        for (const k of one ? [-1] : [-1, 1]) {
          const len = R.it.chiusa ? total / 2 : k > 0 ? total - s : s;
          // k: verso che si allontana dall'incrocio; chi arriva tiene la destra
          const row = d => { const [px, py, u] = along(R.p, R.L, R.it.chiusa ? (s + k * d + total) % total : s + k * d), dir = u.map(v => -k * v), right = [-dir[1], dir[0]]; return { dir, right, p: [one ? -half : 0, half].map(l => move([px, py], right, l)) }; };
          for (let d = 0; d < len - 1; d += .25) {
            const { dir, right, p: l } = row(d);
            if (l.some(e => nearest(M.p, e).d < M.it.w / 2 + .9)) continue;
            // se il segno c'è già, disegnato a mano, non si ripete
            if (!near(/^(arresto|triangoli)$/, mean(l), 6) && !out.some(o => o.R === R && dist(mean(o.p), mean(l)) < 3)) out.push({ R, dir, right, p: l, kind: mine ? me.cede : me.dead || other.dead ? 'triangoli' : 'stop', room: len - d });
            break;
          }
        }
      });
    });
    return out;
  }
  // agli incroci le corsie ciclabili di due strade si uniscono con una curva concentrica al bordo
  function bikeTurns(corners, roads) {
    return corners.flatMap(({ sides, from, to, r }) => {
      const wb = Math.min(...sides.map(x => sideBike(x.R.it)));
      if (!wb) return [];
      const [a, b] = sides, th = Math.acos(Math.max(-1, Math.min(1, dot(a.u, b.u)))), t = r / Math.tan(th / 2);
      const K = move(move(from, a.u, -t), unit([0, 0], [a.u[0] + b.u[0], a.u[1] + b.u[1]]), r / Math.sin(th / 2));
      const a0 = Math.atan2(from[1] - K[1], from[0] - K[0]), turn = Math.atan2(to[1] - K[1], to[0] - K[0]) - a0;
      const arc = arcPts(K, r + wb / 2, a0, a0 + turn - TAU * Math.round(turn / TAU));
      // chi finisce qui non prosegue dritto dentro l'altra strada
      sides.forEach(({ R, other, at, k, u, v, until }) => { if (endsAt(R, at, other.it.w / 2, roads)) R.joins.push({ at, k, R: other.it.w, until, side: Math.sign(cross(u, v)) * k }); });
      return [{ i: a.R.i, wb, it: a.R.it, p: [move(arc[0], a.u, .6), ...arc, move(arc.at(-1), b.u, .6)] }];
    });
  }
  // oltre gli estremi dell'attraversamento
  const beyond = ([a, b], x) => { const s = dot(unit(a, b), [x[0] - a[0], x[1] - a[1]]); return s < 0 || s > dist(a, b); };
  // linea lungo la strada, a tratti: si interrompe negli incroci, nelle rotatorie e sotto gli attraversamenti.
  // lat(s): distanza dall'asse, positiva a destra. strip: corsia ciclabile; over: solo i suoi tratti che attraversano un'altra strada
  function centerRuns(R, roads, rounds, crossings, lat = () => 0, strip = false, over = false) {
    const total = R.L.at(-1), runs = [];
    const byRoad = (x, s, side) => roads.some(o => {
      if (o === R) return false;
      const n = nearest(o.p, x);
      if (n.d >= o.it.w / 2 + .3) return false;
      // una strada che finisce qui interrompe solo le strisce dal lato da cui arriva
      const end = o.it.chiusa ? 0 : n.s < .01 ? 1 : n.s > o.L.at(-1) - .01 ? -1 : 0;
      if (end && side && dot(end > 0 ? unit(o.p[0], o.p[1]) : unit(o.p.at(-1), o.p.at(-2)), side) < .2) return false;
      // due strade in continuazione l'una dell'altra non sono un incrocio
      return R.it.chiusa || o.it.chiusa || !((s < o.it.w || s > total - o.it.w) && (n.s < .01 || n.s > o.L.at(-1) - .01) && Math.abs(dot(n.u, along(R.p, R.L, s)[2])) > .8);
    });
    const blocked = (x, s, side) => !over && byRoad(x, s, side) || rounds.some(o => dist(o.p[0], x) < (strip && o.bici === 'pista' ? roundSizes(o).pista + o.wb / 2 : o.d / 2) + .3)
      || strip && R.joins.some(j => j.side === Math.sign(lat(s)) && (s - j.at) * j.k < j.until && (s - j.at) * j.k > -j.R) || crossings.some(o => !(strip && (o.t === 'pedoni' ? !o.rialzato : beyond(o.p, x))) && nearest(o.p, x).d < o.w / 2 + bordo(o) + (o.rialzato ? 1.4 : .5) + (o.wb ? o.wb / 2 : 0));
    let run = null, last = null;
    const step = Math.max(.5, total / 4000), dead = over && [0, total].map(s => endsAt(R, s, 0, roads));
    for (let s = 0; ; s = Math.min(total, s + step)) {
      const [x, y, u] = along(R.p, R.L, s), l = lat(s), n = [-u[1], u[0]], q = move([x, y], n, l);
      const side = l && n.map(v => v * Math.sign(l)), free = !blocked(q, s, side), here = free && (!over || byRoad(q, s, side));
      if (here) { if (!run) { runs.push(run = over && last ? [last] : []); run.end = s === 0 && dead[0]; } run.push(q); if (s >= total && dead[1]) run.end = true; }
      else { if (over && run && free) run.push(q); run = null; } // l'attraversamento tocca le corsie ai due capi
      last = free ? q : null;
      if (s >= total) break;
    }
    return runs.filter(r => r.length > 1 && !r.end);
  }
  const inside = (p, x) => p.reduce((on, b, i) => { const a = p.at(i - 1); return (a[1] > x[1]) !== (b[1] > x[1]) && x[0] < a[0] + (x[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0]) ? !on : on; }, false);
  // Incrocio rialzato: dall'area scelta, la parte di strade da alzare (zones) e le rampe sui bracci che ne escono.
  // La rampa sta di traverso alla strada, oltre le curve dell'incrocio e gli attraversamenti che toccherebbe.
  function raised(area, roads, rounds, corners, crossings) {
    const zones = [area], ramps = [], mine = corners.filter(c => inside(area, c.x));
    const half = (R, s, side) => R.it.w / 2 + extra(R.spread, s, side);
    const row = (R, s) => { const [x, y, u] = along(R.p, R.L, s), n = [-u[1], u[0]]; return { n, l: move([x, y], n, -half(R, s, -1)), c: [x, y], r: move([x, y], n, half(R, s, 1)) }; };
    roads.forEach(R => {
      const total = R.L.at(-1), n = Math.ceil(total / .25), runs = [];
      for (let i = 0, run = null; i <= n; i++) {
        const s = total * i / n, q = row(R, s), axis = inside(area, q.c);
        if (!axis && !inside(area, q.l) && !inside(area, q.r)) { run = null; continue; }
        if (!run) runs.push(run = { a: s });
        run.b = s; run.axis ||= axis;
      }
      runs.filter(x => x.axis).forEach(({ a, b }) => {
        const [from, to] = [[a, -1], [b, 1]].map(([s, k]) => {
          mine.forEach(c => c.sides.forEach(x => { if (x.R === R && x.k === k) s = k * Math.max(k * s, k * x.at + x.until); }));
          crossings.map(o => ({ n: nearest(R.p, mean(o.p)), h: (o.w + (o.wb ? o.wb + .5 : 0)) / 2 + bordo(o) + .6 })).filter(o => o.n.d < R.it.w / 2).sort((x, y) => k * (x.n.s - y.n.s))
            .forEach(({ n: { s: c }, h }) => { if (k * (s - c) < h && k * (s - c) + RAMPA > -h) s = c + k * h; });
          s = Math.max(0, Math.min(total, s));
          if (k > 0 ? s < total - .01 : s > .01) { const { l, r, n } = row(R, s); ramps.push(at(move(l, n, .12), angle(n), ramp(dist(l, r) - .24, 0, -k))); }
          return s;
        });
        const m = Math.max(1, Math.ceil(to - from)), rows = Array.from({ length: m + 1 }, (_, i) => row(R, from + (to - from) * i / m));
        zones.push([...rows.map(q => q.l), ...rows.reverse().map(q => q.r)]);
      });
    });
    return zones.length > 1 || rounds.some(o => inside(area, o.p[0])) ? { zones, ramps, corners: mine } : null;
  }
  let clips = 0; // gli identificativi dei ritagli devono essere unici in tutta la pagina
  function roadsOf(items, rounds = items.filter(it => it.t === 'rotatoria' && known(it))) {
    const roads = items.flatMap((it, i) => { if (it.t !== 'strada' || !known(it)) return []; const p = shape(it), R = { it, i, p, L: lengths(p) }; R.spread = it.chiusa ? [] : spreads(R, rounds); return [R]; });
    // anche accanto all'isola salvagente di un attraversamento la strada si allarga, se c'è posto prima dell'incrocio vicino
    items.forEach(it => {
      const x = known(it) && rifugio(it) && it.allarga !== false && refugeOn(it, roads);
      if (!x || x.R.it.chiusa) return;
      const flat = ingombro(it) / 2 + testata(it), more = rifugio(it) / 2, sides = [-1, 1].map(k => ({ c: x.n.q, at: x.n.s, k, R: 0, flat, len: clearance(x.R, x.n.s, k, roads, rounds, flat + 15), enter: more, exit: more }));
      if (sides.every(o => o.len >= flat + 5)) x.R.spread.push(...sides);
    });
    return roads;
  }
  // la strada su cui sta un attraversamento con l'isola
  function refugeOn(it, roads) {
    const c = mean(it.p), u = unit(...it.p);
    return roads.map(R => ({ R, n: nearest(R.p, c) })).filter(({ R, n }) => n.d < R.it.w / 2 && Math.abs(cross(u, n.u)) > .7).sort((a, b) => a.n.d - b.n.d)[0];
  }
  // metri liberi lungo la strada da s verso k, fino a max, prima delle curve di un incrocio o di una rotatoria
  function clearance(R, s, k, roads, rounds, max) {
    for (let d = 0; d < max; d += .5) {
      const t = s + k * d;
      if (t < 0 || t > R.L.at(-1)) return max;
      const x = along(R.p, R.L, t);
      if (rounds.some(o => dist(o.p[0], x) < o.d / 2 + 3) || roads.some(o => o !== R && nearest(o.p, x).d < o.it.w / 2 + Math.max(num(o.it.rr), num(R.it.rr)))) return d;
    }
    return max;
  }
  // corsia che resta accanto all'isola
  function laneBeside(it, roads) {
    const x = rifugio(it) && refugeOn(it, roads);
    return x ? { w: (carHalf(x.R.it) + extra(x.R.spread, x.n.s, 1) - rifugio(it) / 2) / (x.R.it.linea === 'nessuna' ? 1 : lanes(x.R.it)), wide: extra(x.R.spread, x.n.s, 1) > 0 } : null;
  }
  // Marciapiedi, percorsi e cordoli accanto a una strada che si allarga: nel disegno si spostano in fuori quanto serve.
  // Se in mezzo c'è spazio libero assorbe lui l'allargamento; se c'è un altro percorso si sposta tutta la fila. L'originale non cambia.
  const besideRoad = it => !!goesTo(it) || it.t === 'cordolo';
  // vicino a un capo agganciato alla corsia di una rotatoria il percorso resta dov'è
  function held(it, s, total, rounds) {
    return it.chiusa ? 1 : Math.min(1, ...[[it.p[0], s], [it.p.at(-1), total - s]].map(([q, d]) => inRing(q, rounds) ? Math.max(0, d - 5) / 10 : 1));
  }
  // di quanto si sposta un percorso nel punto q (a s metri dall'inizio, direzione u) per lasciare posto alla strada R e ai percorsi che ha davanti
  function shift(row, q, u, s, R, rows, rounds) {
    const { it } = row, n = nearest(R.p, q), out = n.d - R.it.w / 2, more = extra(R.spread, n.s, Math.sign(cross(n.u, [q[0] - n.q[0], q[1] - n.q[1]])));
    // il marciapiede può stare in parte sotto la strada
    if (more < .01 || out > 12 || out < (it.t === 'marciapiede' ? .1 - it.w / 2 : -.3)) return { by: 0, own: 0, v: n.q };
    // quanto manca per stare fuori, con un passaggio graduale di mezzo metro: niente spigoli dove il percorso si stacca dalla strada
    const slope = (room, need) => { const lack = need - Math.max(0, room); return Math.min(need, lack > .5 ? lack : lack < -.5 ? 0 : (lack + .5) ** 2 / 2); };
    const half = num(it.w) / 2 * Math.abs(dot(u, n.u)), hold = held(it, s, lengthOf(row.p), rounds), own = hold * slope(out - half, more);
    const by = rows.reduce((max, o) => {
      if (o.it === it) return max;
      const c = nearest(o.p, q), r = c.d < out + .3 ? nearest(R.p, c.q).d - R.it.w / 2 : Infinity;
      if (!(r < out - .1) || Math.abs(dot(c.u, n.u)) < .9) return max;
      const push = shift(o, c.q, c.u, c.s, R, rows, rounds).by;
      return push > .01 ? Math.max(max, hold * slope(out - half - r - num(o.it.w) / 2, push)) : max;
    }, own);
    return { by, own, v: n.q };
  }
  function pushed(it, roads, rows, rounds = []) {
    const wide = besideRoad(it) ? roads.filter(R => R.spread.length) : [];
    if (!wide.length) return it;
    const p = shape(it), L = lengths(p), total = L.at(-1), n = Math.max(1, Math.ceil(total)), at = [...new Set([...L, ...Array.from({ length: n }, (_, i) => total * i / n)])].sort((a, b) => a - b), dirs = at.map(s => along(p, L, s)[2]);
    let moved = false, pts = at.map(s => along(p, L, s).slice(0, 2));
    wide.forEach(R => {
      const all = pts.map((q, i) => shift({ it, p }, q, dirs[i], at[i], R, rows, rounds));
      if (!all.some(o => o.by > .01)) return;
      moved = true;
      // dove il percorso davanti comincia o finisce lo spostamento non fa scalini
      pts = pts.map((q, i) => { const near = all.filter((_, j) => Math.abs(at[j] - at[i]) < 4), by = Math.max(all[i].own, near.reduce((t, o) => t + o.by, 0) / near.length); return by > .001 ? move(q, unit(all[i].v, q), by) : q; });
    });
    if (!moved) return it;
    // via i punti allineati: le curve dei raccordi vogliono lati lunghi
    const thin = pts.filter((q, i) => !i || i === pts.length - 1 || Math.abs(cross(unit(pts[i - 1], q), unit(q, pts[i + 1]))) > 1e-4);
    return { ...it, r: 0, p: it.chiusa ? thin.slice(0, -1) : thin };
  }
  // la fessura sotto i 40 cm che resta fra un percorso e la strada allargata si riempie di cordolo
  function verge(it, roads) {
    const p = shape(it), L = lengths(p), total = L.at(-1), n = Math.max(1, Math.ceil(total * 2));
    return roads.filter(R => R.spread.length).flatMap(R => {
      const rows = Array.from({ length: n + 1 }, (_, i) => {
        const [x, y, u] = along(p, L, total * i / n), e = nearest(R.p, [x, y]), more = extra(R.spread, e.s, Math.sign(cross(e.u, [x - e.q[0], y - e.q[1]]))), v = unit([x, y], e.q), gap = e.d - R.it.w / 2 - more - num(it.w) / 2;
        return more > .01 && gap > -.1 && gap < .4 && Math.abs(dot(u, e.u)) > .85 ? [move([x, y], v, it.w / 2 - .1), move([x, y], v, it.w / 2 + gap + .2)] : null;
      });
      return pieces(rows, q => !q).map(r => path([...r.map(q => q[0]), ...r.map(q => q[1]).reverse()], true));
    }).join('');
  }
  // ─── Raccordi: dove si toccano i capi di due percorsi, larghezze e corsie passano gradualmente dall'uno all'altro ───
  // fasce di un percorso, con y = scarto dall'asse e w = larghezza
  function bands(it) {
    const k = goesTo(it);
    if (k !== 'lati') return [{ k, y: 0, w: num(it.w) }];
    const { wb, bici, piedi, mezzo } = split(it);
    return [{ k: 'bici', y: bici, w: wb, mezzo }, { k: 'piedi', y: piedi, w: it.w - wb, mezzo }];
  }
  // list: elementi già tagliati e spostati. Torna gli stessi accorciati ai capi raccordati, e i raccordi da disegnare
  function joined(list) {
    const TOL = 1.5, ways = list.filter(({ it }) => goesTo(it) && it.t !== 'corsiabici' && !it.chiusa && lengthOf(it.p) > 1).map(x => { const p = shape(x.it); return { ...x, p, L: lengths(p) }; });
    const ends = ways.flatMap(w => [0, 1].map(j => {
      const total = w.L.at(-1), T = Math.min(5, total * .45), q = j ? w.p.at(-1) : w.p[0], out = j ? unit(w.p.at(-2), q) : unit(w.p[1], q), n = j ? [-out[1], out[0]] : [out[1], -out[0]];
      const [x, y, u] = along(w.p, w.L, j ? total - T : T), sn = [-u[1], u[0]], dir = j ? u : u.map(v => -v);
      const E = { w, j, T, q, out, n, dir, at: s => move([x, y], sn, s), links: [] };
      E.bands = bands(w.it).map(b => ({ ...b, E, q: move(q, n, b.y) }));
      return E;
    }));
    const facing = (a, b) => a.w !== b.w && dot(a.out, b.out) < -.6;
    // un terzo percorso che passa di traverso è un incrocio: ci pensano già i raccordi degli incroci
    const crossed = (E, F) => ways.some(o => { if (o === E.w || o === F.w) return false; const n = nearest(o.p, E.q); return n.d < o.it.w / 2 && Math.abs(dot(n.u, E.out)) < .8; });
    const all = ends.flatMap(E => E.bands), links = [], used = new Set();
    const link = (a, b, ya, yb, lines) => { used.add(a); used.add(b); links.push({ a, b, ya, yb, lines }); };
    const whole = b => [b.y - b.w / 2, b.y + b.w / 2], same = (a, b) => (a.E.j === b.E.j ? -1 : 1);
    // stessa fascia dai due lati: prima le più vicine
    all.flatMap((a, i) => all.slice(i + 1).filter(b => a.k === b.k && facing(a.E, b.E) && dist(a.q, b.q) < TOL && !crossed(a.E, b.E)).map(b => [a, b])).sort((x, y) => dist(x[0].q, x[1].q) - dist(y[0].q, y[1].q))
      .forEach(([a, b]) => { if (used.has(a) || used.has(b)) return; const y = whole(b); link(a, b, whole(a), same(a, b) > 0 ? y : y.reverse(), [true, true]); });
    // il percorso promiscuo si divide nelle fasce che trova davanti
    all.filter(a => a.k === 'misto' && !used.has(a)).forEach(a => {
      const pos = q => dot([q[0] - a.q[0], q[1] - a.q[1]], a.E.n), near = b => Math.abs(dot([b.q[0] - a.q[0], b.q[1] - a.q[1]], a.E.out)) < TOL && Math.abs(pos(b.q)) < a.w / 2 + 1;
      const front = all.filter(b => b.k !== 'misto' && !used.has(b) && facing(a.E, b.E) && near(b) && !crossed(a.E, b.E)).map(b => ({ b, t: whole(b).map(y => [pos(move(b.E.q, b.E.n, y)), y]).sort((x, y) => x[0] - y[0]) }));
      if (!front.length || new Set(front.map(x => x.b.k)).size < front.length) return;
      const lo = Math.min(...front.map(x => x.t[0][0])), hi = Math.max(...front.map(x => x.t[1][0]));
      front.forEach(({ b, t }) => link(a, b, t.map(([v]) => ((v - lo) / (hi - lo) - .5) * a.w), t.map(x => x[1]), t.map(([v]) => v === lo || v === hi)));
    });
    if (!links.length) return { list, draw: [] };
    const busy = new Set(links.flatMap(l => [l.a.E, l.b.E])), draw = [], N = 16;
    // curva che parte da a e arriva a b tenendo la direzione dei due percorsi
    const curve = (A, ya, B, yb) => { const p = A.at(ya), q = B.at(yb), d = dist(p, q); return Array.from({ length: N + 1 }, (_, i) => { const t = i / N, h = t * t * (3 - 2 * t), m0 = t * (1 - t) ** 2 * d, m1 = t * t * (1 - t) * d; return [0, 1].map(k => p[k] * (1 - h) + q[k] * h + A.dir[k] * m0 + B.dir[k] * m1); }); };
    const walks = b => b.E.w.it.t === 'marciapiede', inner = (b, y) => Math.abs(y - b.mezzo) < .001;
    // asse della striscia di bordo: dentro la fascia, ma a cavallo della divisione fra bici e pedoni
    const edges = (b, y, out) => y.map((v, j) => out[j] && !inner(b, v) ? v + Math.sign(y[1 - j] - v) * (walks(b) ? .075 : .06) : v);
    const paint = (b, sides, mid) => {
      const { it, i } = b.E.w, walk = walks(b), color = b.k === 'piedi' ? C.marciapiede : tint(it);
      draw.push([walk ? 15.5 : b.k === 'bici' ? 25.35 : 25.3, i, `<path d="${path([...sides[0].c, ...[...sides[1].c].reverse()], true)}" fill="${color}"/>` + sides.map(({ c, on }) => on ? line(c, walk ? .15 : .12, walk ? C.cordolo : C.bianco) : '').join('') + (b.k === 'bici' && it.doppio ? line(mid, .12, C.bianco, '1 1') : '')]);
    };
    links.forEach(({ a, b, ya, yb, lines }) => {
      const ea = edges(a, ya, lines), eb = edges(b, yb, [true, true]), mid = curve(a.E, (ya[0] + ya[1]) / 2, b.E, (yb[0] + yb[1]) / 2), side = [0, 1].map(j => curve(a.E, ea[j], b.E, eb[j]));
      const on = (x, y, j) => (x === b || lines[j]) && (!inner(x, y[j]) || x.k === 'bici');
      [[a, ya, 0, N / 2 + 1], [b, yb, N / 2, N + 1]].forEach(([x, y, from, to]) => paint(x, side.map((c, j) => ({ c: c.slice(from, to), on: on(x, y, j) })), mid.slice(from, to)));
    });
    // la fascia rimasta senza seguito si stringe fino a sparire contro il bordo di quella accanto, che continua
    busy.forEach(E => E.bands.filter(b => !used.has(b)).forEach(b => {
      const l = links.find(l => l.a.E === E || l.b.E === E), [me, y, to, yt] = l.a.E === E ? [l.a, l.ya, l.b, l.yb] : [l.b, l.yb, l.a, l.ya];
      const j = y.findIndex(v => inner(me, v)), end = edges(to, yt, [true, true])[j], own = whole(b);
      paint(b, edges(b, own, [true, true]).map((e, i) => ({ c: curve(E, e, to.E, end), on: !inner(b, own[i]) || b.k === 'bici' })), curve(E, b.y, to.E, end));
    }));
    return { draw, list: list.map(x => {
      const cut = [0, 1].map(j => [...busy].find(E => E.w.it === x.it && E.j === j)?.T || 0);
      if (!cut[0] && !cut[1]) return x;
      // 10 cm restano sotto il raccordo, così non si vede la giunta
      const { p, L } = ways.find(w => w.it === x.it), a = cut[0] && cut[0] - .1, b = L.at(-1) - (cut[1] && cut[1] - .1), end = s => along(p, L, s).slice(0, 2);
      return { ...x, it: { ...x.it, r: 0, p: [end(a), ...p.filter((_, i) => L[i] > a + .01 && L[i] < b - .01), end(b)] } };
    }) };
  }
  // un percorso che finisce nella corsia ciclabile di una rotatoria si allunga sotto l'anello, che lo taglia lungo il bordo
  const inRing = (q, rounds) => rounds.some(o => lane(o) && Math.abs(dist(o.p[0], q) - o.d / 2 + .12 + lane(o) / 2) < lane(o) / 2 + .3);
  function plugged(it, rounds) {
    if (!goesTo(it) || it.chiusa) return it;
    const n = it.p.length - 1;
    return { ...it, p: it.p.map((q, j) => (j === 0 || j === n) && inRing(q, rounds) ? move(q, unit(it.p[j ? n - 1 : 1], q), num(it.w)) : q) };
  }
  // sulle strade con ciclabili ai lati l'attraversamento ciclabile o misto occupa solo la carreggiata, da una corsia ciclabile all'altra
  function trimmed(it, roads) {
    // un percorso che arriva dove la strada si allarga per l'isola si ferma al nuovo bordo
    if (goesTo(it) && !it.chiusa) return { ...it, p: it.p.map((e, j) => {
      const next = j === 0 ? it.p[1] : j === it.p.length - 1 ? it.p.at(-2) : null;
      for (const R of next ? roads : []) {
        const n = nearest(R.p, e), side = Math.sign(cross(n.u, [e[0] - n.q[0], e[1] - n.q[1]])), edge = R.it.w / 2 + extra(R.spread.filter(o => o.flat), n.s, side), u = unit(e, next), sin = side * cross(n.u, u);
        if (n.d > R.it.w / 2 - .3 && n.d < edge - .01 && sin > .5 && (edge - n.d) / sin < dist(e, next)) return move(e, u, (edge - n.d) / sin);
      }
      return e;
    }) };
    const li = rifugio(it), bikes = /^(attrbici|attrmisto)$/.test(it.t);
    if (!bikes && !li) return it;
    const p = it.p.map((e, j) => {
      const u = unit(e, it.p[1 - j]), L = dist(...it.p);
      for (const R of roads) {
        if (!sideBike(R.it) && !li) continue;
        const n = nearest(R.p, e), sin = Math.abs(cross(u, n.u)), side = Math.sign(cross(n.u, [e[0] - n.q[0], e[1] - n.q[1]])), more = extra(R.spread, n.s, side), cut = (n.d - (bikes ? carHalf(R.it) : R.it.w / 2) - more) / sin;
        // con l'isola si va sempre da un bordo all'altro, così resta sull'asse
        if (sin > .7 && (li ? cut > -4 : cut > .01) && cut < L / 2 && n.d < R.it.w / 2 + more + 2) return move(e, u, cut);
      }
      return e;
    });
    return { ...it, p };
  }
  // imbocchi di un attraversamento: dove si attaccano ciclabile (bici), marciapiede (piedi) e ciclopedonale (misto). y: scarto dall'asse, w: larghezza
  function mouths(it) {
    const bici = { k: 'bici', y: 0, w: num(it.w) }, piedi = { k: 'piedi', y: 0, w: num(it.w) }, h = (num(it.w) + num(it.wb) + .5) / 2;
    const all = it.t === 'attrbici' ? [bici] : it.t === 'pedoni' ? [piedi] : it.t === 'attrmisto' ? [{ ...piedi, y: it.w / 2 - h }, { ...bici, y: it.w + it.wb / 2 - h, w: num(it.wb) }] : [];
    const u = unit(it.p[0], it.p[1] || it.p[0]);
    if (all.length) all.push({ k: 'misto', y: 0, w: num(it.w) + num(it.wb) });
    return all.flatMap(o => it.p.map(e => ({ ...o, q: move(e, [-u[1], u[0]], o.y) })));
  }
  const goesTo = it => /^(ciclabile|corsiabici)$/.test(it?.t) ? 'bici' : it?.t === 'marciapiede' ? 'piedi' : it?.t === 'ciclopedonale' ? it.sep ? 'lati' : 'misto' : '';
  // imbocchi per un percorso: quello a corsie separate mette la ciclabile a filo del lato ciclabile
  function mouthsFor(me, it) {
    const k = goesTo(me), all = mouths(it), pick = k => all.filter(o => o.k === k);
    if (k !== 'lati') return pick(k);
    if (it.t !== 'attrmisto') return pick('misto');
    const { bici } = split(me), feet = pick('piedi');
    return pick('bici').map((o, j) => ({ ...o, bike: o.q, q: move(o.q, unit(o.q, feet[j].q), Math.abs(bici)), w: num(me.w) }));
  }
  // estremi di ciclabili, marciapiedi e ciclopedonali già disegnati
  const tips = items => items.flatMap(it => {
    const k = goesTo(it);
    if (!k || !known(it) || it.chiusa) return [];
    return [[it.p[0], unit(it.p[0], it.p[1])], [it.p.at(-1), unit(it.p.at(-2), it.p.at(-1))]].flatMap(([q, u]) => k !== 'lati' ? [{ k, q }] : ['bici', 'piedi'].map(k => ({ k, sep: true, q: move(q, [-u[1], u[0]], split(it)[k]) })));
  });
  // il percorso a corsie separate si gira da solo se arriva a un attraversamento misto con i lati scambiati
  function turned(it, items) {
    if (goesTo(it) !== 'lati' || it.chiusa) return it;
    const roads = roadsOf(items), t = tips([it]), wrong = items.some(o => o.t === 'attrmisto' && known(o) && mouthsFor(it, trimmed(o, roads)).some(e => [0, 1].some(j => dist(j ? it.p.at(-1) : it.p[0], e.q) < .1 && dist(t[2 * j].q, e.bike) > dist(t[2 * j + 1].q, e.bike))));
    return wrong ? { ...it, gira: !it.gira } : it;
  }
  // px: metri per pixel, per rendere cliccabili anche gli elementi sottili (0 = niente aree di clic)
  function scene(items, px = 0) {
    const parts = [];
    const add = (z, i, body) => { if (body) parts.push([z, `<g data-i="${i}">${body}</g>`]); };
    const roads = roadsOf(items), cut = items.map((it, i) => ({ it, i })).filter(({ it }) => known(it)).map(({ it, i }) => ({ it: trimmed(it, roads), i }));
    const rows = cut.filter(({ it }) => besideRoad(it)).map(({ it }) => ({ it, p: shape(it) })), rounds = cut.filter(({ it }) => it.t === 'rotatoria' || it.t === 'slargo').map(({ it }) => it);
    const { list, draw: joints } = joined(cut.map(({ it, i }) => ({ it: plugged(pushed(it, roads, rows, rounds), rounds), i })));
    joints.forEach(([z, i, body]) => add(z, i, body));
    roads.forEach(R => { R.joins = R.it.chiusa ? [] : bikeJoins(R, rounds); });
    const paths = list.filter(({ it }) => TIPI[it.t].top).map(({ it, i }) => { const p = shape(it); return { it: { ...it, rr: 2.5, margini: true }, i, p, L: lengths(p) }; });
    // un anello disegnato come strada chiusa in cerchio si raccorda ai bracci come una rotatoria
    const rings = roads.map(R => ({ R, o: circleOf(R.it) })).filter(x => x.o), open = roads.filter(R => !rings.some(x => x.R === R));
    const verges = list.filter(({ it }) => besideRoad(it)).map(({ it }) => verge(it, roads)).join('');
    if (verges) parts.push([14.9, `<path fill="${C.cordolo}" d="${verges}"/>`]);
    const byRound = new Map(rounds.filter(it => it.t === 'rotatoria').map(it => [it, roundCrossings(it, open)]));
    const crossings = [...list.filter(({ it }) => TIPI[it.t].z === 42).map(({ it }) => it), ...[...byRound.values()].flat()];
    const meets = [], corners = junctions(open, meets).filter(c => !rounds.some(o => dist(o.p[0], c.x) < o.d / 2)), bends = [...rounds.map(it => [it.p[0], it.d / 2]), ...rings.map(({ R, o }) => [o.c, o.R + R.it.w / 2])].flatMap(([o, r]) => flares(o, r, open));
    const turns = bikeTurns(corners, open);
    yields(meets.filter(h => !rounds.some(o => dist(o.p[0], h.x) < o.d / 2)), open, items.filter(known)).forEach(({ R, dir, right, p, kind, room }) => {
      const n = lanes(R.it), w = dist(p[0], p[1]) / n;
      add(41, R.i, kind === 'triangoli' ? TIPI.triangoli.draw({}, p) : TIPI.arresto.draw({ w: .5 }, p)
        + (room > 6 ? Array.from({ length: n }, (_, j) => at(move(move(p[0], right, w * (j + .5)), dir, -2.6), angle(dir) + 90, TIPI.scritta.draw({ testo: 'STOP', dim: Math.min(1.6, w * .32) }))).join('') : ''));
    });
    const wedge = c => `M${f(c.x[0])} ${f(c.x[1])}L${f(c.from[0])} ${f(c.from[1])}A${f(c.r)} ${f(c.r)} 0 0 ${c.sweep} ${f(c.to[0])} ${f(c.to[1])}Z`;
    const wedges = corners.length ? `<path fill="${C.asfalto}" d="${corners.map(wedge).join('')}"/>` : '';
    roads.forEach(({ it, i, p }) => {
      add(20, i, line(p, it.w, it.margini ? C.bianco : C.asfalto));
      add(20.2, i, line(p, it.w - (it.margini ? .24 : 0), C.asfalto));
    });
    if (wedges) parts.push([20.3, wedges + corners.filter(c => c.margini).map(c => `<path fill="none" stroke="#fff" stroke-width=".12" d="M${f(c.from[0])} ${f(c.from[1])}A${f(c.r)} ${f(c.r)} 0 0 ${c.sweep} ${f(c.to[0])} ${f(c.to[1])}"/>`).join('')]);
    const wide = roads.map(R => widenings(R, roads)).join('');
    if (wide) parts.push([20.25, wide]);
    // le piste si fondono con quelle che incontrano e con la ciclabile delle rotatorie
    const pathFlares = rounds.flatMap(it => { const r = it.bici === 'pista' ? roundSizes(it).pista + it.wb / 2 : it.bici === 'corsia' ? it.d / 2 : 0; return r ? paths.flatMap(B => flares(it.p[0], r, [B], .3).map(b => ({ ...b, tint: B.it.sep && b.right === -Math.sign(split(B.it).bici) ? C.marciapiede : tint(B.it) }))) : []; });
    junctions(paths).forEach(c => pathFlares.push({ fill: wedge(c), edge: `M${f(c.from[0])} ${f(c.from[1])}A${f(c.r)} ${f(c.r)} 0 0 ${c.sweep} ${f(c.to[0])} ${f(c.to[1])}`, tint: tint(c.it) }));
    if (pathFlares.length) parts.push([25.05, pathFlares.map(b => `<path fill="${b.tint}" d="${b.fill}"/><path fill="none" stroke="#fff" stroke-width=".12" d="${b.edge}"/>`).join('')]);
    const track = (i, it, p) => { add(25, i, line(p, it.w, C.bianco)); add(25.1, i, line(p, it.w - .24, tint(it))); add(25.2, i, TIPI[it.t].top(it, p)); };
    // due raccordi vicini che si incrociano: il bordo si ferma all'incontro e lo spicchio fino all'anello diventa asfalto
    const meet = b => bends.filter(o => o !== b && dist(o.pts[0], b.pts[0]) < 60 && b.pts.some(q => inside(o.area, q)));
    const gores = bends.flatMap(b => { const near = meet(b); return near.length ? pieces(b.pts, q => !near.some(o => inside(o.area, q))).map(r => path([...r, ...r.map(q => move(b.o, unit(b.o, q), b.R - .3)).reverse()], true)) : []; }).join('');
    if (bends.length) parts.push([20.3, `<path fill="${C.asfalto}" d="${bends.map(b => b.fill).join('')}"/>${gores && `<path fill="${C.asfalto}" stroke="${C.asfalto}" stroke-width=".3" d="${gores}"/>`}<path fill="none" stroke="#fff" stroke-width=".12" d="${bends.filter(b => b.edge).flatMap(b => { const near = meet(b); return near.length ? pieces(b.pts, q => near.some(o => inside(o.area, q))).map(r => path(r)) : [b.edge]; }).join('')}"/>`]);
    const bikeStrip = (i, it, wb, r) => { add(25.5, i, line(r, wb, C.bianco)); add(25.55, i, line(r, wb - .24, tint(it))); };
    turns.forEach(({ i, it, wb, p }) => bikeStrip(i, it, wb, p));
    roads.forEach(R => {
      const { it, i, p } = R, one = it.linea === 'nessuna', half = carHalf(it), n = lanes(it), wb = sideBike(it);
      const runsAt = (y, strip, over) => centerRuns(R, roads, rounds, crossings, s => y && y + Math.sign(y) * extra(R.spread, s, Math.sign(y)) * Math.min(1, Math.abs(y) / half), strip, over);
      // strisce fra le corsie dello stesso senso
      const between = Array.from({ length: n - 1 }, (_, j) => (j + 1) / n).flatMap(q => one ? [half * (2 * q - 1)] : [-half * q, half * q]);
      R.joins.filter(j => j.p).forEach(j => { add(20.25, i, j.fill && `<path fill="${C.asfalto}" d="${j.fill}"/>`); add(25, i, line(j.p, wb, C.bianco)); add(25.1, i, line(j.p, wb - .24, tint(it))); });
      if (wb) [-1, 1].forEach(k => {
        runsAt(k * (half + wb / 2), true).forEach(r => { bikeStrip(i, it, wb, r); add(25.7, i, marks(one || k > 0 ? r : [...r].reverse(), 18, false, u => at([0, 0], u, piccolo(BICI('#fff'), .012), 1))); });
        // attraversamento: quadrotti di 50 cm ai due lati (art. 146 reg. CdS)
        runsAt(k * (half + wb / 2), true, true).forEach(r => { if (it.fondo !== 'asfalto') add(25.6, i, line(r, wb, C.rosso)); add(25.4, i, [-1, 1].map(z => line(offset(r, z * (wb / 2 + .25)), .5, C.bianco, '.5 .5')).join('')); });
      });
      add(20.4, i, (one ? '' : runsAt(0).map(r => line(r, .12, C.bianco, it.linea === 'continua' ? '' : '3 3')).join(''))
        + between.flatMap(y => runsAt(y)).map(r => line(r, .12, C.bianco, '3 3')).join('')
        + (it.frecce ? Array.from({ length: one ? n : 1 }, (_, j) => marks(p, 25, false, u => at([0, 0], u, TIPI.freccia.draw({ verso: 'dritto' })), one ? half * ((2 * j + 1) / n - 1) : 0)).join('') : ''));
    });
    const lifted = new Map(list.filter(({ it }) => it.t === 'piattaforma').map(({ it }) => [it, raised(shape(it), open, rounds, corners, crossings)]).filter(x => x[1]));
    list.forEach(({ it, i }) => {
      const T = TIPI[it.t], p = shape(it), hit = px * 14;
      if (lifted.has(it)) return;
      // sull'incrocio rialzato l'attraversamento è già in quota: niente rampe sue
      if (it.rialzato && [...lifted.values()].some(o => o.zones.some(z => inside(z, mean(p))))) it = { ...it, rialzato: false };
      if (it.t === 'slargo') {
        [[20, 0, C.bianco], [20.2, .12, C.asfalto]].forEach(([z, d, c]) => add(z, i, `<circle cx="${f(it.p[0][0])}" cy="${f(it.p[0][1])}" r="${f(it.d / 2 - d)}" fill="${c}"/>`));
      } else if (it.t === 'rotatoria') {
        const [x, y] = it.p[0], { R, pista } = roundSizes(it), bw = lane(it), inner = Math.max(.3, R - it.anello), sorm = Math.min(inner - .2, num(it.sorm));
        const ring = (r, fill, more = '') => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" ${more}/>`;
        add(20, i, ring(R, C.bianco)); add(20.2, i, ring(R - .12, C.asfalto));
        add(45, i, ring(inner, C.bianco) + ring(inner - .12, sorm > 0 ? '#a98f84' : C.verde) + (sorm > 0 ? ring(inner - sorm, C.verde, `stroke="${C.cordolo}" stroke-width=".2"`) : '')
          // in Italia si gira in senso antiorario
          + [45, 135, 225, 315].map(a => at([x + (R - bw + inner) / 2 * Math.cos(a / D), y + (R - bw + inner) / 2 * Math.sin(a / D)], a, TIPI.freccia.draw({ verso: 'dritto' }), .7)).join(''));
        const o = it.p[0], arms = armsAt(o, R, open);
        if (bw) {
          // davanti ai bracci la striscia è tratteggiata, perché lì i veicoli la attraversano
          const r = R - .12 - bw / 2, all = closedLine(arcPts(o, r, 0, -TAU).slice(0, -1)), edge = closedLine(arcPts(o, R - .12 - bw, 0, -TAU).slice(0, -1));
          // coprono l'estremo delle piste che si innestano
          add(25.45, i, ring(R - .12 - bw, C.asfalto)); add(25.5, i, line(all, bw, C.asfalto));
          add(26, i, (it.fondo === 'rosso' ? line(all, bw, C.rosso) : '') + line(edge, .15, C.bianco, '1 1') + freeArcs(o, R - .12 - bw, armsAt(o, R - .12 - bw, open), 2).map(a => line(a, .15, C.bianco)).join('')
            + marks(all, 12, false, u => at([0, 0], u, piccolo(BICI('#fff'), .012), 1)));
        }
        if (pista) freeArcs(o, pista, armsAt(o, pista, open), 0).forEach(a => track(i, { t: 'ciclabile', w: it.wb, doppio: it.doppio, fondo: it.fondo }, a));
        bikeYields(it, paths, roads).forEach(q => add(41, i, TIPI.triangoli.draw({ mini: true }, q)));
        byRound.get(it).forEach(c => add(42, i, TIPI[c.t].draw(c, c.p)));
        arms.forEach(a => {
          const isle = islandOn(it, a), deg = angle(a.u) - 90;
          const on = d => move(move(o, a.u, Math.sqrt(R * R - a.c * a.c) + d), a.n, a.c);
          if (isle) add(41.5, i, at(on(1.6 + isle.l / 2), deg, TIPI.goccia.draw(isle)));
          // sulla punta esterna, verso chi entra; su un'isola corta il segnale si rimpicciolisce per starci
          if (isle && it.testate !== 'nessuno') { const o = headSign(it, 'passaggio', on(1.3 + isle.l), a.u.map(v => -v), Math.min(2.2, isle.l / 1.6)); add(70, i, at(o.p[0], o.a, suPalo(o))); }
          if (it.prec && a.enters) {
            // tutta la linea sta fuori dall'anello, anche se il braccio arriva di lato
            const lats = [a.both ? 0 : a.it.w / 2, -a.half(-1) + (bw ? sideBike(a.it) : 0)], x = Math.max(lats[1], Math.min(lats[0], -a.c)), q = on(.6 + Math.sqrt(R * R - (a.c + x) ** 2) - Math.sqrt(R * R - a.c * a.c));
            add(41, i, TIPI.triangoli.draw({}, lats.map(l => move(q, a.n, l))));
          }
        });
      } else if (T.top) track(i, it, p);
      else if (it.t !== 'strada') {
        add(T.z, i, T.geo === 'point' ? at(it.p[0], num(it.a), T.draw(it, p)) : T.draw(it, p));
        headSigns(it, p, roads).forEach(o => add(70, i, at(o.p[0], o.a, suPalo(o))));
      }
      if (hit && T.geo === 'point') add(T.z, i, `<circle cx="${f(it.p[0][0])}" cy="${f(it.p[0][1])}" r="${f(Math.max(hit / 2, .5))}" fill="transparent"/>`);
      else if (hit && T.geo !== 'area') add(T.z, i, line(p, Math.max(num(it.w), hit), 'transparent'));
    });
    // l'asfalto dentro l'incrocio rialzato si ridisegna in bordeaux, sotto alle strisce che ci sono già
    const paved = lifted.size ? parts.filter(([z, body]) => z < 27 && body.includes(C.asfalto)) : [];
    list.forEach(({ it, i }) => {
      const o = lifted.get(it);
      if (!o) return;
      const id = 'dsClip' + ++clips;
      add(20, i, `<clipPath id="${id}">${o.zones.map(z => `<path d="${path(z, true)}"/>`).join('')}${o.corners.map(c => `<path d="${wedge(c)}"/>`).join('')}</clipPath>`);
      paved.forEach(([z, body]) => add(z + .01, i, `<g clip-path="url(#${id})">${body.replaceAll(C.asfalto, C.rialzo).replace(/ data-i="\d+"/g, '')}</g>`));
      add(26.5, i, o.ramps.join(''));
    });
    return parts.sort((a, b) => a[0] - b[0]).map(x => x[1]).join('');
  }
  const DEFS = '<defs><pattern id="dsZebra" width="1.5" height="1.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width=".6" height="1.5" fill="#fff"/></pattern></defs>';

  // ─── Verifiche: misure minime di legge, solo quelle leggibili dal disegno ───
  const m = n => n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' m';
  const laneWidth = it => carHalf(it) * (it.linea === 'nessuna' ? 2 : 1) / lanes(it);
  function besideWarn(it) {
    const b = laneBeside(it, roadsOf(items));
    return !b || b.w > 2.749 ? [] : [`Accanto all’isola restano corsie di ${m(Math.max(0, b.w))}: il minimo delle nuove strade locali è ${m(2.75)} (DM 6792/2001, tab. 3.4.a)${it.allarga !== false && !b.wide ? '. Qui la strada non si allarga da sola, perché un incrocio è troppo vicino' : ''}`];
  }
  function check(it) {
    const less = (v, min) => num(v) < min - .001, out = [], DM557 = 'DM 557/1999, art. 7', DM01 = 'DM 6792/2001', bike = (v, two) => less(v, two ? 2 : 1) && out.push(`Attraversamento ciclabile: almeno ${m(two ? 2 : 1)} tra le strisce (art. 146 reg. CdS)`);
    if (it.t === 'rotatoria' && it.bici !== 'nessuna' && it.bici) out.push(...check({ t: it.bici === 'pista' ? 'ciclabile' : 'corsiabici', w: it.wb, doppio: it.doppio }));
    if (it.t === 'strada' && sideBike(it)) out.push(...check({ t: 'corsiabici', w: it.wb }));
    if (it.t === 'rotatoria') {
      const need = it.d >= 40 ? 6 : 7, free = it.anello - lane(it), DM06 = 'DM 19/4/2006';
      if (less(it.d, 14)) out.push(`Rotatoria: diametro esterno di almeno ${m(14)} (${DM06}, 4.5.1)`);
      if (less(free, need)) out.push(`Anello${lane(it) ? ' senza la corsia ciclabile' : ''} largo ${m(free)}: ${m(need)} con questo diametro (${DM06}, tab. 6)`);
    }
    const ring = /^ciclabile$|^corsiabici$/.test(it.t) && it.p && circleOf(it);
    if (ring && less(ring.R - it.w / 2, 5)) out.push(`Raggio interno ${m(Math.max(0, ring.R - it.w / 2))}: di norma oltre 5 m, 3 m in casi eccezionali (DM 557/1999, art. 8)`);
    if (it.t === 'stallo' && it.s === 'disabili' && less(it.w, 3.2) && less(it.l, 6)) out.push('Posto per disabili: largo almeno 3,20 m, oppure in linea e lungo almeno 6 m (DM 236/1989, 8.2.3; DPR 503/1996, art. 10)');
    if (it.t === 'golfo' && less(it.w, 2.7)) out.push(`Fermata: almeno ${m(2.7)} dal marciapiede (art. 151 reg. CdS)`);
    if (it.t === 'ciclabile' && less(it.w, it.doppio ? 2.5 : 1.5)) out.push(`Pista a ${it.doppio ? 'doppio senso' : 'senso unico'}: almeno ${m(it.doppio ? 2.5 : 1.5)} (${DM557})`);
    if (it.t === 'corsiabici' && less(it.w, 1.5)) out.push(`Corsia ciclabile: almeno ${m(1.5)} (${DM557})`);
    if (it.t === 'ciclopedonale' && it.sep) { const { wb } = split(it); out.push(...check({ t: 'ciclabile', w: wb, doppio: it.doppio }), ...check({ t: 'marciapiede', w: it.w - wb }).map(x => x.replace('Marciapiede', 'Parte pedonale'))); }
    else if (it.t === 'ciclopedonale' && num(it.w) <= 2.5) out.push('Percorso promiscuo: va allargato rispetto alla sola pista ciclabile, che a doppio senso è di 2,50 m (DM 557/1999)');
    if (it.t === 'marciapiede' && less(it.w, 1.5)) out.push(`Marciapiede: almeno ${m(1.5)} netti (${DM01}, 3.4.6)`);
    if (it.t === 'strada' && less(laneWidth(it), 2.75)) out.push(`Corsia sotto ${m(2.75)}, il minimo delle nuove strade locali (${DM01}, tab. 3.4.a)`);
    if (it.t === 'corsiabus' && less(it.w, 3.5)) out.push(`Corsia per autobus: almeno ${m(3.5)} (${DM01})`);
    if ((it.t === 'pedoni' || it.t === 'attrmisto') && less(it.w, 2.5)) out.push(`Strisce pedonali: almeno ${m(2.5)}, o 4 m fuori dalle strade locali e di quartiere (art. 145 reg. CdS)`);
    if (rifugio(it) && less(rifugio(it), 1.2)) out.push(`Isola salvagente: profonda almeno ${m(1.2)} (linee guida ACI 2011, tab. 4-5)`);
    if (it.t === 'cartello' && palo(it).filter(o => !lampada(o)).length > 2) out.push('Più di due segnali sullo stesso palo: di norma uno, due se servono nello stesso luogo e hanno lo stesso formato (art. 82 reg. CdS)');
    if (it.t === 'attrbici') bike(it.w, it.doppio);
    if (it.t === 'attrmisto') bike(it.wb, it.doppio);
    if (it.t === 'arresto' && less(it.w, .5)) out.push('Linea di arresto: almeno 50 cm (art. 144 reg. CdS)');
    if (it.t === 'sosta') {
      const incl = +it.incl || 90, inLine = incl === 90 && num(it.passo) >= 4;
      if (inLine && (less(it.w, 2) || less(it.passo, 5))) out.push(`Sosta in linea: stalli di almeno 2,00 × 5,00 m (${DM01}, 3.4.7)`);
      if (!inLine && less(it.passo * Math.sin(incl / D), 2.3)) out.push(`Stallo largo ${m(it.passo * Math.sin(incl / D))}: almeno ${m(2.3)} (${DM01}, 3.4.7)`);
      if (!inLine && incl !== 60 && less(it.w, incl === 90 ? 5 : 4.8)) out.push(`Fascia di sosta: almeno ${m(incl === 90 ? 5 : 4.8)} di profondità (${DM01}, 3.4.7)`);
    }
    return out;
  }

  // ─── Editor ───
  const $ = id => document.getElementById(id);
  const canDraw = () => can('progetti', 2);
  let dmap, svg, origin, kx, ky;      // metri Mercatore -> metri veri sull'ellissoide WGS84, verso est e verso nord
  let P = null;                       // progetto aperto
  let items = [], undo = [], redo = [], snap = '[]';
  let sel = -1, vertex = -1, tool = null, draft = [], cursor = null, gesture = null, dragged = false, pressed = false;
  let form = 'libera';                 // come si disegna: libera, rettangolo, cerchio
  let dirty = false, saving = null, timer = 0, conflict = false, owner = null, visible = false, opening = 0;
  let list = [], listError = false, group = 'Strade', family = FAMIGLIE[0];
  const layersBg = {};

  // Web Mercator tratta la Terra come una sfera: senza questa correzione le misure sbagliano dello 0,17%
  function scaleAt(lat) { const e2 = .00669437999014, w = 1 - e2 * Math.sin(lat / D) ** 2, c = Math.cos(lat / D); return [c / Math.sqrt(w), c * (1 - e2) / w ** 1.5]; }
  const merc = ll => L.Projection.SphericalMercator.project(L.latLng(ll));
  const toM = ll => { const q = merc(ll); return [(q.x - origin.x) * kx, (origin.y - q.y) * ky]; };
  const toLL = p => L.Projection.SphericalMercator.unproject(L.point(origin.x + p[0] / kx, origin.y - p[1] / ky));
  const pxSize = () => { const s = dmap.getSize(), a = toM(dmap.containerPointToLatLng([0, 0])), b = toM(dmap.containerPointToLatLng([s.x, s.y])); return { a, b, s, px: (b[0] - a[0]) / (s.x || 1) }; };

  function setup() {
    if (dmap) return;
    dmap = L.map('dsMap', { zoomAnimation: false, zoomControl: false, maxZoom: 22, doubleClickZoom: false });
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Avvicina', zoomOutTitle: 'Allontana' }).addTo(dmap);
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(dmap);
    layersBg.sat = L.tileLayer(satelliteLayer._url, { maxZoom: 22, maxNativeZoom: 19, attribution: satelliteLayer.options.attribution });
    layersBg.osm = L.tileLayer(osmLayer._url, { maxZoom: 22, maxNativeZoom: 19, attribution: osmLayer.options.attribution });
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'dsSvg';
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.innerHTML = DEFS + '<g id="dsItems"></g><g id="dsUi"></g>';
    dmap.getContainer().appendChild(svg);
    dmap.on('move zoom resize viewreset', () => { if (P) viewBox(); });
    dmap.on('zoomend', () => { if (P) render(); });
    dmap.on('click', onClick);
    dmap.on('mousemove', e => { if (!tool) return; const x = toM(e.latlng); cursor = closing(x) ? [...draft[0]] : snapTo(x); renderUi(); });
    dmap.getContainer().addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
    $('dsBg').addEventListener('change', background);
    $('dsAlpha').addEventListener('input', () => { $('dsItems').style.opacity = $('dsAlpha').value / 100; });
    new ResizeObserver(() => { if (visible) dmap.invalidateSize({ animate: false }); }).observe($('dsMap'));
  }
  function background() {
    Object.values(layersBg).forEach(l => dmap.removeLayer(l));
    layersBg[$('dsBg').value]?.addTo(dmap);
  }
  function viewBox() {
    const { a, b, s } = pxSize();
    svg.setAttribute('width', s.x); svg.setAttribute('height', s.y);
    svg.setAttribute('viewBox', `${a[0]} ${a[1]} ${b[0] - a[0]} ${b[1] - a[1]}`);
  }
  let frame = 0;
  const renderSoon = () => { frame ||= requestAnimationFrame(() => { frame = 0; if (P) render(); }); };
  function render() {
    viewBox();
    $('dsItems').innerHTML = scene(items, pxSize().px);
    renderUi();
  }
  const coarse = () => matchMedia('(pointer: coarse)').matches;
  const near = () => (coarse() ? 18 : 10) * pxSize().px;
  const isClosed = it => TIPI[it.t].geo === 'area' || !!it.chiusa;
  const shapes = t => /line|area/.test(TIPI[t].geo);
  // toccando il primo punto la forma si chiude
  const closing = x => !!tool && form === 'libera' && shapes(tool.t) && draft.length > 2 && dist(draft[0], x) < near();
  // punti e proprietà di quello che si sta disegnando con la forma scelta
  function formed(pts) {
    const ring = TIPI[tool.t].geo === 'line' ? { chiusa: true } : {};
    if (form === 'cerchio' && pts.length > 1) return { ...ring, r: TONDO, p: circlePts(pts[0], Math.max(.5, dist(pts[0], pts[1]))) };
    if (form === 'rettangolo' && pts.length > 2) { const [a, b, x] = pts, u = unit(a, b), n = [-u[1], u[0]], d = dot([x[0] - a[0], x[1] - a[1]], n); return { ...ring, p: [a, b, move(b, n, d), move(a, n, d)] }; }
    return { chiusa: false, p: pts };
  }
  function renderUi() {
    const px = pxSize().px, r = (coarse() ? 11 : 7) * px, dotAt = (q, attrs, fill, s = 1) => `<circle cx="${f(q[0])}" cy="${f(q[1])}" r="${r * s}" fill="${fill}" stroke="#0b5aa5" stroke-width="${2 * px}" ${attrs}/>`;
    let html = '';
    const it = items[sel] && trimmed(items[sel], roadsOf(items));
    if (tool) {
      const pts = cursor && draft.length ? [...draft, cursor] : draft;
      const ghost = { ...tool.props, t: tool.t, ...formed(pts) };
      const pole = items[poleAt(cursor)];
      if (pole) html += at(pole.p[0], num(pole.a), rect(-pole.dim / 2, -tall(pole), pole.dim, tall(pole), 'none', `stroke="#0b5aa5" stroke-width="${3 * px}" stroke-dasharray="${6 * px} ${4 * px}"`));
      else if (cursor && TIPI[tool.t].geo === 'point') html += `<g opacity=".6">${scene([aligned({ ...ghost, p: [cursor] })])}</g>`;
      else if (known(ghost)) html += `<g opacity=".7">${scene([ghost])}</g>`;
      if (pts.length > 1) html += line(pts, 2 * px, '#0b5aa5', `${6 * px} ${4 * px}`);
      // misura del tratto in corso, accanto al cursore
      if (pts.length > 1 && cursor) { const l = form === 'rettangolo' && pts.length > 2 ? Math.abs(cross(unit(pts[0], pts[1]), [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1]])) : dist(pts.at(-2), cursor); html += at(move(cursor, [0, -1], 20 * px), 0, text(form === 'cerchio' ? 'Ø ' + m(l * 2) : m(l), 14 * px, C.scuro, `stroke="#fff" stroke-width="${4 * px}" paint-order="stroke" stroke-linejoin="round"`)); }
      html += draft.map((q, i) => dotAt(q, '', !i && form === 'libera' && shapes(tool.t) && draft.length > 2 ? '#f2c230' : '#fff', .8)).join('') + (cursor ? dotAt(cursor, '', '#0b5aa5', .5) : '');
    } else if (it && known(it)) {
      const geo = TIPI[it.t].geo;
      if (geo === 'point') {
        html += `<circle cx="${f(it.p[0][0])}" cy="${f(it.p[0][1])}" r="${16 * px}" fill="none" stroke="#0b5aa5" stroke-width="${2 * px}"/>`;
        if (canDraw() && 'a' in it) { const h = rotHandle(it, px); html += line([it.p[0], h], 1.5 * px, '#0b5aa5') + dotAt(h, 'data-h="rot"', '#fff'); }
      } else {
        const ring = isClosed(it) ? closedLine(it.p) : it.p;
        html += line(ring, 2 * px, '#0b5aa5', `${6 * px} ${4 * px}`);
        if (canDraw()) {
          if (geo !== 'pair') html += ring.slice(1).map((q, i) => dotAt([(ring[i][0] + q[0]) / 2, (ring[i][1] + q[1]) / 2], `data-mid="${i + 1}"`, '#0b5aa5', .6)).join('');
          html += it.p.map((q, i) => dotAt(q, `data-h="${i}"`, i === vertex ? '#f2c230' : '#fff')).join('');
        }
      }
    }
    $('dsUi').innerHTML = html;
  }
  const rotHandle = (it, px) => move(it.p[0], [Math.sin(num(it.a) / D), -Math.cos(num(it.a) / D)], cartello(it) ? tall(it) + 18 * px : 46 * px);

  // aggancio: prima ai punti già disegnati, poi ad assi e bordi
  function snapTo(x, skip = -1) {
    if (!$('dsSnap').checked) return x;
    const tol = 10 * pxSize().px;
    const me = tool ? { ...tool.props, t: tool.t } : items[skip], t = me?.t, bike = /^(ciclabile|ciclopedonale|corsiabici)$/.test(t);
    let best = null, d = tol;
    // ciclabili e marciapiedi vanno per primi all'imbocco degli attraversamenti: ognuno al suo lato
    if (goesTo(me)) {
      const roads = roadsOf(items);
      let close = Infinity;
      const spots = items.flatMap((it, i) => i !== skip && known(it) && TIPI[it.t].z === 42 ? mouthsFor(me, trimmed(it, roads)) : []);
      // un percorso a corsie separate prosegue con una pista e un marciapiede, ognuno dal suo lato
      spots.push(...tips(items.filter((it, i) => i !== skip)).filter(e => e.sep && e.k === goesTo(me)).map(e => ({ q: e.q, w: num(me.w) })));
      spots.forEach(e => { const l = dist(e.q, x); if (l < Math.max(tol, e.w / 2 + .5) && l < close) { close = l; best = e.q; } });
      if (best) return [...best];
    }
    // le ciclabili cercano prima le altre ciclabili: piste, anello della rotatoria, corsie ai lati della strada
    if (bike) {
      const others = items.filter((it, i) => i !== skip && known(it));
      others.forEach(it => { if (TIPI[it.t].top || it.t === 'corsiabici') it.p.forEach(q => { if (dist(q, x) < d) { d = dist(q, x); best = q; } }); });
      if (best) return [...best];
      for (const it of others) if (it.t === 'rotatoria' && /corsia|pista/.test(it.bici)) {
        const c = it.p[0], R = it.d / 2, r = roundSizes(it).pista || R - .12 - it.wb / 2, l = dist(c, x);
        if (l > R - it.anello && l < r + Math.max(tol, it.wb)) return move(c, unit(c, x), r);
      }
      others.forEach(it => { if (it.t === 'strada' && sideBike(it)) [-1, 1].forEach(k => { const n = nearest(offset(shape(it), k * (carHalf(it) + it.wb / 2)), x); if (n.d < Math.max(d, it.wb / 2)) { d = n.d; best = n.q; } }); });
      if (best) return best;
    }
    // l'asse dell'attraversamento misto non è un imbocco: non va sugli estremi di piste e marciapiedi
    items.forEach((it, i) => { if (t === 'attrmisto' && goesTo(it) || goesTo(me) && TIPI[it.t]?.z === 42) return; if (i !== skip && known(it) && TIPI[it.t].geo !== 'point' || it.t === 'rotatoria') it.p.forEach(q => { if (i !== skip && dist(q, x) < d) { d = dist(q, x); best = q; } }); });
    if (best) return [...best];
    items.forEach((it, i) => {
      // le strade si agganciano a metà dell'anello, così il braccio entra nella rotatoria
      if (i !== skip && it.t === 'rotatoria' && tool?.t !== 'rotatoria') { const c = it.p[0], r = it.d / 2 - it.anello / 2, l = dist(c, x); if (l > .1 && Math.abs(l - r) < Math.max(d, it.anello / 2) && best === null && !bike && TIPI[t]?.geo === 'line') best = move(c, unit(c, x), r); }
      if (i === skip || !known(it) || TIPI[it.t].geo === 'point' || goesTo(me) && TIPI[it.t].z === 42) return;
      const p = shape(it), w = TIPI[it.t].geo === 'line' ? num(it.w) / 2 : 0;
      if (nearest(p, x).d > w + tol) return;
      (TIPI[it.t].geo === 'area' ? [[...p, p[0]]] : w ? [p, offset(p, w), offset(p, -w)] : [p]).forEach(l => { const n = nearest(l, x); if (n.d < d) { d = n.d; best = n.q; } });
    });
    return best || x;
  }
  function roadAt(x, margin = 0) {
    let best = null;
    items.forEach(it => { if (it.t !== 'strada' || !known(it)) return; const p = shape(it), n = nearest(p, x); if (n.d <= it.w / 2 + margin && (!best || n.d < best.d)) best = { ...n, it, p }; });
    return best;
  }
  // verso di marcia nel punto: si tiene la destra; nel senso unico vale il verso del disegno
  function travel(road, x) {
    const right = cross(road.u, [x[0] - road.q[0], x[1] - road.q[1]]) >= 0;
    return road.it.linea === 'nessuna' || right ? road.u : road.u.map(n => -n);
  }
  function aligned(it) {
    const T = TIPI[it.t], road = T.align && roadAt(it.p[0], T.margin || 0);
    return road ? { ...it, a: Math.round(angle(travel(road, it.p[0])) + 90) } : it;
  }
  // su una strada già disegnata basta un clic: l'elemento si mette da solo di traverso
  function acrossRoad(x) {
    const T = TIPI[tool.t], road = (T.across || T.half) && !draft.length && roadAt(x, 10 * pxSize().px); // tolleranza per il dito
    if (!road) return null;
    const d = travel(road, x), right = [-d[1], d[0]], side = Math.sign(dot(d, road.u)), spread = road.it.chiusa ? [] : spreads({ ...road, L: lengths(road.p) }, items.filter(known));
    const w = k => road.it.w / 2 + extra(spread, road.s, k * side);
    const row = [T.half && road.it.linea !== 'nessuna' ? road.q : move(road.q, right, -w(-1)), move(road.q, right, w(1))];
    return T.z === 42 ? facing({ ...tool.props, t: tool.t, p: row }, road) : row;
  }
  // l'attraversamento si mette davanti alle piste e ai marciapiedi che arrivano sulla strada; il misto si gira se serve
  function facing(it, road) {
    const ends = tips(items).map(e => ({ ...e, n: nearest(road.p, e.q) })).filter(e => e.n.d < road.it.w / 2 + 1.5), tol = Math.max(10 * pxSize().px, (num(it.w) + num(it.wb)) / 2 + 1);
    let best = { p: it.p, hits: 0, d: 0 };
    for (const p of it.t === 'attrmisto' ? [it.p, [it.p[1], it.p[0]]] : [it.p]) {
      const list = mouths({ ...it, p }).map(o => ({ ...o, s: dot([o.q[0] - road.q[0], o.q[1] - road.q[1]], road.u) }));
      ends.forEach(e => list.filter(o => o.k === e.k).forEach(o => {
        const d = dot([e.n.q[0] - road.q[0], e.n.q[1] - road.q[1]], road.u) - o.s;
        if (Math.abs(d) > tol) return;
        const moved = p.map(q => move(q, road.u, d)), hits = mouths({ ...it, p: moved }).filter(m => ends.some(x => x.k === m.k && Math.abs(dot([x.q[0] - m.q[0], x.q[1] - m.q[1]], road.u)) < Math.max(.6, m.k === 'misto' ? 0 : m.w / 2) && dist(x.q, m.q) < road.it.w / 2 + 1.5)).length;
        if (hits > best.hits || hits === best.hits && Math.abs(d) < best.d) best = { p: moved, hits, d: Math.abs(d) };
      }));
    }
    return best.p;
  }
  // spostando un attraversamento, i suoi imbocchi si agganciano a piste e marciapiedi
  function docked(it) {
    if (!$('dsSnap').checked || TIPI[it.t].z !== 42) return it.p;
    let best = [0, 0], d = Math.max(10 * pxSize().px, .5);
    const roads = roadsOf(items), ends = tips(items.map(o => goesTo(o) && known(o) ? trimmed(o, roads) : o));
    mouths(trimmed(it, roads)).forEach(o => ends.forEach(e => { const l = dist(o.q, e.q); if (e.k === o.k && l < d) { d = l; best = [e.q[0] - o.q[0], e.q[1] - o.q[1]]; } }));
    return it.p.map(q => [q[0] + best[0], q[1] + best[1]]);
  }

  function setTool(entry) {
    form = entry?.form || 'libera';
    tool = entry; draft = []; cursor = null; vertex = -1;
    if (entry) sel = -1;
    dmap.getContainer().classList.toggle('drawing', !!entry);
    document.querySelectorAll('#dsTiles button').forEach(b => b.setAttribute('aria-pressed', !!entry && b.dataset.k === entry.key));
    hint();
    render(); panel();
  }
  function hint() {
    const geo = tool && TIPI[tool.t].geo, free = geo && shapes(tool.t);
    $('dsHint').hidden = !tool;
    $('dsForm').hidden = !free; $('dsForm').value = form;
    $('dsHintText').textContent = !tool ? '' : `${tool.n}: ` + (tool.t === 'cartello' ? 'tocca dove metterlo. Se tocchi un cartello già disegnato, va sullo stesso palo.' : geo === 'point' ? 'tocca dove metterlo, anche più volte.' : geo === 'pair' ? (TIPI[tool.t].across || TIPI[tool.t].half ? 'un tocco su una strada disegnata, oppure due punti.' : 'tocca i due estremi.')
      : form === 'cerchio' ? 'tocca il centro, poi il bordo.' : form === 'rettangolo' ? 'tocca i due estremi di un lato, poi il lato opposto.'
        : geo === 'area' ? 'tocca gli angoli; per chiudere tocca il primo.' : 'tocca i punti; per finire tocca di nuovo l’ultimo, per chiudere l’anello tocca il primo.');
    $('dsFinish').hidden = !free || form !== 'libera';
  }
  function addItem(p, extra) {
    items.push(turned(aligned({ t: tool.t, ...tool.props, p, ...extra }), items));
    const many = TIPI[tool.t].geo === 'point';
    if (!many) setTool(null);
    draft = []; sel = items.length - 1;
    commit(); panel();
  }
  // con un cartello in mano: il cartello già disegnato che sta sotto il punto x
  function poleAt(x) {
    if (!x || tool?.t !== 'cartello' || !$('dsSnap').checked) return -1;
    return items.findLastIndex(it => {
      if (it.t !== 'cartello' || !known(it)) return false;
      const d = [x[0] - it.p[0][0], x[1] - it.p[0][1]], a = num(it.a) / D, dx = d[0] * Math.cos(a) + d[1] * Math.sin(a), dy = d[1] * Math.cos(a) - d[0] * Math.sin(a);
      return Math.abs(dx) < it.dim / 2 && dy < .6 && -dy < tall(it);
    });
  }
  function addToPole(i, o) {
    const it = items[i], list = palo(it), same = list.some(x => segno(x) === segno(o) && (x.testo || '') === (o.testo || '')), next = same ? list : conSegnale(list, o); // doppio clic: non si ripete
    if (!next) return setStatus('Su un palo stanno al massimo cinque elementi', 'error', 3000);
    sel = i;
    if (!same) { setPalo(it, next); commit(); setStatus('Aggiunto sullo stesso palo', 'success', 2000); }
    renderUi(); panel();
  }
  function finish() {
    if (!tool || form !== 'libera') return;
    const ok = draft.length >= (TIPI[tool.t].geo === 'area' ? 3 : 2);
    if (ok) addItem(draft, tool.props.chiusa ? { chiusa: false } : null); else setStatus(TIPI[tool.t].geo === 'area' ? 'Servono almeno tre punti' : 'Servono almeno due punti', 'error', 2500);
  }
  function onClick(e) {
    if (!P || pressed) return; // il gesto era già uno spostamento
    const x = toM(e.latlng);
    if (!tool) {
      const hit = e.originalEvent.target.closest?.('[data-i]');
      if (e.originalEvent.target.closest?.('[data-h], [data-mid]')) return;
      select(hit ? +hit.dataset.i : -1);
      return;
    }
    const pole = poleAt(x);
    if (pole >= 0) return addToPole(pole, { s: tool.props.s, testo: tool.props.testo || '' });
    const q = snapTo(x), geo = TIPI[tool.t].geo;
    if (geo === 'point') return addItem([q]);
    const placed = acrossRoad(x);
    if (placed) return addItem(placed);
    if (shapes(tool.t) && form !== 'libera') {
      if (draft.length && dist(draft.at(-1), q) < .3) return; // doppio clic
      draft.push(q);
      if (draft.length === (form === 'cerchio' ? 2 : 3)) { const { p, ...extra } = formed(draft); return addItem(p, extra); }
      return renderUi();
    }
    // secondo tocco sull'ultimo punto (o doppio clic) = fine; sul primo = forma chiusa
    if (closing(x)) return addItem(draft, geo === 'line' ? { chiusa: true } : null);
    if (draft.length && dist(draft.at(-1), q) < near()) { if (draft.length > 1) finish(); return; }
    draft.push(q);
    if (geo === 'pair' && draft.length === 2) return addItem(draft);
    renderUi();
  }
  function reshape(kind) {
    const it = items[sel];
    if (!it || !canDraw() || !shapes(it.t)) return;
    const line = TIPI[it.t].geo === 'line', wasCircle = circleOf(it);
    if (kind === 'square') { if (it.p.length < 3) return; it.p = squared(it.p, isClosed(it)); if (wasCircle) it.r = TIPI[it.t].def.r; }
    else if (kind === 'circle') { if (wasCircle) return; it.p = rounded(it.p); it.r = TONDO; if (line) it.chiusa = true; }
    else if (line && (it.chiusa || it.p.length > 2)) it.chiusa = !it.chiusa;
    vertex = -1; commit(); panel();
  }
  function select(i) { sel = i; vertex = -1; renderUi(); panel(); }

  function onDown(e) {
    if (gesture) { gesture = null; dmap.dragging.enable(); restore(snap); return; } // secondo dito: si annulla e si zooma
    dragged = pressed = false;
    if (!P || tool || !canDraw() || e.button) return;
    const el = e.target, h = el.closest?.('[data-h]'), mid = el.closest?.('[data-mid]'), g = el.closest?.('[data-i]');
    if (!h && !mid && !g) return;
    if (g && !h && !mid && e.pointerType !== 'mouse' && +g.dataset.i !== sel) return; // col dito: prima si sceglie, poi si sposta
    if (g && !h && !mid && +g.dataset.i !== sel) select(+g.dataset.i);
    const it = items[sel], x = toM(dmap.mouseEventToLatLng(e)), circle = !mid && h && circleOf(it);
    if (mid) { vertex = +mid.dataset.mid; it.p.splice(vertex, 0, x); }
    gesture = { kind: h?.dataset.h === 'rot' ? 'rot' : h || mid ? 'point' : 'move', x, circle, from: it.p.map(q => [...q]), cx: e.clientX, cy: e.clientY, id: e.pointerId };
    if (h && gesture.kind === 'point') { vertex = +h.dataset.h; renderUi(); panel(); }
    pressed = true;
    dmap.dragging.disable();
    svg.setPointerCapture(e.pointerId);
  }
  function onMove(e) {
    if (!gesture || e.pointerId !== gesture.id) return;
    if (!dragged && Math.hypot(e.clientX - gesture.cx, e.clientY - gesture.cy) < 4) return;
    dragged = true;
    const it = items[sel], x = toM(dmap.mouseEventToLatLng(e));
    if (gesture.kind === 'rot') { const a = Math.round(angle(unit(it.p[0], x)) + 90); it.a = e.shiftKey ? Math.round(a / 15) * 15 : a; }
    else if (gesture.circle) { const c = gesture.circle.c, q = snapTo(x, sel); it.p = circlePts(c, Math.max(.5, dist(c, q) * APOTEMA), Math.atan2(q[1] - c[1], q[0] - c[0]) - vertex * TAU / LATI); } // un cerchio resta cerchio
    else if (gesture.kind === 'point') it.p[vertex] = snapTo(x, sel);
    else { it.p = gesture.from.map(q => [q[0] + x[0] - gesture.x[0], q[1] + x[1] - gesture.x[1]]); it.p = docked(it); }
    renderSoon();
  }
  function onUp(e) {
    if (!gesture || e.pointerId !== gesture.id) return;
    const it = items[sel], n = it.p.length, wasPoint = gesture.kind === 'point';
    gesture = null;
    dmap.dragging.enable();
    // un estremo portato sull'altro chiude la linea
    if (dragged && wasPoint && TIPI[it.t].geo === 'line' && !it.chiusa && n > 3 && (vertex === 0 || vertex === n - 1) && dist(it.p[0], it.p[n - 1]) < near()) { it.p.splice(vertex, 1); it.chiusa = true; vertex = -1; }
    if (dragged && wasPoint) items[sel] = turned(it, items);
    commit(); panel();
  }

  // ─── Modifiche, annulla e salvataggio ───
  const itemsJson = () => JSON.stringify(items, (key, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v);
  function commit() {
    const now = itemsJson();
    if (now !== snap) { undo.push(snap); if (undo.length > 200) undo.shift(); redo = []; snap = now; items = JSON.parse(now); touch(); }
    render(); buttons();
  }
  function restore(json) { items = JSON.parse(json); snap = json; if (sel >= items.length) sel = -1; vertex = -1; render(); panel(); buttons(); }
  function step(from, to) { if (!from.length || !canDraw()) return; to.push(snap); restore(from.pop()); touch(); buttons(); }
  function buttons() { $('dsUndo').disabled = !undo.length; $('dsRedo').disabled = !redo.length; }
  function touch() { dirty = true; saveState('Da salvare'); clearTimeout(timer); timer = setTimeout(save, 1200); }
  const saveState = (s, bad) => { $('dsSaved').textContent = s; $('dsSaved').classList.toggle('bad', !!bad); };
  // il disegno si salva da solo; se cade la rete si riprova, se qualcun altro ha salvato ci si ferma e si chiede
  function save() {
    clearTimeout(timer);
    if (saving) return saving.then(() => dirty && !conflict ? save() : undefined);
    if (!dirty || conflict || !P) return Promise.resolve();
    const p = P;
    dirty = false;
    saveState('Salvataggio…');
    saving = (async () => {
      try {
        const res = await apiFetch('/api/projects/' + p.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: p.title, items, intervention_id: p.intervention_id, rev: p.rev }) });
        const data = await res.json().catch(() => ({}));
        if (res.ok) { p.rev = data.rev; if (!dirty) saveState('Salvato'); return; }
        dirty = true;
        const why = typeof data.detail === 'string' ? data.detail : 'Salvataggio non riuscito';
        saveState('Non salvato', true);
        if (res.status === 409) { conflict = true; panel(); }
        setStatus(why, 'error', 6000);
      } catch (err) {
        dirty = true;
        saveState('Non salvato', true);
        if (err.message !== 'Non autenticato') timer = setTimeout(save, 8000);
      }
    })().finally(() => { saving = null; });
    return saving;
  }
  window.addEventListener('beforeunload', e => { if (dirty || saving) e.preventDefault(); });

  // ─── Pannello delle proprietà ───
  const norms = t => { const v = NORME.per(t), g = NORME.per(t, NORME.GUIDA); return (v.length ? `<h3>Misure di legge</h3>${v.map((x, i) => NORME.voce(x, !i)).join('')}` : '') + (g.length ? `<h3>Regole e competenze</h3>${g.map(x => NORME.voce(x)).join('')}` : ''); };
  function panel() {
    const box = $('dsPanel'), it = items[sel], edit = canDraw();
    if (!P) { box.innerHTML = ''; return; }
    $('v-progetto').classList.toggle('has-sel', !!it || conflict);
    const options = (kind, v) => Object.entries(kind).map(([o, t]) => typeof t === 'object' ? `<optgroup label="${o}">${options(t, v)}</optgroup>` : `<option value="${o}"${o === String(v) ? ' selected' : ''}>${t}</option>`).join('');
    const field = ([key, label, kind], v) => kind === 'bool' ? `<label class="ds-check"><input type="checkbox" data-p="${key}"${v ? ' checked' : ''}>${label}</label>`
      : `<label>${label}${kind === 'text' ? `<input type="text" data-p="${key}" maxlength="100" value="${escapeHtml(String(v ?? ''))}">`
        : Array.isArray(kind) ? `<input type="number" inputmode="decimal" data-p="${key}" min="${kind[0]}" max="${kind[1]}" step="${kind[2]}" value="${num(v)}">`
          : `<select data-p="${key}">${options(kind, v)}</select>`}</label>`;
    let html = conflict ? `<div class="stats-missing">Un’altra persona ha salvato questo progetto mentre lo modificavi. Le tue ultime modifiche non sono salvate.<br><button type="button" class="btn" id="dsReload">Carica la sua versione</button> <button type="button" class="btn" id="dsForce">Tieni la mia</button></div>` : '';
    if (it && known(it)) {
      const T = TIPI[it.t], p = shape(it), geo = T.geo, info = [];
      if (geo === 'line' || geo === 'pair') info.push(`${it.chiusa ? 'Perimetro' : 'Lunghezza'} ${m(lengthOf(geo === 'pair' ? trimmed(it, roadsOf(items)).p : p))}`);
      if (geo === 'area') info.push(`Superficie ${Math.round(Math.abs(surface(p))).toLocaleString('it-IT')} m²`);
      if (it.t === 'strada') info.push(`corsie da ${m(laneWidth(it))}`);
      if (it.t === 'sosta') { const { n } = stalls(it, p); info.push(n === 1 ? '1 posto' : `${n} posti`); }
      const circle = circleOf(it), noBike = 'bici' in T.def && (!it.bici || it.bici === 'nessuna'), noTrack = it.t === 'rotatoria' && it.bici !== 'pista';
      const props = T.props.filter(([key]) => !(/^(li|allarga|testate)$/.test(key) && ('isola' in T.def && !it.isola || 'isole' in T.def && !it.isole) || it.t === 'preavviso' && it.forma && key === 'rot' || it.t === 'cartello' && key !== 'dim' || circle && key === 'r' || noBike && /^(wb|fondo)$/.test(key) || noTrack && /^(doppio|stacco)$/.test(key) || it.t === 'ciclopedonale' && (it.sep ? key === 'corsie' : /^(wb|doppio|fondo|gira)$/.test(key))));
      const shapeBtns = !shapes(it.t) ? '' : `<h3>Forma</h3><div class="ds-acts">${it.p.length > 2 ? '<button type="button" class="btn" data-shape="square" title="Porta gli angoli a 90° (Q)">Squadra</button>' : ''}${circle ? '' : '<button type="button" class="btn" data-shape="circle" title="Trasforma in cerchio (O)">Cerchio</button>'}${geo === 'line' && it.p.length > 2 ? `<button type="button" class="btn" data-shape="close">${it.chiusa ? 'Apri' : 'Chiudi'}</button>` : ''}</div>`;
      html += `<h2>${it.t === 'cartello' ? palo(it).length > 1 ? 'Più segnali su un palo' : CARTELLI[segno(it)][0] : bordo(it) ? 'Attraversamento ciclopedonale' : T.n}</h2>${info.length ? `<p>${info.join(', ')}</p>` : ''}`
        + [...check(it), ...besideWarn(it)].map(w => `<p class="ds-warn">${w}</p>`).join('')
        + (it.t === 'preavviso' ? composer(it, edit, options) + '<h3>Cartello</h3>' : it.t === 'cartello' ? poleSigns(it, edit, options) : '')
        + `<fieldset${edit ? '' : ' disabled'}>${circle ? `<label>Diametro${geo === 'line' ? ' dell’asse' : ''} (m)<input type="number" inputmode="decimal" data-p="cerchio" min="1" max="900" step=".1" value="${Math.round(circle.R * 200) / 100}"></label>` : ''}${props.map(x => field(x, it[x[0]] ?? T.def[x[0]])).join('')}${'a' in it ? field(['a', 'Rotazione (gradi)', [-360, 360, 1]], it.a) : ''}</fieldset>`
        + (edit ? shapeBtns : '')
        + (edit ? `<div class="ds-acts">${vertex >= 0 && it.p.length > (isClosed(it) ? 3 : 2) ? '<button type="button" class="btn" id="dsDelPoint">Togli il punto</button>' : ''}<button type="button" class="btn" id="dsCopy">Duplica</button><button type="button" class="btn" id="dsDel">Elimina</button></div>` : '') + norms(it.t);
    } else if (tool) {
      html += `<h2>${tool.n}</h2>` + norms(tool.t);
    } else {
      const warns = items.flatMap((x, i) => known(x) ? check(x).map(w => [i, w]) : []);
      const linked = can('interventi') ? interventions : [];
      html += `<h2>Progetto</h2><fieldset${edit ? '' : ' disabled'}><label>Titolo<input type="text" id="dsTitle" maxlength="200" value="${escapeHtml(P.title)}"></label>`
        + (can('interventi') ? `<label>Intervento collegato<select id="dsLink"><option value="">Nessuno</option>${linked.map(iv => `<option value="${iv.id}"${iv.id === P.intervention_id ? ' selected' : ''}>${escapeHtml(iv.title)}</option>`).join('')}</select></label>` : '') + '</fieldset>'
        + (P.intervention_id && can('interventi') ? `<p><a href="#intervento-${P.intervention_id}">Apri l’intervento</a></p>` : '')
        + `<h3>Verifiche</h3>${warns.length ? `<ul class="ds-checks">${warns.map(([i, w]) => `<li><button type="button" data-go="${i}">${w}</button></li>`).join('')}</ul>` : `<p>${items.length ? 'Nessuna misura sotto i minimi controllati.' : 'Il disegno è vuoto: scegli un elemento e tocca la mappa.'}</p>`}`
        + '<p class="mut">Controlla solo alcune larghezze minime di legge. Non sostituisce la verifica di un tecnico.</p>'
        + '<p class="mut">Le misure sono metri reali sul terreno. La foto aerea non è un rilievo: il dettaglio è di circa 20 cm, quindi una larghezza ricalcata va ricontrollata sul posto.</p>'
        + `<h3>Misure di legge</h3>${NORME.VOCI.map(v => NORME.voce(v)).join('')}<h3>Regole e competenze</h3>${NORME.GUIDA.map(v => NORME.voce(v)).join('')}`
        + (edit ? '<div class="ds-acts"><button type="button" class="btn" id="dsDelProject">Elimina progetto</button></div>' : '');
    }
    box.innerHTML = html;
  }
  // compositore dei preavvisi: anteprima con le frecce da trascinare e un riquadro per freccia
  function preview(it) {
    const { x, y, w, h, body, arms } = preavviso(it);
    return { box: [x, y, w, h].map(f).join(' '), html: body + arms.map((a, i) => `<circle data-arm="${i}" cx="${f(a.tip[0])}" cy="${f(a.tip[1])}" r="9" fill="#fff" fill-opacity=".01" stroke="#f2c230" stroke-width="1.2" stroke-dasharray="2 1.5"/>`).join('') };
  }
  function composer(it, edit, options) {
    const v = preview(it), list = bracci(it), signs = { '': 'Nessuno', Divieto: famiglia('Divieto'), Obbligo: famiglia('Obbligo'), Pericolo: famiglia('Pericolo'), Indicazione: famiglia('Indicazione') }, symbols = { '': 'Scegli…', ...Object.fromEntries(FAMIGLIE.filter(g => g.startsWith('Simboli')).map(g => [g, famiglia(g)])) }, what = it.forma === 'corsie' ? 'Corsia' : 'Freccia';
    return `<h3>${it.forma === 'corsie' ? 'Corsie, da sinistra a destra' : 'Frecce'}</h3>${edit ? '<p>Trascina una freccia per cambiarne l’angolo.</p>' : ''}<svg id="dsPre" viewBox="${v.box}" role="img" aria-label="Anteprima del cartello">${edit ? v.html : preavviso(it).body}</svg>`
      + list.map((b, i) => `<fieldset class="ds-arm"${edit ? '' : ' disabled'}><legend>${what} ${i + 1}</legend>
        <label>Destinazioni (/ per andare a capo)<input type="text" maxlength="120" data-p="b${i}.testo" value="${escapeHtml(b.testo)}"></label>
        <label>Aggiungi un simbolo alla scritta<select data-armsym="${i}">${options(symbols, '')}</select></label>
        <label>Angolo (0 = diritto, 90 = destra, -90 = sinistra)<input type="number" min="-180" max="180" step="5" data-p="b${i}.g" value="${b.g}"></label>
        <label>Fondo della scritta<select data-p="b${i}.fondo">${options({ '': 'Come il cartello', ...NOMI_STRADE }, b.fondo)}</select></label>
        <label>${it.forma ? 'Segnale' : 'Segnale sulla strada'}<select data-p="b${i}.segnale">${options(signs, b.segnale)}</select></label>
        ${it.forma === 'freccia' ? '' : `<label class="ds-check"><input type="checkbox" data-p="b${i}.main"${b.main ? ' checked' : ''}>${it.forma ? 'Anche diritto' : 'Strada principale (freccia grossa)'}</label>`}
        ${edit && it.forma && list.length > 1 ? `<div class="ds-acts">${[-1, 1].map(d => `<button type="button" class="btn" data-armmove="${i},${d}"${list[i + d] ? '' : ' disabled'}>${it.forma === 'corsie' ? d < 0 ? '← A sinistra' : 'A destra →' : d < 0 ? '↑ Su' : '↓ Giù'}</button>`).join('')}</div>` : ''}
        ${edit && list.length > 1 ? `<button type="button" class="btn" data-armdel="${i}">Togli la ${what.toLowerCase()}</button>` : ''}</fieldset>`).join('')
      + (edit && list.length < BRACCI.length ? '<div class="ds-acts"><button type="button" class="btn" id="dsArmAdd">Aggiungi una ${what.toLowerCase()}</button></div>' : '');
  }
  // i segnali di un palo, dall'alto in basso
  function poleSigns(it, edit, options) {
    const list = palo(it), dis = edit ? '' : ' disabled', all = kinds => Object.fromEntries(kinds.map(g => [g, famiglia(g)]));
    return list.map((o, i) => {
      const k = segno(o), key = p => i ? `q${i}.${p}` : p, value = VALORI[k];
      return `<fieldset class="ds-arm"${dis}><legend>${list.length > 1 ? `${i + 1}. ${CARTELLI[k][0]}` : 'Segnale'}</legend>
        <label>Segnale<select data-p="${key('s')}">${options(all(FAMIGLIE), k)}</select></label>
        ${value ? `<label>Valore<input type="text" data-p="${key('testo')}" maxlength="${TESTO_PALO}" value="${escapeHtml(o.testo || value[0])}"></label>` : ''}
        ${lampada(o) ? '' : `<label>${SOTTO[1]}<select data-p="${key('sotto')}">${options(SOTTO[2], o.sotto)}</select></label>
        <label>${TESTO_SOTTO[1]}<input type="text" data-p="${key('pannello')}" maxlength="${TESTO_PALO}" value="${escapeHtml(o.pannello)}"></label>`}
        ${edit && list.length > 1 ? `<div class="ds-acts">${[-1, 1].map(d => `<button type="button" class="btn" data-polemove="${i},${d}"${list[i + d] ? '' : ' disabled'}>${d < 0 ? '↑ Su' : '↓ Giù'}</button>`).join('')}<button type="button" class="btn" data-poledel="${i}">Togli</button></div>` : ''}</fieldset>`;
    }).join('') + (edit && list.length <= POSTI.length ? `<label>Aggiungi sullo stesso palo<select id="dsPoleAdd"><option value="">Scegli…</option>${options(all(['Lampeggianti', ...FAMIGLIE.filter(g => g !== 'Lampeggianti')]), '')}</select></label>` : '');
  }
  function redrawPreview(frozen) { const v = preview(items[sel]); $('dsPre').innerHTML = v.html; if (!frozen) $('dsPre').setAttribute('viewBox', v.box); }
  function onArmDown(e) {
    const h = e.target.closest?.('[data-arm]');
    if (!h || !canDraw()) return;
    e.preventDefault();
    const i = +h.dataset.arm, pre = $('dsPre'), m = pre.getScreenCTM(), who = sel, o = preavviso(items[sel]).arms[i].o;
    pre.setPointerCapture(e.pointerId); // l'anteprima resta, le frecce si ridisegnano
    const go = ev => {
      if (ev.pointerId !== e.pointerId || sel !== who) return;
      const g = Math.atan2(ev.clientX - m.e - o[0] * m.a, m.f + o[1] * m.d - ev.clientY) * D, step = ev.shiftKey ? 1 : 5, list = bracci(items[sel]);
      list[i].g = Math.round(g / step) * step;
      setBracci(items[sel], list); redrawPreview(true); renderSoon();
    };
    const end = ev => {
      if (ev.pointerId !== e.pointerId) return;
      ['pointermove', 'pointerup', 'pointercancel'].forEach(n => window.removeEventListener(n, n === 'pointermove' ? go : end));
      if (sel === who) { commit(); panel(); }
    };
    window.addEventListener('pointermove', go); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  }
  function onPanelInput(e) {
    const el = e.target;
    if (el.id === 'dsTitle') { if (el.value.trim()) { P.title = el.value.trim(); $('dsName').textContent = P.title; touch(); } return; }
    if (el.id === 'dsLink') { P.intervention_id = +el.value || null; reference(); touch(); panel(); return; }
    if (el.id === 'dsPoleAdd') {
      if (e.type !== 'change' || !el.value) return;
      setPalo(items[sel], conSegnale(palo(items[sel]), { s: el.value })); commit();
      setTimeout(() => { panel(); $('dsPoleAdd')?.focus(); });
      return;
    }
    if (el.dataset.armsym) {
      if (e.type !== 'change' || !el.value) return;
      const it = items[sel], i = +el.dataset.armsym, list = bracci(it), testo = `${list[i].testo} [${el.value.slice(1)}]`.trim();
      if (testo.length > 120) { setStatus('La scritta è troppo lunga', 'error', 2500); el.value = ''; return; }
      list[i].testo = testo; setBracci(it, list); commit();
      setTimeout(() => { panel(); $('dsPanel').querySelector(`[data-armsym="${i}"]`)?.focus(); });
      return;
    }
    const key = el.dataset.p, it = items[sel];
    if (!key || !it) return;
    if (el.type === 'number' && (el.value === '' || +el.value < +el.min || +el.value > +el.max)) { if (e.type === 'change') { setStatus(`Valore tra ${el.min} e ${el.max}`, 'error', 2500); panel(); } return; }
    const arm = /^b(\d)\.(\w+)$/.exec(key);
    if (arm) { const list = bracci(it); list[arm[1]][arm[2]] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value; setBracci(it, list); }
    else if (/^q\d\./.test(key)) { const list = palo(it), [i, k] = key.slice(1).split('.'); list[i][k] = el.value; if (k === 's') list[i].testo = ''; setPalo(it, list); }
    else if (key === 'cerchio') { const c = circleOf(it); if (c) it.p = circlePts(c.c, el.value / 2, Math.atan2(it.p[0][1] - c.c[1], it.p[0][0] - c.c[0])); }
    else {
      const was = it.t === 'strada' && [carHalf(it), lanes(it)];
      if (key === 'bici' && !it.wb) it.wb = TIPI[it.t].def.wb;
      if (key === 'sep' && el.checked) { const { r, sep, ...def } = TIPI.ciclopedonale.def; Object.assign(it, { ...def, ...it }); it.w = Math.max(it.w, it.wb + 1.5); }
      it[key] = el.type === 'checkbox' ? el.checked : el.type === 'number' || key === 'incl' ? +el.value : el.value;
      // aggiungendo corsie o ciclabili si allarga la strada, non si stringono le corsie
      if (was && /^(corsie|bici|wb)$/.test(key)) it.w = Math.min(40, f(2 * (was[0] * lanes(it) / was[1] + sideBike(it))));
    }
    if (key === 's' && it.t === 'cartello') delete it.testo;
    if (it.t === 'preavviso') redrawPreview();
    if (e.type !== 'change') return renderSoon();
    commit();
    // dopo che il fuoco si è spostato, per non perderlo ridisegnando il pannello
    setTimeout(() => { const next = document.activeElement?.dataset.p; panel(); if (next) $('dsPanel').querySelector(`[data-p="${next}"]`)?.focus(); });
  }
  function onPanelClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.go) { const i = +b.dataset.go; dmap.panTo(toLL(items[i].p[0]), { animate: false }); select(i); }
    else if (b.dataset.shape) reshape(b.dataset.shape);
    else if (b.dataset.armmove) {
      const it = items[sel], list = bracci(it), [i, d] = b.dataset.armmove.split(',').map(Number);
      [list[i], list[i + d]] = [list[i + d], list[i]];
      setBracci(it, list); commit(); panel();
      // il fuoco segue l'elemento spostato; se è arrivato in fondo resta sul pulsante opposto
      const next = k => $('dsPanel').querySelector(`[data-armmove="${i + d},${k}"]:not(:disabled)`);
      (next(d) || next(-d)).focus();
    }
    else if (b.dataset.polemove) {
      const it = items[sel], list = palo(it), [i, d] = b.dataset.polemove.split(',').map(Number), next = k => $('dsPanel').querySelector(`[data-polemove="${i + d},${k}"]:not(:disabled)`);
      [list[i], list[i + d]] = [list[i + d], list[i]];
      setPalo(it, list); commit(); panel();
      (next(d) || next(-d)).focus();
    }
    else if (b.dataset.poledel) { const it = items[sel]; setPalo(it, palo(it).filter((_, i) => i !== +b.dataset.poledel)); commit(); panel(); }
    else if (b.dataset.armdel || b.id === 'dsArmAdd') {
      const it = items[sel], list = bracci(it), free = [0, 90, -90, 45, -45, 135, -135, 20].find(g => !list.some(a => Math.abs(a.g - g) < 15)) ?? 0;
      if (b.id === 'dsArmAdd') list.push({ g: free, main: false, testo: 'DESTINAZIONE' }); else list.splice(+b.dataset.armdel, 1);
      setBracci(it, list); commit(); panel();
    }
    else if (b.id === 'dsDel') remove();
    else if (b.id === 'dsCopy') duplicate();
    else if (b.id === 'dsDelPoint') { items[sel].p.splice(vertex, 1); vertex = -1; commit(); panel(); }
    else if (b.id === 'dsReload') { dirty = conflict = false; const id = P.id; P = null; open(id); }
    else if (b.id === 'dsForce') force();
    else if (b.id === 'dsDelProject') removeProject();
  }
  async function force() {
    try {
      const res = await apiFetch('/api/projects/' + P.id);
      if (!res.ok) { setStatus('Il progetto non c’è più', 'error', 4000); return; }
      P.rev = (await res.json()).rev; conflict = false; dirty = true; panel(); await save();
    } catch (err) { if (err.message !== 'Non autenticato') setStatus('Server non raggiungibile, riprova', 'error', 4000); }
  }
  function remove() { if (sel < 0 || !canDraw()) return; items.splice(sel, 1); sel = vertex = -1; commit(); panel(); }
  function duplicate() {
    if (sel < 0 || !canDraw()) return;
    const d = 30 * pxSize().px, copy = JSON.parse(JSON.stringify(items[sel]));
    copy.p = copy.p.map(q => [q[0] + d, q[1] + d]);
    items.push(copy); sel = items.length - 1; commit(); panel();
  }
  async function removeProject() {
    if (!confirm(`Eliminare il progetto "${P.title}"? L'azione non è reversibile.`)) return;
    clearTimeout(timer);
    await saving;
    try {
      const res = await apiFetch('/api/projects/' + P.id, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) { setStatus('Eliminazione non riuscita', 'error', 3000); return; }
      dirty = conflict = false; P = null;
      setStatus('Progetto eliminato', 'success', 2500);
      navigate('progetti');
    } catch (err) { if (err.message !== 'Non autenticato') setStatus('Server non raggiungibile', 'error', 3000); }
  }
  // l'intervento collegato si vede sotto il disegno, come riferimento
  let refLayer = null;
  function reference() {
    if (refLayer) dmap.removeLayer(refLayer);
    const iv = can('interventi') && interventions.find(x => x.id === P.intervention_id);
    refLayer = iv ? drawGeometry(iv, '#e11d8f', L.divIcon({ className: '', iconSize: [14, 14], html: '<div class="ds-ref"></div>' }), { interactive: false, weight: 3, dashArray: '8 6', fillOpacity: .08 }).addTo(dmap) : null;
  }

  // ─── Tavolozza ───
  function palette() {
    $('dsGroups').innerHTML = Object.keys(TAVOLOZZA).map(g => `<button type="button" aria-pressed="${g === group}" data-g="${g}">${g}</button>`).join('');
    const signs = group === 'Cartelli';
    $('dsTiles').innerHTML = (signs ? `<label>Tipo di cartello<select id="dsFam">${[COMPONI, ...FAMIGLIE].map(g => `<option${g === family ? ' selected' : ''}>${g}</option>`).join('')}</select></label>` : '') + TAVOLOZZA[group].map(([t, n, props], i) => {
      if (signs && (t === 'preavviso' ? COMPONI : CARTELLI[props.s][1]) !== family) return '';
      const T = TIPI[t], full = { ...T.def, ...props }, w = t === 'rotatoria' ? roundSizes(full).reach * 3.4 : rifugio({ ...full, t }) ? 21 : bordo({ ...full, t }) ? 14 : T.pv || 17, h = w * .62;
      const p = T.geo === 'point' ? [[0, 0]] : T.geo === 'area' ? [[-6, -3.6], [6, -3.6], [6, 3.6], [-6, 3.6]] : T.geo === 'pair' ? [[-w * .42, 0], [w * .42, 0]] : full.chiusa ? circlePts([0, 0], 3.6) : [[-w, 0], [w, 0]];
      const icon = signs ? (m => `<svg viewBox="${[m.x, m.y, m.w, m.h].map(f).join(' ')}">${m.body}</svg>`)(misura({ ...full, t }))
        : T.draw && T.geo === 'line' && t !== 'siepe' && t !== 'paletti' ? `<svg viewBox="${-w / 2} ${-h / 2} ${w} ${h}">${rect(-w / 2, -h / 2, w, h, /^(sosta|corsia|linea)/.test(t) ? C.asfalto : '#e6e2d9')}${T.draw({ ...full, t, p }, shape({ ...full, t, p }), true)}</svg>`
          : `<svg viewBox="${-w / 2} ${-h / 2} ${w} ${h}">${rect(-w / 2, -h / 2, w, h, T.z > 39 && T.z < 51 ? C.asfalto : '#e6e2d9')}${scene([{ ...full, t, p }])}</svg>`;
      return `<button type="button" data-k="${group}${i}" aria-pressed="${tool?.key === group + i}">${icon.replace('<svg ', '<svg aria-hidden="true" ')}<span>${n || T.n}</span></button>`;
    }).join('') + (signs ? '<a href="cartelli/crediti.html" target="_blank" rel="noopener">Figure da Wikimedia Commons: autori e licenze</a>' : '');
  }
  function pick(key) {
    const [t, n, props, form] = TAVOLOZZA[group][+key.slice(group.length)];
    setTool(tool?.key === key ? null : { key, t, form, n: n || TIPI[t].n, props: { ...TIPI[t].def, ...props } });
  }

  // ─── Stampa in scala ───
  const FOGLI = { A4: [297, 210], A3: [420, 297] };
  function bounds() {
    const pts = items.filter(known).flatMap(it => { const pad = it.t === 'rotatoria' ? roundSizes(it).reach : it.t === 'slargo' ? it.d / 2 : cartello(it) ? tall(it) + it.dim / 2 : TIPI[it.t].geo === 'line' ? num(it.w) / 2 : 3; return shape(it).flatMap(q => [[q[0] - pad, q[1] - pad], [q[0] + pad, q[1] + pad]]); });
    return pts.length ? pts.reduce((b, q) => [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])], [Infinity, Infinity, -Infinity, -Infinity]) : null;
  }
  async function print() {
    const b = bounds();
    if (!b) { setStatus('Non c’è ancora niente da stampare', 'error', 3000); return; }
    const scale = +$('dsScale').value, sheet = $('dsSheet').value, [W, H] = FOGLI[sheet], w = W - 20, h = H - 42; // mm: margini di 10 e cartiglio di 20
    const wm = w * scale / 1000, hm = h * scale / 1000, x0 = (b[0] + b[2] - wm) / 2, y0 = (b[1] + b[3] - hm) / 2;
    if ((b[2] - b[0] > wm || b[3] - b[1] > hm) && !confirm(`In scala 1:${scale} su ${sheet} il disegno non entra tutto. Stampare lo stesso la parte centrale?`)) return;
    const url = layersBg[$('dsBg').value]?._url, z = 19, size = 2 * Math.PI * 6378137 / 2 ** z, half = Math.PI * 6378137;
    let tiles = '';
    if (url) {
      const tx = x => Math.floor((origin.x + x / kx + half) / size), ty = y => Math.floor((half - origin.y + y / ky) / size);
      for (let i = tx(x0); i <= tx(x0 + wm); i++) for (let j = ty(y0); j <= ty(y0 + hm); j++)
        tiles += `<image href="${url.replace('{s}', 'a').replace('{z}', z).replace('{x}', i).replace('{y}', j)}" x="${f((i * size - half - origin.x) * kx)}" y="${f((j * size - half + origin.y) * ky)}" width="${f(size * kx + .02)}" height="${f(size * ky + .02)}"/>`;
    }
    const bar = scale / 20; // la barra è lunga 5 cm sul foglio
    const sheetEl = $('dsPrint');
    sheetEl.innerHTML = `<style>@page { size: ${sheet} landscape; margin: 10mm; }</style>
      <svg style="width:${w}mm;height:${h}mm" viewBox="${f(x0)} ${f(y0)} ${f(wm)} ${f(hm)}">${tiles}${scene(items)}</svg>
      <div class="ds-title"><div><b>${escapeHtml(P.title)}</b><br>Bozza di progetto, da verificare da un tecnico</div>
      <div>Scala 1:${scale} (${sheet})<br>${new Date().toLocaleDateString('it-IT')}</div>
      <div><svg viewBox="0 0 50 7" style="width:50mm;height:7mm"><path d="M.2 1V4H49.8V1M25 1V4" fill="none" stroke="#000" stroke-width=".4"/></svg><br>0 – ${bar.toLocaleString('it-IT')} m</div>
      <div><svg viewBox="-5 -7 10 14" style="width:9mm;height:13mm"><path d="M0 -6L3 2L0 .5L-3 2Z"/><text y="6.5" text-anchor="middle" font-size="4.5">N</text></svg></div>
      <small>${$('dsBg').value === 'sat' ? 'Sfondo © Esri' : url ? 'Sfondo © OpenStreetMap contributors' : ''}${items.some(cartello) ? '<br>Cartelli da Wikimedia Commons' : ''}</small></div>`;
    const imgs = [...sheetEl.querySelectorAll('image')];
    if (imgs.length) {
      setStatus('Preparo la stampa…', 'loading', 0);
      let failed = 0;
      await Promise.race([Promise.all(imgs.map(i => { const img = new Image(); return new Promise(r => { img.onload = r; img.onerror = () => { failed++; r(); }; img.src = i.getAttribute('href'); }); })), new Promise(r => setTimeout(() => { failed ||= -1; r(); }, 15000))]);
      if (failed) setStatus('Parte delle immagini non si è caricata', 'error', 4000); else setStatus('Pronto per la stampa', 'success', 1500);
    }
    document.body.classList.add('ds-printing');
    window.print();
  }
  window.addEventListener('afterprint', () => document.body.classList.remove('ds-printing'));

  // ─── Apertura, chiusura e registro ───
  async function open(id) {
    visible = true;
    setup();
    if (P?.id === id && owner === currentUser.id) { dmap.invalidateSize({ animate: false }); palette(); render(); panel(); if (dirty) save(); return; } // lavoro rimasto in sospeso
    const turn = ++opening;
    if (dirty || saving) await save();
    if (turn !== opening) return;
    if (dirty && owner === currentUser.id && !confirm(`Le ultime modifiche a "${P.title}" non sono salvate. Aprire un altro progetto e perderle?`)) { navigate('progetto-' + P.id); return; }
    P = null; items = []; dirty = conflict = false;
    $('dsItems').innerHTML = $('dsUi').innerHTML = '';
    $('dsName').textContent = 'Caricamento…';
    saveState(''); panel();
    let data;
    try {
      const res = await apiFetch('/api/projects/' + id);
      if (turn !== opening) return;
      if (!res.ok) { setStatus(res.status === 404 ? 'Progetto eliminato' : 'Impossibile aprire il progetto', 'error', 3500); navigate('progetti'); return; }
      data = await res.json();
    } catch (err) { if (turn === opening && err.message !== 'Non autenticato') { setStatus('Server non raggiungibile', 'error', 3500); navigate('progetti'); } return; }
    if (turn !== opening || !visible) return;
    origin = merc([data.lat, data.lng]); [kx, ky] = scaleAt(data.lat);
    P = data; owner = currentUser.id;
    items = data.items; snap = itemsJson(); undo = []; redo = [];
    $('dsName').textContent = P.title;
    $('v-progetto').classList.toggle('readonly', !canDraw());
    dmap.invalidateSize({ animate: false });
    const b = bounds();
    if (b) dmap.fitBounds([toLL([b[0], b[3]]), toLL([b[2], b[1]])], { padding: [30, 30], maxZoom: 21, animate: false }); else dmap.setView([data.lat, data.lng], 19, { animate: false });
    background(); reference(); palette(); buttons(); sel = -1;
    setTool(null);
  }
  // si lascia la pagina: quello che manca si salva subito
  function close() {
    if (!visible) return;
    visible = false; opening++;
    if (gesture) { gesture = null; dmap.dragging.enable(); }
    if (P && tool) setTool(null);
    if (P && dirty && !conflict) save();
  }
  // uscita: se qualcosa non è salvato resta in memoria, e torna solo allo stesso utente
  function clear() {
    visible = false; opening++; list = []; clearTimeout(timer);
    if (!dirty && !saving) P = null;
    $('prList').innerHTML = '';
    if (dmap) { $('dsItems').innerHTML = $('dsUi').innerHTML = $('dsPanel').innerHTML = $('dsPrint').innerHTML = ''; $('dsName').textContent = ''; }
  }
  async function load() {
    if (dirty || saving) await save();
    try {
      const res = await apiFetch('/api/projects');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      list = await res.json(); listError = false;
    } catch (err) { listError = true; }
    renderList();
  }
  function renderList() {
    if (!currentUser) return;
    $('prNew').hidden = !canDraw();
    const chosen = $('prIv').value;
    $('prIvRow').hidden = !can('interventi');
    $('prIv').innerHTML = '<option value="">Nessuno</option>' + interventions.map(iv => `<option value="${iv.id}">${escapeHtml(iv.title)}</option>`).join('');
    $('prIv').value = interventions.some(iv => iv.id === +chosen) ? chosen : '';
    if (listError) { $('prList').innerHTML = '<div class="stats-missing">Non riesco a leggere i progetti dal server. <button type="button" class="plan-link" id="prRetry">Riprova</button></div>'; $('prRetry').addEventListener('click', load); return; }
    $('prList').innerHTML = !list.length ? '<p class="plan-empty">Non ci sono ancora progetti.</p>'
      : `<table class="t stack"><thead><tr><th scope="col">Progetto</th><th scope="col">Intervento</th><th scope="col">Elementi</th><th scope="col">Ultima modifica</th></tr></thead><tbody>${list.map(p => {
        const iv = interventions.find(x => x.id === p.intervention_id);
        return `<tr><th scope="row"><a href="#progetto-${p.id}">${escapeHtml(p.title)}</a></th><td data-l="Intervento">${iv ? `<a href="#intervento-${iv.id}">${escapeHtml(iv.title)}</a>` : 'Nessuno'}</td><td data-l="Elementi">${p.n_items}</td><td data-l="Ultima modifica">${new Date(p.updated_at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}, ${escapeHtml(p.updated_by || 'amministratore')}</td></tr>`;
      }).join('')}</tbody></table>`;
  }
  async function create(title, iv) {
    const at = iv ? [iv.lat, iv.lng] : [map.getCenter().lat, map.getCenter().lng];
    try {
      const res = await apiFetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, lat: at[0], lng: at[1], items: [], intervention_id: iv?.id ?? null }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setStatus(typeof data.detail === 'string' ? data.detail : 'Progetto non creato', 'error', 4000); return; }
      navigate('progetto-' + data.id);
      return true;
    } catch (err) { if (err.message !== 'Non autenticato') setStatus('Server non raggiungibile, riprova', 'error', 4000); }
  }
  // riquadro nella scheda dell'intervento
  function cardHtml(iv) {
    if (!can('progetti')) return '';
    const mine = list.filter(p => p.intervention_id === iv.id);
    if (!mine.length && !canDraw()) return '';
    return `<div class="rd-card"><div class="label">Progetti</div>${mine.length ? `<ul class="plan-context">${mine.map(p => `<li><a href="#progetto-${p.id}">${escapeHtml(p.title)}</a></li>`).join('')}</ul>` : ''}${canDraw() ? '<button type="button" class="plan-link" id="ivDrawBtn">Disegna un progetto</button>' : ''}</div>`;
  }

  // ─── Comandi ───
  $('prNew').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('prCreate');
    btn.disabled = true;
    if (await create($('prTitle').value, interventions.find(iv => iv.id === +$('prIv').value))) e.target.reset();
    btn.disabled = false;
  });
  const showNorms = () => { const q = $('prNormeQ').value; $('prGuida').innerHTML = NORME.cerca(q, NORME.GUIDA); $('prNorme').innerHTML = NORME.cerca(q, NORME.VOCI); };
  $('prNormeQ').addEventListener('input', showNorms);
  showNorms();
  $('dsGroups').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) { group = b.dataset.g; setTool(null); palette(); $('dsTiles').scrollTo(0, 0); $('dsGroups').querySelector(`[data-g="${group}"]`).focus(); } });
  $('dsTiles').addEventListener('change', e => { if (e.target.id === 'dsFam') { family = e.target.value; setTool(null); palette(); $('dsTiles').scrollTo(0, 0); $('dsFam').focus(); } });
  $('dsTiles').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b && P) pick(b.dataset.k); });
  $('dsPanel').addEventListener('input', onPanelInput);
  $('dsPanel').addEventListener('change', onPanelInput);
  $('dsPanel').addEventListener('click', onPanelClick);
  $('dsPanel').addEventListener('pointerdown', onArmDown);
  $('dsUndo').addEventListener('click', () => step(undo, redo));
  $('dsRedo').addEventListener('click', () => step(redo, undo));
  $('dsForm').addEventListener('change', e => { form = e.target.value; draft = []; cursor = null; hint(); renderUi(); });
  $('dsFinish').addEventListener('click', finish);
  $('dsCancel').addEventListener('click', () => setTool(null));
  $('dsPrintBtn').addEventListener('click', () => { if (P) print(); });
  $('dsInfoBtn').addEventListener('click', () => { if (!P) return; if (sel >= 0) { select(-1); $('v-progetto').classList.add('has-sel'); } else $('v-progetto').classList.toggle('has-sel'); });
  document.addEventListener('keydown', e => {
    if (!visible || !P || document.body.dataset.view !== 'progetto' || e.target.closest('input, select, textarea') || document.querySelector('.auth-overlay.active')) return;
    const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (key === 'escape') { if (tool) setTool(null); else select(-1); }
    else if (!canDraw()) return;
    else if (ctrl && key === 'z') step(...(e.shiftKey ? [redo, undo] : [undo, redo]));
    else if (ctrl && key === 'y') step(redo, undo);
    else if (ctrl && key === 'd' && sel >= 0) duplicate();
    else if (!ctrl && (key === 'q' || key === 'o') && sel >= 0 && !tool) reshape(key === 'q' ? 'square' : 'circle');
    else if (key === 'enter' && tool && draft.length) finish();
    else if ((key === 'delete' || key === 'backspace') && sel >= 0 && !tool) remove();
    else if (arrow && sel >= 0 && !tool) { const d = e.shiftKey ? 1 : .1; items[sel].p = items[sel].p.map(q => [q[0] + arrow[0] * d, q[1] + arrow[1] * d]); commit(); panel(); e.stopPropagation(); }
    else return;
    e.preventDefault();
  }, true);

  // controllo delle forme: Progetti.selfTest() dalla console
  function selfTest() {
    const ok = (c, w) => { if (!c) throw new Error('forme: ' + w); }, right = (p, closed) => p.every((b, i) => !closed && (!i || i === p.length - 1) || Math.abs(dot(unit(b, p.at(i - 1)), unit(b, p[(i + 1) % p.length]))) < 1e-6);
    const quad = squared([[0, 0], [20, 1], [21, 10], [-1, 11]], true), ell = squared([[0, 0], [20, 1], [20, 10], [9, 9], [10, 20], [0, 21]], true);
    ok(quad.length === 4 && right(quad, true) && Math.abs(Math.abs(surface(quad)) - 205) < 15, 'quadrilatero');
    ok(ell.length === 6 && right(ell, true), 'forma a L');
    ok(squared([[0, 0], [10, 1], [4, 8]], true).length === 4, 'triangolo');
    ok(right(squared([[0, 0], [10, 1], [11, 9]], false), false), 'linea aperta');
    const ring = { t: 'ciclabile', chiusa: true, r: TONDO, w: 2.5, p: circlePts([5, 5], 10) }, c = circleOf(ring);
    ok(c && Math.abs(c.R - 10) < .001 && Math.abs(lengthOf(shape(ring)) - TAU * 10) < .1, 'cerchio');
    ok(shape(ring).every(q => Math.abs(dist(q, [5, 5]) - 10) < .02), 'cerchio tondo');
    const roads = [{ t: 'strada', w: 7, rr: 6, r: 0, linea: 'continua', p: [[-60, 0], [60, 0]] }, { t: 'strada', w: 7, rr: 6, r: 0, linea: 'continua', p: [[0, 0], [0, 60]] }].map(it => ({ it, p: it.p, L: lengths(it.p) }));
    ok(armsAt([0, 0], 14, roads).length === 3 && flares([0, 0], 14, roads).length === 6 && freeArcs([0, 0], 20, armsAt([0, 0], 20, roads), 0).length === 3, 'bracci');
    const isle = { t: 'rotatoria', d: 28, anello: 8, isole: true, p: [[0, 0]] }, two = { it: { t: 'strada', w: 7, linea: 'continua' }, p: [[0, 0], [60, 0]], L: [0, 60] };
    two.spread = spreads(two, [isle]);
    const [arm] = armsAt([0, 0], 14, [two]), island = islandOn(isle, arm);
    ok(Array.from({ length: 40 }, (_, d) => d).every(d => [-1, 1].every(k => arm.half(k, d) - Math.max(0, 1 - Math.max(0, d - 1.6) / island.l) * island.w / 2 > 3.499)) && arm.half(1) > arm.half(-1) && arm.half(1, 40) === 3.5, 'corsie strette accanto all’isola');
    ok(laneWidth({ w: 7, linea: 'nessuna', corsie: 2 }) === 3.5 && laneWidth({ w: 10, linea: 'continua', bici: 'lati', wb: 1.5 }) === 3.5, 'corsie');
    const bikes = p => ({ t: 'strada', w: 10, r: 0, rr: 6, linea: 'continua', bici: 'lati', wb: 1.5, fondo: 'rosso', p }), squares = l => scene(l).split('stroke-dasharray=".5 .5"').length - 1;
    ok(squares([bikes([[-40, 0], [40, 0]]), bikes([[0, 0], [0, 40]])]) === 2 && squares([bikes([[-40, 0], [40, 0]]), bikes([[0, -40], [0, 40]])]) === 8, 'ciclabili agli incroci');
    const road = (p, more) => ({ t: 'strada', w: 7, r: 0, rr: 0, linea: 'continua', p, ...more }), signs = l => { const roads = l.map((it, i) => ({ it, i, p: it.p, L: lengths(it.p) })), meets = []; junctions(roads, meets); return yields(meets, roads, l).map(y => y.R.i + y.kind).sort().join(); };
    const main = [[-40, 0], [40, 0]], up = [[0, -40], [0, 40]];
    ok(signs([road(main), road([[0, 0], [0, 40]])]) === '1triangoli' && signs([road(main), road(up)]) === '1stop,1stop' && signs([road(main, { w: 6 }), road(up)]) === '0stop,0stop', 'precedenze');
    ok(signs([road(main, { cede: 'triangoli' }), road(up)]) === '0triangoli,0triangoli' && signs([road([[-40, 0], [0, 0]]), road([[0, 0], [40, 0]]), road([[0, 0], [0, 40]])]) === '2triangoli' && signs([road(main), road(up, { linea: 'nessuna' })]) === '1stop', 'precedenze scelte, a tratti e a senso unico');
    const lift = (l, a = circlePts([0, 0], 6)) => { const roads = l.map((it, i) => ({ it, i, p: it.p, L: lengths(it.p) })), o = raised(a, roads, [], junctions(roads), [{ t: 'pedoni', w: 4, p: [[12, -3.5], [12, 3.5]] }]); return o && o.ramps.length; };
    ok(lift([road(main, { rr: 6 }), road(up, { rr: 6 })]) === 4 && lift([road(main), road([[0, 0], [0, 40]])]) === 3 && lift([road(main)], circlePts([0, 30], 6)) === null, 'incrocio rialzato');
    const lanesRoad = roadsOf([bikes([[-40, 0], [40, 0]])]), mixed = { t: 'attrmisto', w: 4, wb: 2.5, p: [[0, -5], [0, 5]] }, cut = trimmed(mixed, lanesRoad);
    ok(cut.p[0][1] === -3.5 && cut.p[1][1] === 3.5 && trimmed({ ...mixed, t: 'pedoni' }, lanesRoad).p[0][1] === -5 && trimmed(cut, lanesRoad).p[1][1] === 3.5, 'attraversamento fra le corsie ciclabili');
    const [foot, , bike] = mouths(mixed);
    ok(foot.k === 'piedi' && foot.q[0] === 1.5 && bike.k === 'bici' && bike.q[0] === -1.75, 'imbocchi del misto');
    const both = { t: 'ciclopedonale', sep: true, w: 4, wb: 2.5, p: [[0, 20], [-1, 5]] }, [spot] = mouthsFor(both, mixed).filter(e => e.q[1] > 0), arrive = g => turned({ ...both, gira: g, p: [[spot.q[0], 20], spot.q] }, [mixed]);
    ok(spot.q[0] === -1 && arrive(false).gira === arrive(true).gira && Math.abs(tips([arrive(true)])[2].q[0] - bike.q[0]) < 1e-9 && mouthsFor({ t: 'ciclopedonale' }, mixed)[0].q[0] === 0, 'ciclopedonali sul misto');
    const isl = more => ({ t: 'pedoni', w: 4, isola: true, li: 2, p: [[0, -3.5], [0, 3.5]], ...more }), plain = { t: 'strada', w: 7, rr: 6, r: 0, linea: 'continua', p: [[-60, 0], [60, 0]] }, beside = (it, ...l) => laneBeside(it, roadsOf([plain, ...l, it])).w;
    ok(beside(isl()) === 3.5 && beside(isl({ allarga: false })) === 2.5 && beside(isl(), { ...plain, p: [[12, 0], [12, 60]] }) === 2.5, 'corsie accanto all’isola salvagente');
    const wideRoads = roadsOf([plain, isl()]);
    ok(trimmed(isl({ p: [[0, -3], [0, 3.5]] }), wideRoads).p.every(q => Math.abs(q[1]) === 4.5) && trimmed({ t: 'marciapiede', w: 2, p: [[0, 20], [0, 3.5]] }, wideRoads).p[1][1] === 4.5 && extra(wideRoads[0].spread, 10, 1) === 0, 'attraversamento e percorsi fino al bordo allargato');
    const heads = (more, l = plain) => headSigns(isl(more), isl().p, roadsOf([l])), [east, west] = heads();
    ok(east.p[0][0] < 0 && east.a === 90 && west.p[0][0] > 0 && palo(east).map(o => o.s).join() === 'lampuno,passaggio' && heads({}, { ...plain, linea: 'nessuna' }).map(o => o.qa).join() === 'passaggi|||' && !heads({ testate: 'nessuno' }).length && !heads({ isola: false }).length, 'segnali sulle testate');
    const signsOn = more => scene([{ t: 'rotatoria', ...TIPI.rotatoria.def, ...more, p: [[0, 0]] }, { ...plain, p: [[13, 0], [60, 0]] }, { ...plain, linea: 'nessuna', p: [[0, 13], [0, 60]] }]).split('passaggio.png').length - 1;
    ok(signsOn() === 1 && signsOn({ testate: 'nessuno' }) === 0 && signsOn({ isole: false }) === 0, 'segnali sulle isole della rotatoria');
    const isleAt = (y, l = plain, h = 1) => { const p = [[-5, y - h], [5, y - h], [5, y + h], [-5, y + h]]; return headSigns({ t: 'isola', r: 0, p }, p, l ? roadsOf([l]) : []).map(o => `${palo(o)[1].s} ${f(o.p[0][0])} ${o.a}`).join(); };
    ok(isleAt(0) === 'passaggio -4.7 90,passaggio 4.7 -90' && isleAt(0, null) !== '' && isleAt(2.2) === 'passaggi -4.7 90' && isleAt(-2.2) === 'passaggi 4.7 -90' && isleAt(0, { ...plain, linea: 'nessuna' }) === 'passaggi -4.7 90', 'segnali sullo spartitraffico');
    const [drop] = headSigns({ t: 'goccia', a: 90, w: 2, l: 8, p: [[0, 0]] }, [[0, 0]], []);
    ok(f(drop.p[0][0]) === -3.7 && Math.round(drop.a) === 90, 'segnale sulla goccia');
    const walk = (y, w = 2, t = 'marciapiede') => ({ t, w, r: 0, p: [[-50, y], [50, y]] }), yAt = (it, ...o) => { const q = pushed(it, wideRoads, [it, ...o].map(x => ({ it: x, p: x.p }))); return f(nearest(q.p, [0, 20]).q[1]); };
    ok(yAt(walk(4.5)) === 5.5 && yAt(walk(5)) === 5.5 && yAt(walk(8)) === 8 && yAt(walk(7, 3, 'ciclabile'), walk(4.5)) === 8 && pushed(walk(4.5), wideRoads, []).p[0][1] === 4.5, 'marciapiedi spostati con la strada');
    const docked = { t: 'rotatoria', ...TIPI.rotatoria.def, bici: 'corsia', wb: 1.5, p: [[0, 0]] }, tail = { t: 'ciclabile', w: 2, p: [[0, 40], [0, 13.13]] };
    ok(f(plugged(tail, [docked]).p[1][1]) === 11.13 && plugged({ ...tail, p: [[0, 40], [0, 17]] }, [docked]).p[1][1] === 17, 'pista sotto la corsia dell’anello');
    const way = (t, w, p, more) => ({ it: { ...TIPI[t].def, t, w, p, r: 0, ...more }, i: 0 }), before = way('ciclopedonale', 3, [[0, 0], [20, 0]]), apart = way('ciclopedonale', 4, [[20, 0], [40, 0]], { sep: true }), J = joined([before, apart]);
    ok(J.draw.length === 4 && f(J.list[0].it.p.at(-1)[0]) === 15.1 && f(J.list[1].it.p[0][0]) === 24.9 && joined([before, way('ciclabile', 2, [[23, 0], [40, 0]])]).draw.length === 0 && joined([before, way('ciclabile', 2, [[20, 0], [20, 20]])]).draw.length === 0, 'raccordi fra percorsi');
    ok(joined([apart, way('ciclabile', 2.5, [[40, .75], [60, .75]]), way('marciapiede', 1.5, [[40, -1.25], [60, -1.25]])]).draw.length === 4, 'corsie separate che si dividono');
    const alone = joined([apart, way('ciclabile', 2.5, [[40, .75], [60, .75]])]).draw;
    ok(alone.length === 3 && Math.max(...alone[2][2].match(/d="([^"]+)"/)[1].match(/-?[\d.]+/g).map(Number)) === 45, 'fascia pedonale che si stringe');
    const giro = { ...TIPI.rotatoria.def, t: 'rotatoria', bici: 'corsia', wb: 1.5, p: [[0, 0]] }, cede = more => { const { it } = way('ciclabile', 2.5, [[40, 0], [13, 0]], more), p = shape(it); return bikeYields(giro, [{ it, p, L: lengths(p) }], []); };
    ok(cede().length === 1 && cede()[0].every(q => q[1] < 0 && q[0] > 14.4 && q[0] < 14.7) && cede({ doppio: false, p: [[13, 0], [40, 0]] }).length === 0, 'precedenza delle ciclabili in rotatoria');
    ok(strips(9, 2).length === 6 && strips(9, 2).every(x => x + .5 <= 3.51 || x >= 5.49), 'strisce interrotte nell’isola');
    const pole = setPalo({ t: 'cartello', dim: 5 }, conSegnale(conSegnale([{ s: 'pericolo', sotto: '', pannello: 'a|b', testo: '' }], { s: 'limite30' }), { s: 'lampdue' }));
    ok(pole.s === 'lampdue' && palo(pole).map(o => o.s).join() === 'lampdue,pericolo,limite30' && palo(pole)[1].pannello === 'a/b' && palo(setPalo(pole, palo(pole).slice(1)))[0].s === 'pericolo' && conSegnale(Array(5).fill({ s: 'stop' }), { s: 'stop' }) === null && tall(pole) > 10, 'più segnali su un palo');
    const dadi = q => (TIPI.pedoni.draw({ t: 'pedoni', w: 4, quadrotti: q }, [[0, 0], [7, 0]]).match(/h\.5v\.5/g) || []).length;
    ok(dadi(true) === 14 && dadi(false) === 0, 'quadrotti ai lati delle strisce');
    const dashes = corsie => scene([{ t: 'ciclopedonale', w: 3, r: 0, corsie, p: [[0, 0], [40, 0]] }]).split('stroke-dasharray="1 1"').length - 1;
    ok(dashes(true) === 1 && dashes(false) === 0, 'ciclopedonale a 2 corsie');
    ok(faccia({ s: 'zona', testo: '20' }).includes('limite20') && !faccia({ s: 'zona', testo: '30' }).includes('limite') && faccia({ s: 'altezza', testo: '<4>' }).includes('&lt;4') && Object.keys(VALORI).every(k => CARTELLI[k]), 'valori dei cartelli');
    const notice = l => preavviso(setBracci({ fondo: 'blu' }, l.map(([g, testo]) => ({ g, testo })))), [n1, n2] = notice([[0, 'CASTELFRANCO VENETO'], [45, 'TREVISO']]).arms;
    ok(Math.abs(n1.c[1] - n2.c[1]) >= (n1.h + n2.h) / 2 || Math.abs(n1.c[0] - n2.c[0]) >= (n1.w + n2.w) / 2, 'scritte del preavviso separate');
    ok(PREAVVISI.every(([, , p]) => { const v = preavviso(p); return v.w > 0 && v.h > 0 && v.arms.length === bracci(p).length && !/NaN|undefined/.test(v.body); }), 'modelli di preavviso');
    const [mix, only, odd] = righe({ testo: 'centro [ospedale][scuola]/[stazione]/[nonesiste]' });
    ok(mix.parts.length === 3 && mix.parts[1].k === 'iospedale' && only.lato === 18 && odd.parts[0].s === '[nonesiste]', 'simboli nelle scritte');
    ok(bracci(setBracci({}, [{ g: -45, main: true, fondo: 'verde', segnale: '', testo: 'A | B' }]))[0].testo === 'A | B' && notice([[0, '<b>']]).body.includes('&lt;b'), 'frecce del preavviso');
    const [ex, ny] = scaleAt(45.669); // confronto con i raggi di curvatura WGS84: 6 389 089 m e 6 368 131 m
    ok(Math.abs(ex / Math.cos(45.669 / D) * 6378137 - 6389089) < 5 && Math.abs(ny / Math.cos(45.669 / D) * 6378137 - 6368131) < 5, 'scala');
    ok([...NORME.VOCI, ...NORME.GUIDA].every(v => v.tipi.every(t => TIPI[t]) && v.righe.every(x => x.length === 4 && NORME.FONTI[x[2]])), 'norme');
    return 'ok';
  }

  return { open, close, clear, load, save, renderList, create, cardHtml, selfTest };
})();
