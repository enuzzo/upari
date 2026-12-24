import { t } from '../i18n';
import { num, dayMonth, dayShort, timeUtc } from '../i18n/format';
import { fresh } from '../engine/fresh';
import { BORN_KEY } from './place';

// Panels drawn beside the planet when a number needs its history to be understood:
// the year you were born among those of the air's temperature, the carbon dioxide of Mauna Loa, the Sun of
// this morning, how close the next asteroid passes, how far the Voyagers are, how many die in
// wars every year.
// Lines draw themselves year after year, so the chart is read as time passing.

export type ChartId = 'temperature' | 'co2' | 'sun' | 'neo' | 'voyager' | 'conflicts';

const SVG = 'http://www.w3.org/2000/svg';
const $ = (id: string) => document.getElementById(id)!;
const cache = new Map<string, Promise<any>>();
const json = (url: string) => {
  let p = cache.get(url);
  if (!p) { p = fetch(fresh(url)).then((r) => { if (!r.ok) throw new Error(url); return r.json(); }); p.catch(() => cache.delete(url)); cache.set(url, p); }
  return p;
};

/** Data for a chart, also used by the stories for their numbers. */
export const climate = {
  temperature: () => json('climate/temperature.json'),
  sst: () => json('climate/sst.json'),
  co2: () => json('climate/co2.json'),
  seaice: () => json('climate/seaice.json'),
  sun: () => json('sky/sun.json'),
  neo: () => json('sky/neo.json'),
  voyager: () => json('sky/voyager.json'),
  launches: () => json('sky/launches.json'),
  fireballs: () => json('sky/fireballs.json'),
  conflicts: () => json('statistics/conflicts.json'),
};

const el = (name: string, attrs: Record<string, string | number> = {}, parent?: Element) => {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
};
const text = (parent: Element, x: number, y: number, s: string, cls = '', anchor = 'start') => {
  const e = el('text', { x, y, class: cls, 'text-anchor': anchor }, parent);
  e.textContent = s;
  return e;
};

function frame(svg: SVGElement, W: number, H: number) {
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = '';
}

/** The years themselves are the rings around the planet (engine/rings.ts): beside them, only the
 *  year the reader was born, whose ring lights up. */
async function temperature(svg: SVGElement, cap: HTMLElement) {
  const d = await climate.temperature();
  svg.innerHTML = '';
  const years = Object.keys(d.years).map(Number).sort((a, b) => a - b);
  cap.innerHTML = '';
  cap.append(bornField(d, years[0], years.at(-1)!));
}

/** Mean of the 365 days of a year, or of the last 365 days measured. */
export function yearMean(d: { years: Record<string, (number | null)[]> }, y: number | 'last') {
  let vals: number[];
  if (y === 'last') {
    const all = Object.keys(d.years).map(Number).sort((a, b) => a - b).flatMap((k) => d.years[k]).filter((v): v is number => v != null);
    vals = all.slice(-365);
  } else vals = (d.years[y] ?? []).filter((v): v is number => v != null);
  return vals.length >= 300 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

/** The ring of a year stands out from the others (null: none does). */
const markYear = (year: number | null) => document.dispatchEvent(new CustomEvent('upari-year', { detail: year }));

/** An optional field: the year you were born, its ring lit, its mean against the last twelve months. */
function bornField(d: any, first: number, now: number) {
  const KEY = BORN_KEY;
  const box = document.createElement('span');
  box.className = 'ch-born';
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'number'; input.inputMode = 'numeric'; input.min = String(first); input.max = String(now - 1); input.placeholder = '—';
  label.append(t.charts.born, input);
  const line = document.createElement('span');
  line.className = 'ch-born-line';
  box.append(label, line);
  const show = () => {
    const y = Number(input.value);
    line.textContent = '';
    markYear(null);
    if (!(y >= first && y < now)) return;
    try { localStorage.setItem(KEY, String(y)); } catch { /* private mode */ }
    markYear(y);
    const then = yearMean(d, y), last = yearMean(d, 'last');
    if (then != null && last != null) line.textContent = t.charts.bornLine(y, num(then, 2), num(last, 2), `${last - then >= 0 ? '+' : '−'}${num(Math.abs(last - then), 2)}`);
  };
  input.addEventListener('input', show);
  input.addEventListener('focus', () => document.dispatchEvent(new CustomEvent('upari-hold')));
  try { const saved = localStorage.getItem(KEY); if (saved) { input.value = saved; setTimeout(show, 6500); } } catch { /* private mode */ }
  return box;
}

/** The sawtooth of Mauna Loa: every spring the northern forests breathe in. */
async function co2(svg: SVGElement, cap: HTMLElement) {
  const d = await climate.co2();
  const W = 640, H = 360, L = 48, R = 18, T = 18, B = 30;
  frame(svg, W, H);
  const pts = d.monthly as [number, number][];
  const x0 = pts[0][0], x1 = pts.at(-1)![0];
  const lo = 310, hi = Math.ceil((Math.max(...pts.map((p) => p[1])) + 5) / 10) * 10;
  const X = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R), Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const grid = el('g', { class: 'ch-grid' }, svg);
  for (let v = lo + 10; v <= hi; v += 20) { el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v) }, grid); text(grid, L - 8, Y(v) + 4, num(v), 'ch-tick', 'end'); }
  for (let y = 1960; y <= x1; y += 10) text(grid, X(y), H - 10, String(y), 'ch-tick', 'middle');
  const p = el('path', { d: pts.map(([x, v], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(v).toFixed(1)}`).join(''), class: 'ch-keeling', pathLength: 1 }, svg) as SVGElement;
  p.style.animationDelay = '0.4s';
  const last = pts.at(-1)!;
  const dot = el('circle', { cx: X(last[0]), cy: Y(last[1]), r: 4, class: 'ch-dot' }, svg) as SVGElement;
  dot.style.animationDelay = '6.6s';
  const a = text(svg, X(pts[0][0]) + 6, Y(pts[0][1]) - 10, `${num(pts[0][1], 0)} ppm · 1958`, 'ch-label') as SVGElement;
  a.style.animationDelay = '0.4s';
  const b = text(svg, X(last[0]) - 8, Y(d.last.ppm) - 12, `${num(d.last.ppm, 1)} ppm`, 'ch-label', 'end') as SVGElement;
  b.style.animationDelay = '6.6s';
  cap.textContent = t.charts.co2(dayMonth(d.last.date));
}

/** The Sun this morning, in the light of a million degrees. */
async function sun(svg: SVGElement, cap: HTMLElement) {
  const d = await climate.sun();
  frame(svg, 400, 400);
  const defs = el('defs', {}, svg);
  const clip = el('clipPath', { id: 'sun-clip' }, defs);
  // The SDO frame is 1024 px with the disc about 0.8 of it; show the disc and a little corona.
  el('circle', { cx: 200, cy: 200, r: 196 }, clip);
  el('circle', { cx: 200, cy: 200, r: 170, class: 'ch-sun-glow' }, svg);
  el('image', { href: `sky/sun.jpg?${encodeURIComponent(d.time)}`, x: -10, y: -10, width: 420, height: 420, 'clip-path': 'url(#sun-clip)', class: 'ch-sun' }, svg);
  cap.textContent = t.charts.sun(dayMonth(d.time), timeUtc(d.time));
}

/** How close the next asteroids pass, on the scale of the Moon. */
async function neo(svg: SVGElement, cap: HTMLElement) {
  const d = await climate.neo();
  const W = 640, H = 360, L = 60, R = 30;
  frame(svg, W, H);
  const list = (d.list as { name: string; time: string; ld: number }[]).slice(0, 8);
  const max = Math.max(2.2, Math.ceil(Math.max(...list.map((o) => o.ld)) + 0.5));
  const X = (ld: number) => L + (ld / max) * (W - L - R);
  const y = 190;
  el('line', { x1: X(0), x2: X(max), y1: y, y2: y, class: 'ch-axis' }, svg);
  for (let k = 1; k <= max; k++) { el('line', { x1: X(k), x2: X(k), y1: y - 4, y2: y + 4, class: 'ch-axis' }, svg); text(svg, X(k), y + 22, `${k}`, 'ch-tick', 'middle'); }
  text(svg, X(max), y + 40, t.charts.lunarDistances, 'ch-tick', 'end');
  // The Earth in miniature, the same as the marker on the globe (scripts/prepare-earth-icon.py).
  el('image', { href: 'sky/earth-mini.png', x: X(0) - 22, y: y - 22, width: 44, height: 44, class: 'ch-earth' }, svg);
  text(svg, X(0), y - 22, t.charts.earth, 'ch-tick', 'middle');
  el('circle', { cx: X(1), cy: y, r: 4, class: 'ch-moon' }, svg);
  text(svg, X(1), y - 14, t.charts.moon, 'ch-tick', 'middle');
  el('line', { x1: X(0.11), x2: X(0.11), y1: y - 8, y2: y + 8, class: 'ch-geo' }, svg);
  list.forEach((o, i) => {
    const up = i % 2 === 0, yy = y + (up ? -60 - (i % 4) * 14 : 60 + (i % 4) * 12);
    const g = el('g', { class: 'ch-neo' }, svg) as SVGElement;
    g.style.animationDelay = `${0.4 + i * 0.5}s`;
    el('line', { x1: X(o.ld), x2: X(o.ld), y1: y, y2: yy, class: i === 0 ? 'ch-stem ch-first' : 'ch-stem' }, g);
    el('circle', { cx: X(o.ld), cy: y, r: i === 0 ? 5 : 3, class: i === 0 ? 'ch-dot' : 'ch-rock' }, g);
    text(g, X(o.ld), yy + (up ? -6 : 14), o.name, i === 0 ? 'ch-label' : 'ch-tick', 'middle');
  });
  const first = list[0];
  cap.textContent = t.charts.neo(first.name, dayShort(first.time), num(first.ld, 2));
}

/** A sentence in lines of at most `width` characters, from (x, y) down. */
function lines(parent: Element, x: number, y: number, s: string, width: number, cls: string, anchor: string) {
  const out: string[] = [];
  for (const w of s.split(' ')) { const l = out.at(-1); if (l && (l + ' ' + w).length <= width) out[out.length - 1] = l + ' ' + w; else out.push(w); }
  out.forEach((l, i) => text(parent, x, y + i * 18, l, cls, anchor));
}

/** When each Voyager met a planet: [year, which planet]. */
const FLYBYS: Record<'v1' | 'v2', [number, 'jupiter' | 'saturn' | 'uranus' | 'neptune'][]> = {
  v1: [[1979.17, 'jupiter'], [1980.86, 'saturn']],
  v2: [[1979.52, 'jupiter'], [1981.65, 'saturn'], [1986.07, 'uranus'], [1989.65, 'neptune']],
};
const ORBITS: ['jupiter' | 'saturn' | 'uranus' | 'neptune' | '', number][] = [['', 1], ['jupiter', 5.2], ['saturn', 9.5], ['uranus', 19.2], ['neptune', 30.1]];

/** Words in rows of at most `width` pixels at this size (an estimate: Asian letters are square). */
function rowsOf(s: string, width: number, size: number) {
  const wide = (x: string) => [...x].reduce((n, c) => n + (c.codePointAt(0)! > 0x2e7f ? 1 : 0.5), 0) * size;
  const out: string[] = [];
  const words = /[\u3040-\u9fff]/.test(s) ? [...s] : s.split(/(?<= )/);
  for (const w of words) { const l = out.at(-1); if (l !== undefined && wide(l + w.trimEnd()) <= width) out[out.length - 1] = l + w; else out.push(w); }
  return out.map((l) => l.trim());
}

/**
 * The Voyagers leaving the planets behind: their real paths since 1977 (Horizons), seen from a
 * little above the plane of the planets, the view widening as they go, from Jupiter's orbit to
 * the edge of the Sun's wind (a sphere, here 120 times as far as the Earth) and beyond. No panel:
 * thin lines on the stars. Each probe has its colour and its name beside it; at the end, how far
 * it is today and the way it is heading. The words have places of their own, away from the lines:
 * the planets under the Sun, the probes in the column on the right.
 */
async function voyager(svg: SVGElement, cap: HTMLElement) {
  const d = await climate.voyager();
  const mine = token; // showChart counts each chart it shows: a newer one stops this animation
  // Drawn in real pixels (the panel's own width), so the text keeps its size on any screen.
  const W = Math.max(280, Math.round(svg.getBoundingClientRect().width || 620)), small = W < 480;
  const H = Math.round(W * (innerWidth <= 720 ? 0.6 : 0.5)), cy = Math.round(H * 0.5), half = H / 2 - 5, cx = Math.round(half + (small ? 2 : 6));
  const COL = { v1: '#ffcf8a', v2: '#9cc6ff' } as const, SIZE = small ? 11.5 : 13;
  cap.textContent = t.charts.voyager(num(d.v1.au, 1), num(d.v1.lightHours, 2));
  frame(svg, W, H);
  const paths = d.paths as Record<'v1' | 'v2', [number, number, number, number][]> | undefined;
  if (!paths) return;
  // Turn the plane so both point to the right; tilt the view 18° above it.
  const end = (k: 'v1' | 'v2') => paths[k].at(-1)!;
  const rot = -Math.atan2(end('v1')[2] + end('v2')[2], end('v1')[1] + end('v2')[1]);
  const cr = Math.cos(rot), sr = Math.sin(rot), tilt = (18 * Math.PI) / 180;
  const project = (x: number, y: number, z: number, s: number) => {
    const u = x * cr - y * sr, v = x * sr + y * cr;
    return [cx + u * s, cy - (z * Math.cos(tilt) + v * Math.sin(tilt)) * s];
  };
  const at = (k: 'v1' | 'v2', year: number) => {
    const p = paths[k];
    let i = p.findIndex((q) => q[0] > year);
    if (i < 0) return p.at(-1)!;
    if (i === 0) return p[0];
    const a = p[i - 1], b = p[i], f = (year - a[0]) / (b[0] - a[0]);
    return [year, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
  };
  const y0 = paths.v1[0][0], y1 = end('v1')[0], SECONDS = 14, HELIO = 120;
  // At the end the sphere of the Sun's wind just fills the height.
  const far = Math.hypot(end('v1')[1], end('v1')[2], end('v1')[3]), K = (half / HELIO) * far;
  const t0 = performance.now();
  const defs = (g: Element) => {
    const box = el('defs', {}, g);
    const stops = (id: string, list: [number, string, number][], kind = 'radialGradient', attrs: Record<string, string | number> = {}) => {
      const e = el(kind, { id, ...attrs }, box);
      for (const [o, c, a] of list) el('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, e);
    };
    stops('vy-sun', [[0, '#fff6e2', 1], [0.12, '#ffdf9e', 0.95], [0.3, '#ffb95e', 0.28], [1, '#ffb95e', 0]]);
    stops('vy-wind', [[0, '#8fb4ff', 0], [0.7, '#8fb4ff', 0.025], [0.96, '#8fb4ff', 0.1], [1, '#8fb4ff', 0.05]]);
    // A path is faint where it began and bright at the probe.
    for (const k of ['v1', 'v2'] as const) stops(`vy-${k}`, [[0, COL[k], 0.35], [1, COL[k], 1]], 'linearGradient', { gradientUnits: 'userSpaceOnUse', x1: cx, y1: cy, x2: cx + K * 0.8, y2: cy });
  };
  const draw = (now: number) => {
    if (token !== mine || !svg.isConnected) return;
    const k = Math.min(1, (now - t0) / 1000 / SECONDS);
    // Slow at the planets (to Neptune, 1989, in the first six seconds), faster in the empty years after.
    const split = 0.42, mid = 1990;
    const year = k < split ? y0 + (mid - y0) * (k / split) : mid + (y1 - mid) * ((k - split) / (1 - split));
    const p1 = at('v1', year), p2 = at('v2', year);
    const reach = Math.max(9, Math.hypot(p1[1], p1[2], p1[3]), Math.hypot(p2[1], p2[2], p2[3]));
    const s = K / reach;
    svg.innerHTML = '';
    const g = el('svg', { x: 0, y: 0, width: W, height: H, overflow: 'hidden' }, svg);
    defs(g);
    // The edge of the Sun's wind.
    const wind = HELIO * s;
    if (wind < half * 1.4) {
      const a = Math.min(1, (half * 1.4 - wind) / (half * 0.4));
      el('circle', { cx, cy, r: wind, fill: 'url(#vy-wind)', opacity: a }, g);
      el('circle', { cx, cy, r: wind, class: 'ch-helio', fill: 'none', opacity: a }, g);
    }
    // The planets' orbits shrink towards the Sun as the view widens.
    for (const [, r] of ORBITS) if (r * s >= 3) el('ellipse', { cx, cy, rx: r * s, ry: r * s * Math.sin(tilt), class: 'ch-orbit', opacity: Math.min(1, Math.max(0, (cx * 1.5 - r * s) / (cx * 0.5))) }, g);
    el('circle', { cx, cy, r: small ? 13 : 18, fill: 'url(#vy-sun)' }, g);
    // The meetings: a dot where each probe passed each planet, with the name of the planet while they stand apart.
    const spots: { planet: string; years: number[]; x: number; y: number }[] = [];
    const heads = {} as Record<'v1' | 'v2', [number, number]>;
    for (const key of ['v2', 'v1'] as const) {
      const pts = paths[key].filter((q) => q[0] <= year).map((q) => project(q[1], q[2], q[3], s));
      const head = at(key, year), [hx, hy] = project(head[1], head[2], head[3], s);
      heads[key] = [hx, hy];
      pts.push([hx, hy]);
      const part = el('g', { class: `ch-${key}` }, g), line = pts.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
      el('polyline', { points: line, class: 'ch-vpath', stroke: COL[key], 'stroke-width': 6, 'stroke-opacity': 0.09 }, part);
      el('polyline', { points: line, class: 'ch-vpath', stroke: `url(#vy-${key})`, 'stroke-width': 1.4 }, part);
      // Where it is heading, once it is here: the line goes on, dotted.
      if (k >= 1) {
        const prev = at(key, year - 3), [px, py] = project(prev[1], prev[2], prev[3], s);
        const dx = hx - px, dy = hy - py, n = Math.hypot(dx, dy) || 1, more = small ? 17 : 32;
        el('line', { x1: hx + (dx / n) * 7, y1: hy + (dy / n) * 7, x2: hx + (dx / n) * more, y2: hy + (dy / n) * more, class: 'ch-heading', stroke: COL[key] }, part);
      }
      for (const [when, planet] of FLYBYS[key]) {
        if (when > year) continue;
        const f = at(key, when), [fx, fy] = project(f[1], f[2], f[3], s);
        if (s * 5 >= 9) el('circle', { cx: fx, cy: fy, r: 2.4, fill: COL[key], class: 'ch-meet' }, part);
        const same = spots.find((q) => q.planet === planet);
        if (same) { same.years.push(Math.floor(when)); if (fy > same.y) { same.x = fx; same.y = fy; } } else spots.push({ planet, years: [Math.floor(when)], x: fx, y: fy });
      }
      el('circle', { cx: hx, cy: hy, r: 9, fill: COL[key], opacity: 0.16 }, part);
      el('circle', { cx: hx, cy: hy, r: 3.2, fill: '#fffaf0' }, part);
    }
    // The planets met so far: each name under its dot, then all of them under the Sun.
    const name = (planet: string) => t.charts[planet as 'jupiter'];
    const crowded = spots.some((a, i) => spots.some((b, j) => j > i && Math.abs(a.x - b.x) < (small ? 64 : 84) && Math.abs(a.y - b.y) < 18));
    if (!crowded && s * 5 > 22) {
      for (const p of spots) {
        text(g, p.x, p.y + 20, name(p.planet), 'ch-tick ch-meetname', 'middle').style.fontSize = `${SIZE}px`;
        if (!small) text(g, p.x, p.y + 35, [...new Set(p.years)].sort().join(' · '), 'ch-tick', 'middle').style.fontSize = '11px';
      }
    } else if (spots.length) {
      const names = spots.map((p) => name(p.planet)), y = Math.min(H - 34, cy + Math.max(24, 30.1 * s * Math.sin(tilt) + 20));
      const rows = names.length > 2 ? [names.slice(0, 2), names.slice(2)] : [names];
      rows.forEach((r, i) => { text(g, cx, y + i * SIZE * 1.35, r.join(' · '), 'ch-tick ch-meetname', 'middle').style.fontSize = `${SIZE - 1}px`; });
    }
    if (wind < half * 1.3) {
      const e = text(g, cx, cy - wind + (small ? 18 : 24), t.charts.heliopause, 'ch-tick ch-windname', 'middle');
      e.style.fontSize = `${SIZE - 1}px`;
      e.setAttribute('opacity', String(Math.min(1, Math.max(0, (half * 1.3 - wind) / (half * 0.3)))));
    }
    for (const key of ['v1', 'v2'] as const) {
      const [hx, hy] = heads[key], n = key === 'v1' ? 1 : 2, x = Math.min(hx + (small ? 20 : 36), W - (small ? 74 : 96));
      const part = el('g', { class: `ch-${key}` }, g);
      // The first probe's words start above it and the second's below, so that they stay apart.
      const today = t.charts.probeNow(n, num(d[key].au, 0), num(d[key].lightHours, 2)).split(' · ').slice(1);
      const facts = small ? today : [today.join(' · ')], way = small ? [] : rowsOf(n === 1 ? t.charts.heading1 : t.charts.heading2, W - x - 4, 12).slice(0, 4);
      const tall = SIZE * 1.4 * facts.length + 16.5 * way.length + 8;
      const top = Math.min(H - tall, Math.max(16, n === 1 ? hy - (small ? 4 : 10) : hy + (small ? 4 : 10)));
      const title = text(part, x, top, `Voyager ${n}`, 'ch-label', 'start');
      title.style.fontSize = `${small ? 15 : 19}px`;
      title.setAttribute('fill', COL[key]);
      if (k < 1) continue;
      // Here, today: its distance; then, where there is room, the way it is heading.
      const more = el('g', { class: 'ch-bar ch-here' }, part);
      let y = top + SIZE * 1.45;
      for (const r of facts) { const e = text(more, x, y, r, 'ch-legend', 'start'); e.style.fontSize = `${SIZE}px`; y += SIZE * 1.4; }
      for (const r of way) { const e = text(more, x, y + 2, r, 'ch-dest', 'start'); e.style.fontSize = '12px'; y += 16.5; }
    }
    const big = text(g, small ? W - 2 : 0, small ? H - 4 : 26, String(Math.floor(year)), 'ch-big', small ? 'end' : 'start');
    big.style.fontSize = small ? '20px' : '28px';
    if (small && k >= 1) big.remove();
    if (k < 1) requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

/** Deaths in organised violence every year since 1989, by kind, rising one year after another.
 *  1994 (the genocide in Rwanda) is four times taller than any other year: its bar is broken
 *  and labelled with its value, so the other years stay readable. */
async function conflicts(svg: SVGElement, cap: HTMLElement) {
  const d = await climate.conflicts();
  const W = 640, H = 360, L = 52, R = 18, T = 26, B = 30;
  frame(svg, W, H);
  const years = Object.keys(d.years).map(Number).sort((a, b) => a - b);
  const top = 350_000;
  const bw = (W - L - R) / years.length;
  const X = (i: number) => L + i * bw, Y = (v: number) => T + (1 - Math.min(v, top) / top) * (H - T - B);
  const grid = el('g', { class: 'ch-grid' }, svg);
  for (let v = 100_000; v <= top; v += 100_000) { el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v) }, grid); text(grid, L - 8, Y(v) + 4, num(v), 'ch-tick', 'end'); }
  for (const y of years) if (y % 5 === 0) text(grid, X(years.indexOf(y)) + bw / 2, H - 10, String(y), 'ch-tick', 'middle');
  const COL = ['#ff9f6b', '#d9b36c', '#ff5d73'];
  years.forEach((y, i) => {
    const g = el('g', { class: 'ch-bar' }, svg) as SVGElement;
    g.style.animationDelay = `${0.3 + (i / years.length) * 6}s`;
    let base = 0;
    (d.years[y].type as number[]).forEach((v, k) => {
      const y0 = Y(base), y1 = Y(base + v);
      if (y0 - y1 > 0.2) el('rect', { x: X(i) + 1, y: y1, width: bw - 2, height: y0 - y1, fill: COL[k] }, g);
      base += v;
    });
    if (base > top) {
      el('rect', { x: X(i) - 2, y: T + 14, width: bw + 4, height: 5, class: 'ch-break' }, g);
      text(g, X(i) + bw / 2 + 4, T - 6, `${y} · ${num(base)}`, 'ch-tick', 'start');
    }
  });
  const last = years.at(-1)!;
  const lab = text(svg, X(years.length - 1) + bw / 2, Y(d.years[last].best) - 10, num(d.years[last].best), 'ch-label', 'end') as SVGElement;
  lab.style.animationDelay = '6.4s';
  cap.innerHTML = '';
  const key = document.createElement('span');
  key.className = 'ch-key';
  t.spots.violence.forEach((name, k) => { const s = document.createElement('span'); s.innerHTML = `<b style="background:${COL[k]}"></b>`; s.append(name); key.append(s); });
  cap.append(key, t.charts.conflicts);
}

const DRAW: Record<ChartId, (svg: SVGElement, cap: HTMLElement) => Promise<void>> = { temperature, co2, sun, neo, voyager, conflicts };
let token = 0;

/** Show a chart beside the planet, or hide it. */
export function showChart(id: ChartId | null) {
  const box = $('chart'), svg = $('chart-svg') as unknown as SVGElement, cap = $('chart-cap');
  const my = ++token;
  if (!id) { box.classList.remove('on'); return; }
  box.classList.remove('on');
  setTimeout(() => {
    if (my !== token) return;
    // The panel takes the size of this chart first: some charts are drawn in real pixels.
    box.dataset.chart = id;
    DRAW[id](svg, cap).then(() => { if (my === token) box.classList.add('on'); }).catch(() => box.classList.remove('on'));
  }, 400);
}

