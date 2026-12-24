import type { Globe, Look } from '../engine/globe';
import type { Shot } from '../engine/camera';
import type { Ambience, Mood } from '../engine/audio';
import { PALETTES, type Stop } from '../engine/palettes';
import { DATA } from '../engine/layers';
import { sunDirection, vecToLonLat, lonLatToVec } from '../engine/astro';
import { stats, formatLonLat } from './stats';
import { seaName } from './places';
import { loadCountries, placeBelow } from './geo';
import { placeIt, type Quake } from '../engine/markers';
import { climate, type ChartId } from './charts';
import type { HolderId } from './holders';
import { loadSpots } from '../engine/spots';
import { PLATE_COLORS } from '../engine/lines';
import { t } from '../i18n';
import { num, dayMonth, dayMonthTime, dayShort, timeLocal, timeUtc } from '../i18n/format';
import { fresh } from '../engine/fresh';
import { ringRadius } from '../engine/rings';

export interface Beat {
  shot: Shot;
  /** Which scene of the chapter's narration is said here (0 is the first, said at the opening);
   *  scenes that no shot claims follow one another on the first shot. */
  part?: number;
  seconds?: number;
  drift?: number;
  /** Seconds to stay on this shot before the next one. */
  hold?: number;
  /** Ride along with the station while holding. */
  follow?: boolean;
  /** Change of look when this beat starts (on top of the chapter's). */
  look?: Partial<Look>;
  /** With `look`: what is already playing (years, replays) goes on instead of starting again. */
  keep?: boolean;
  /** Remove the labels on the globe when this beat starts. */
  clear?: boolean;
  /** A line of its own, said when the camera sets off for this shot. */
  say?: string;
  /** Labels of its own (they replace those on the globe). */
  badges?: Badge[];
  /** On a phone held upright, how far up the planet sits for this shot (default 0.14). */
  portraitShift?: number;
  /** On a wide screen, how far right the planet sits (default 0.14; past 0.6 it leaves the frame). */
  frameShift?: number;
}
/** A label on the globe: a place, its height in km, a name and a line under it. */
export interface Badge { lon: number; lat: number; altKm: number; title: string; sub: string }
export interface Fact { value: string; label: string }
export type Kind = keyof typeof t.kinds;
export interface Detail { facts: Fact[]; text: string; source: string }
export interface Legend {
  stops: Stop[]; readonly left: string; readonly right: string; readonly title: string;
  /** Kinds instead of a scale: each a colour and its name. */
  classes?: () => [string, string][];
}

/** Draw the kinds of a legend as chips under its title (or clear them, for a scale). */
export function legendClasses(root: HTMLElement, lg: Legend | undefined) {
  let box = root.querySelector<HTMLElement>('.legend-classes');
  if (!box) { box = document.createElement('div'); box.className = 'legend-classes'; root.appendChild(box); }
  box.textContent = '';
  root.classList.toggle('has-classes', !!lg?.classes);
  for (const [color, name] of lg?.classes?.() ?? []) {
    const chip = document.createElement('span'), dot = document.createElement('i');
    dot.style.background = color;
    chip.append(dot, name);
    box.appendChild(chip);
  }
}

export interface Chapter {
  id: string;
  /** Title and kicker are in the language of the page. */
  readonly title: string;
  readonly kicker: string;
  look: Partial<Look>;
  duration: number;
  narrate: (g: Globe) => Promise<string>;
  detail: (g: Globe) => Promise<Detail>;
  beats: (g: Globe) => Promise<Beat[]>;
  legend?: Legend;
  follow?: 'iss';
  /** After the beats, fly down to the station and ride along with it. */
  approach?: 'iss';
  /** A second line, said once the camera has arrived. */
  arrive?: (g: Globe) => Promise<string>;
  /** A live panel beside the narration. */
  telemetry?: 'iss';
  /** The feeling of the score, and the sound of the place. */
  /** Who holds the rights to the data shown: always on screen, each linked. */
  credit: readonly HolderId[];
  mood?: Mood;
  sound?: Ambience;
  /** The sound that brings this chapter in: `none` where people suffer, the score goes on alone. */
  impact?: 'none' | 'soft' | 'full';
  /** Which of the chapter's facts is set large under its title (an index; negative from the end). */
  hero?: number;
  /** `pulse`: the births and deaths counted while the chapter plays. */
  clock?: 'data' | 'year' | 'replay' | 'lapse' | 'pulse' | 'rings';
  /** The years a replay of spots runs through, for the clock. */
  replay?: [number, number];
  /** A chart beside the planet. */
  chart?: ChartId;
  /** Seconds the planet plays alone before the chart comes up (default: from the start). */
  chartAfter?: number;
  /** The small window with the spacecraft in 3D. */
  probe?: boolean;
  /** When its data do not come the narration says it itself (satellites, debris). */
  explains?: boolean;
  /** What kind of data the chapter shows: measured, model, forecast, statistics... */
  kind?: Kind;
  /** Labels on the globe (lon, lat, height in km), shown once the words are on screen. */
  badges?: (g: Globe) => Promise<{ lon: number; lat: number; altKm: number; title: string; sub: string }[]>;
  pin?: (g: Globe) => Promise<{ lon: number; lat: number; label: string; sub: string } | null>;
}

/** The words of a chapter: every chapter id has its entry in the dictionaries. */
type Texts = { title: string; kicker: string };
export type ChapterId = { [K in keyof typeof t]: (typeof t)[K] extends Texts ? K : never }[keyof typeof t];

/** The breath of the stories: every time written in the chapters, flights and stays alike, is multiplied
 *  by this one (1.7.0 played them at 1 and visitors felt a film run at double speed). */
export const PACE = 1.5;
const REPLAYS = ['spotReplay', 'quakeReplay', 'airReplay', 'journeyReplay', 'ringReplay', 'yearSeconds'] as const;
/** A look whose replays last as long as the shots that show them. */
export function paced(look: Partial<Look>): Partial<Look> {
  const out = { ...look };
  for (const k of REPLAYS) if (out[k]) out[k] = out[k]! * PACE;
  return out;
}

/** Chapters with their title and kicker read from the dictionary of the moment. */
export function titled(list: Omit<Chapter, 'title' | 'kicker'>[]): Chapter[] {
  for (const c of list) {
    c.duration = Math.round(c.duration * PACE);
    c.look = paced(c.look);
    if (c.chartAfter) c.chartAfter *= PACE;
    const words = () => t[c.id as ChapterId] as Texts;
    Object.defineProperties(c, { title: { get: () => words().title }, kicker: { get: () => words().kicker } });
  }
  return list as Chapter[];
}

/** A legend whose words follow the language. */
export const legend = (stops: Stop[], key: keyof typeof t.legends): Legend => ({
  stops,
  get left() { return t.legends[key].left; }, get right() { return t.legends[key].right; }, get title() { return t.legends[key].title; },
});

/** "today", "yesterday" or "on 22 October", from the day a layer actually shows. */
function when(iso: string | undefined): { text: string; today: boolean } {
  if (!iso) return { text: t.when.recent, today: false };
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const diff = Math.round((day(new Date()) - Date.parse(iso.slice(0, 10) + 'T00:00:00Z')) / 86400e3);
  return { text: diff <= 0 ? t.when.today : diff === 1 ? t.when.yesterday : t.when.on(dayMonth(iso.slice(0, 10))), today: diff <= 0 };
}
/** The NASA anomaly colormap stops at ±3 °C. */
const anomalyText = (v: number) => (v >= 2.95 ? t.febbre.over3 : `+${num(v, 1)}`);
const facts = (list: [string, string][]) => list.map(([value, label]) => ({ value, label }));
const timeUtcOf = (iso: string) => `${timeUtc(iso)} UTC`;
/** +0,95 / −0,12 */
export const signed = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${num(Math.abs(v), d)}`;

/** Arctic sea ice extent of the latest day (NSIDC), and its 1981–2010 mean for the same day. */
async function seaIceToday() {
  const d = (await climate.seaice()).north as { last: { date: string; value: number }; years: Record<string, (number | null)[]> };
  const [y, m, day] = d.last.date.split('-').map(Number);
  const start = Date.UTC(y, 0, 1);
  let k = Math.round((Date.UTC(y, m - 1, day) - start) / 86400e3);
  if (((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) && k >= 59) k--;
  const base = Array.from({ length: 30 }, (_, i) => d.years[1981 + i]?.[k]).filter((v): v is number => v != null);
  return { date: d.last.date, value: d.last.value, normal: base.reduce((a, b) => a + b, 0) / base.length };
}

/** The cyclones of the last ten days, the strongest first. */
async function storms() {
  const d = (await loadSpots('cyclones')).data as { fetched: string; list: { name: string | null; peak: number; track: [string, number, number, number | null][] }[] };
  const list = [...d.list].sort((a, b) => b.peak - a.peak);
  return { count: list.length, top: list[0] ?? null, fetched: d.fetched };
}

async function meta(g: Globe, id: Parameters<Globe['layers']['get']>[0]) {
  return (await g.layers.get(id)).meta;
}

/** Where a layer of the sea is at its strongest: the middle of the values from `least` up in its last
 *  frame, each weighing as much as it exceeds it, within 45 degrees of the equator. */
export async function heart(g: Globe, id: Parameters<Globe['layers']['get']>[0], least: number): Promise<{ lon: number; lat: number }> {
  const { sampler, meta } = await g.layers.get(id);
  let frame: { read(lon: number, lat: number): number[] | [number, number] } | undefined;
  sampler.forEach((s) => { frame = s; });
  // Cells of 10 degrees, softened with their neighbours: the middle of two far seas would be a land between them.
  const W = 36, H = 10, sum = new Float64Array(W * H);
  for (let lat = -45; lat <= 45; lat++) for (let lon = -180; lon < 180; lon++) {
    const [v, c] = frame!.read(lon, lat);
    if (c < 0.5) continue;
    const over = DATA[id].decode(v, meta) - least + 1;
    if (over > 0) sum[Math.min(H - 1, Math.floor((lat + 45) / 10)) * W + Math.floor((lon + 180) / 10)] += over * over * Math.cos((lat * Math.PI) / 180);
  }
  const best = { v: -1, lon: -165, lat: 10 };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (y + j >= 0 && y + j < H) v += sum[(y + j) * W + ((x + i + W) % W)];
    if (v > best.v) { best.v = v; best.lon = x * 10 - 175; best.lat = y * 10 - 40; }
  }
  return best;
}

/** A view that shows both day and night, centred on the terminator. */
function terminatorShot(g: Globe, dist: number): Shot {
  const s = vecToLonLat(sunDirection(g.now));
  // 75° away from the sub-solar point towards the evening side, at a pleasant latitude.
  let lon = s.lon - 70;
  lon = ((lon + 540) % 360) - 180;
  return { lon, lat: 22, dist };
}

/** Low over the night, looking straight at the place where the Sun is about to come up.
 *  `before`: how many degrees of orbit are left before it does. */
export function sunriseShot(g: Globe, before = 0, dist = 0.32): Shot {
  const s = vecToLonLat(sunDirection(g.now)), rad = Math.PI / 180, tilt = 62;
  // The shot aims at a point on the ground; the camera leans back from it, away from the Sun, and
  // from its height it sees the edge of the Earth well below the horizontal.
  const x = dist * Math.sin(tilt * rad), y = 1 + dist * Math.cos(tilt * rad);
  const behind = Math.atan2(x, y) / rad, dip = Math.acos(1 / Math.hypot(x, y)) / rad;
  const lon = s.lon - (90 + dip + before - behind), lat = Math.max(-14, Math.min(24, -s.lat));
  const d = (s.lon - lon) * rad, a = lat * rad, b = s.lat * rad;
  const heading = Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / rad;
  return { lon: ((lon + 540) % 360) - 180, lat, dist, tilt, heading };
}

function nightSide(g: Globe): Shot {
  const sun = sunDirection(g.now);
  const cities: [number, number][] = [[10, 47], [31, 27], [78, 23], [113, 31], [-82, 38], [-46, -20], [135, 35], [-100, 30], [2, 45]];
  let best = cities[0], bestDark = 1;
  for (const c of cities) {
    const d = lonLatToVec(c[0], c[1]).dot(sun);
    if (d < bestDark) { bestDark = d; best = c; }
  }
  return { lon: best[0], lat: best[1] - 4, dist: 1.05, tilt: 28 };
}

export const CHAPTERS: Chapter[] = titled([
  {
    id: 'pianeta',
    credit: ['blueMarble', 'blackMarble', 'terrain', 'gfs'],
    kind: 'observed',
    mood: 'calm',
    look: { sun: 'real', clouds: 1, night: 1 },
    duration: 13,
    narrate: async () => t.pianeta.narrate,
    detail: async (g) => ({
      facts: [...facts(t.pianeta.facts), { value: timeLocal(g.now), label: t.pianeta.hour }],
      text: t.pianeta.text,
      source: t.pianeta.source,
    }),
    beats: async (g) => {
      // The Sun breaks over the edge of the night; then the whole planet, half in the light.
      return [
        { shot: sunriseShot(g, -13), seconds: 5.4, hold: 0.2, frameShift: 0.1 },
        { shot: terminatorShot(g, 3.5), seconds: 5, drift: 1.6, part: 1 },
      ];
    },
  },
  {
    id: 'tempeste',
    credit: ['ibtracs', 'gdacs', 'gfs'],
    kind: 'observed',
    mood: 'grave', sound: 'wind',
    look: { sun: 'studio', clouds: 0.3, cloudFlow: 1, dim: 0.6, desat: 0.5, night: 0, flow: 'wind', atmo: 0.8, spots: 'cyclones', spotReplay: 6 },
    duration: 12, hero: 1,
    legend: legend([[0, '#7fe0ff'], [0.35, '#b7a6ff'], [0.7, '#ff7ad9'], [1, '#ff3fa4']], 'cyclones'),
    narrate: async () => {
      const s = await storms();
      return s.top ? t.tempeste.narrate({ count: s.count, name: s.top.name ?? t.spots.cycloneUnnamed, kmh: num(s.top.peak * 1.852) }) : t.tempeste.none;
    },
    detail: async () => {
      const s = await storms();
      return {
        facts: [
          { value: num(s.count), label: t.tempeste.count },
          ...(s.top ? [{ value: `${num(s.top.peak * 1.852)} ${t.units.kmh}`, label: t.tempeste.strongest(s.top.name ?? t.spots.cycloneUnnamed) }] : []),
          { value: '119 km/h', label: t.tempeste.threshold },
        ],
        text: t.tempeste.text,
        source: t.tempeste.source(dayMonth(s.fetched)),
      };
    },
    beats: async () => {
      const s = await storms();
      const p = s.top?.track.at(-1);
      if (!p) return [{ shot: { lon: 140, lat: 15, dist: 3.2 }, drift: 1.2 }];
      // A dive onto the strongest one, down to the turn of its winds.
      return [
        { shot: { lon: p[2] - 9, lat: p[1] * 0.8, dist: 2.5 }, seconds: 3.8, drift: 0.8, hold: 1.4 },
        { shot: { lon: p[2] - 2, lat: p[1] - 7, dist: 0.95, tilt: 38 }, seconds: 3.8, drift: 0.9, part: 1 },
      ];
    },
  },
  {
    id: 'fulmini',
    credit: ['glm', 'lisotd', 'gibs'],
    kind: 'observed',
    mood: 'curious', sound: 'wind',
    // Where lightning strikes in a year, and the last half hour of it over the Americas.
    look: { sun: 'studio', clouds: 0.25, night: 0, dim: 0.78, desat: 0.85, atmo: 0.7, data: 'lightning', spots: 'glm', spotReplay: 7, bloom: 1.5 },
    duration: 15, hero: 0,
    legend: legend(PALETTES.lightning, 'lightning'),
    narrate: async () => {
      const g = (await loadSpots('glm')).data as { count: number; from: string; to: string };
      return t.fulmini.narrate({ count: num(g.count) });
    },
    detail: async () => {
      const g = (await loadSpots('glm')).data as { count: number; from: string; to: string };
      return {
        facts: [
          { value: num(g.count), label: t.fulmini.halfHour(dayMonth(g.from), timeUtcOf(g.from), timeUtcOf(g.to)) },
          ...facts(t.fulmini.facts),
        ],
        text: t.fulmini.text,
        source: t.fulmini.source,
      };
    },
    beats: async () => [
      // The Americas: the half hour of flashes, replayed.
      { shot: { lon: -74, lat: 8, dist: 2.3 }, seconds: 3.6, drift: 1.2, hold: 3.6 },
      // Then the map of the years: Africa and the Congo basin, the stormiest land.
      { shot: { lon: 20, lat: 1, dist: 2.2 }, seconds: 3.4, drift: 1.2, part: 1 },
    ],
    badges: async () => [{ lon: -71.6, lat: 9.8, altKm: 0, title: t.fulmini.maracaibo, sub: t.fulmini.maracaiboSub }],
  },
  {
    id: 'respiro',
    credit: ['gfs', 'pacioos'],
    kind: 'model',
    mood: 'curious', sound: 'wind',
    look: { sun: 'studio', clouds: 0.12, cloudFlow: 1, dim: 0.62, desat: 0.5, night: 0, flow: 'wind', atmo: 0.8 },
    duration: 12, hero: 0,
    legend: legend([[0, '#3a5a9a'], [0.25, '#9cc7ff'], [0.5, '#ffffff'], [0.75, '#ffd37a'], [1, '#ff7a4a']], 'wind'),
    narrate: async (g) => {
      const w = await stats.windiest(g);
      return t.respiro.narrate({ where: seaName(w.lon, w.lat), kmh: num(w.value) });
    },
    detail: async (g) => {
      const w = await stats.windiest(g);
      const m = await (await fetch(fresh('fields/wind.json'))).json();
      return {
        facts: [{ value: `${num(w.value)} ${t.units.kmh}`, label: t.respiro.strongest(formatLonLat(w.lon, w.lat)) }, ...facts(t.respiro.facts)],
        text: t.respiro.text,
        source: t.respiro.source(dayMonthTime(m.time)),
      };
    },
    beats: async (g) => {
      const w = await stats.windiest(g);
      return [
        { shot: { lon: w.lon - 26, lat: w.lat * 0.55, dist: 3.1 }, seconds: 4.4, drift: 1.6, hold: 1.2 },
        { shot: { lon: w.lon - 5, lat: w.lat * 0.94, dist: 1.7 }, seconds: 3.6, drift: 0.8, part: 1 },
      ];
    },
    pin: async (g) => {
      const w = await stats.windiest(g);
      return { lon: w.lon, lat: w.lat, label: `${num(w.value)} ${t.units.kmh}`, sub: t.respiro.pin };
    },
  },
  {
    id: 'correnti',
    credit: ['oscar'],
    kind: 'estimate',
    mood: 'curious', sound: 'ocean',
    look: { sun: 'studio', clouds: 0, dim: 0.62, desat: 0.5, night: 0, flow: 'currents', atmo: 0.75 },
    duration: 11, hero: 0,
    legend: legend([[0, '#1f5f7a'], [0.3, '#4ad1d1'], [0.6, '#b8fff0'], [1, '#ffffff']], 'currents'),
    narrate: async () => t.correnti.narrate,
    detail: async () => ({ facts: facts(t.correnti.facts), text: t.correnti.text, source: t.correnti.source }),
    beats: async () => [
      { shot: { lon: -68, lat: 24, dist: 1.5 }, seconds: 4.2, drift: 0.8, hold: 0.4 },
      // Down on the Gulf Stream, looking along it towards Europe.
      { shot: { lon: -72, lat: 32, dist: 0.62, tilt: 52, heading: 48 }, seconds: 4, drift: 1.6, part: 1 },
    ],
  },
  {
    id: 'pioggia',
    credit: ['imerg', 'gibs'],
    kind: 'estimate',
    mood: 'calm', sound: 'rain',
    look: { sun: 'studio', data: 'rain', clouds: 0.18, dim: 0.62, desat: 0.55, night: 0, atmo: 0.8, bloom: 0.8 },
    duration: 11,
    clock: 'data',
    legend: legend(PALETTES.rain, 'rain'),
    narrate: async () => t.pioggia.narrate,
    detail: async (g) => {
      const m = await meta(g, 'rain');
      const first = m.frames![0].time, last = m.frames!.at(-1)!.time;
      return {
        facts: [
          ...facts([t.pioggia.interval]),
          { value: t.pioggia.hours, label: t.pioggia.since(dayMonthTime(first)) },
          ...facts([t.pioggia.yearly]),
        ],
        text: t.pioggia.text(timeUtc(last)),
        source: 'NASA GPM IMERG · Early Run',
      };
    },
    beats: async () => [
      { shot: { lon: 108, lat: 6, dist: 2.2 }, seconds: 4, drift: 3, hold: 0.4 },
      { shot: { lon: 150, lat: 0, dist: 3.1 }, seconds: 4, drift: 4, part: 1 },
    ],
  },
  {
    id: 'calore',
    credit: ['mur', 'gibs'],
    kind: 'observed',
    mood: 'calm', sound: 'waves',
    look: { sun: 'studio', data: 'sst', clouds: 0.06, dim: 0.3, desat: 0.4, night: 0, atmo: 0.85 },
    duration: 13, hero: 0, clock: 'data',
    legend: legend(PALETTES.sst, 'sst'),
    narrate: async (g) => {
      const h = await stats.hottestSea(g), day = when((await meta(g, 'sst')).dates?.[0]);
      return t.calore.narrate({ when: day.text, today: day.today, where: seaName(h.lon, h.lat), temp: h.value >= 31.9 ? null : num(h.value, 1) });
    },
    detail: async (g) => {
      const h = await stats.hottestSea(g), m = await meta(g, 'sst');
      return {
        facts: [
          { value: `${h.value >= 31.9 ? '> 32' : num(h.value, 1)} °C`, label: t.calore.hottest(when(m.dates?.[0]).text, formatLonLat(h.lon, h.lat)) },
          ...facts(t.calore.facts),
        ],
        text: t.calore.text,
        source: `GHRSST MUR, NASA JPL · ${dayMonth(m.dates![0])}`,
      };
    },
    beats: async (g) => {
      const h = await stats.hottestSea(g);
      return [
        { shot: { lon: h.lon - 4, lat: h.lat * 0.8, dist: 2.1 }, seconds: 4, drift: 0.8, hold: 1.4 },
        { shot: { lon: h.lon - 30, lat: 4, dist: 3.2 }, seconds: 4, drift: 3, part: 1 },
      ];
    },
    pin: async (g) => {
      const h = await stats.hottestSea(g);
      return { lon: h.lon, lat: h.lat, label: `${h.value >= 31.9 ? '> 32' : num(h.value, 1)} °C`, sub: t.calore.pin };
    },
  },
  {
    id: 'ondate',
    credit: ['oisst'],
    kind: 'observed',
    mood: 'grave', sound: 'waves',
    look: { sun: 'studio', data: 'mhw', clouds: 0.04, dim: 0.6, desat: 0.8, night: 0, atmo: 0.85, bloom: 1.2 },
    duration: 19, impact: 'soft', hero: 0,
    legend: legend(PALETTES.mhw.filter((_, i) => i % 2 === 0), 'mhw'),
    narrate: async (g) => {
      const m = (await g.layers.get('mhw')).meta as unknown as { share: number; dates: string[] };
      return t.ondate.narrate({ pct: num(m.share * 100, 0) });
    },
    detail: async (g) => {
      const m = (await g.layers.get('mhw')).meta as unknown as { share: number; byCategory: number[]; dates: string[] };
      return {
        facts: [
          { value: `${num(m.share * 100, 0)}%`, label: t.ondate.share(dayMonth(m.dates[0])) },
          { value: `${num((m.byCategory[2] + m.byCategory[3]) * 100, 1)}%`, label: t.ondate.severe },
        ],
        text: t.ondate.text,
        source: t.ondate.source,
      };
    },
    beats: async (g) => {
      // To the sea where the heat is deepest, then low over it with the horizon ahead.
      const hot = await heart(g, 'mhw', 3);
      return [
        { shot: { lon: hot.lon - 30, lat: hot.lat * 0.5, dist: 2.7 }, seconds: 4.4, drift: 1.6, hold: 1.2 },
        { shot: { lon: hot.lon, lat: hot.lat - 6, dist: 0.95, tilt: 44, heading: 24 }, seconds: 6.5, drift: 1.2 },
      ];
    },
  },
  {
    id: 'fioritura',
    credit: ['pace', 'gibs'],
    kind: 'observed',
    mood: 'open', sound: 'reef',
    look: { sun: 'studio', data: 'chlorophyll', clouds: 0.04, dim: 0.66, desat: 0.5, night: 0, atmo: 0.8, bloom: 1.3 },
    duration: 12, clock: 'data',
    legend: legend(PALETTES.chlorophyll, 'chlorophyll'),
    narrate: async () => t.fioritura.narrate,
    detail: async (g) => {
      const m = await meta(g, 'chlorophyll');
      return {
        facts: [
          ...facts([t.fioritura.oxygen]),
          { value: t.fioritura.days(m.dates!.length), label: t.fioritura.daysLabel },
          { value: `${num(0.01, 2)} → 20`, label: t.fioritura.range },
        ],
        text: t.fioritura.text,
        source: `NASA PACE OCI · ${dayMonth(m.dates!.at(-1)!)} – ${dayMonth(m.dates![0])}`,
      };
    },
    beats: async () => [
      { shot: { lon: -50, lat: -38, dist: 1.6 }, seconds: 4.4, drift: 1.2, hold: 0.6 },
      // The spring of the other half of the world: the North Atlantic.
      { shot: { lon: -28, lat: 34, dist: 2.7 }, seconds: 4.2, drift: 2, part: 1 },
    ],
  },
  {
    id: 'febbre',
    credit: ['mur', 'gibs'],
    kind: 'observed',
    mood: 'grave', sound: 'waves',
    look: { sun: 'studio', data: 'anomaly', clouds: 0.06, dim: 0.55, desat: 0.75, night: 0, atmo: 0.85 },
    duration: 12, impact: 'soft', hero: 0, clock: 'data',
    legend: legend(PALETTES.anomaly, 'anomaly'),
    narrate: async (g) => {
      const { share } = await stats.warmShare(g);
      const day = when((await meta(g, 'anomaly')).dates?.[0]);
      return t.febbre.narrate({ when: day.text, today: day.today, pct: num(Math.round(share * 100)) });
    },
    detail: async (g) => {
      const { share, hottest } = await stats.warmShare(g), m = await meta(g, 'anomaly');
      return {
        facts: [
          { value: `${num(Math.round(share * 100))}%`, label: t.febbre.share },
          { value: `${anomalyText(hottest.value)} °C`, label: t.febbre.strongest(seaName(hottest.lon, hottest.lat)) },
          ...facts([t.febbre.normal]),
        ],
        text: t.febbre.text,
        source: `${t.febbre.source} · ${dayMonth(m.dates![0])}`,
      };
    },
    beats: async (g) => {
      const { hottest } = await stats.warmShare(g);
      const lat = Math.max(-50, Math.min(50, hottest.lat));
      return [
        { shot: { lon: hottest.lon - 24, lat: lat * 0.6, dist: 3.2 }, drift: 2, hold: 1.6 },
        { shot: { lon: hottest.lon - 5, lat, dist: 2.1 }, seconds: 4, drift: 1, part: 1 },
      ];
    },
    pin: async (g) => {
      const { hottest } = await stats.warmShare(g);
      return { lon: hottest.lon, lat: hottest.lat, label: `${anomalyText(hottest.value)} °C`, sub: t.febbre.pin };
    },
  },
  {
    id: 'termometro',
    credit: ['c3s'],
    kind: 'reanalysis',
    mood: 'curious',
    // Every year a ring of light around the planet: the warmer, the farther out.
    look: { sun: 'studio', clouds: 0.5, night: 0, dim: 0.62, desat: 0.5, atmo: 0.9, rings: 1, ringReplay: 8.5, bloom: 1.1 },
    duration: 15, clock: 'rings', hero: 0, chart: 'temperature', chartAfter: 5,
    legend: {
      stops: [[0, '#0838f2'], [0.25, '#4f79dc'], [0.5, '#9eb3c7'], [0.75, '#e0705a'], [1, '#ff1a05']],
      get left() { return `${signed(-1.5)} °C`; }, get right() { return `${signed(1.5)} °C`; }, get title() { return t.legends.anomaly.title; },
    },
    narrate: async () => {
      const d = await climate.temperature();
      return t.termometro.narrate({ value: num(d.last.value, 1), anomaly: signed(d.last.anomaly, 2) });
    },
    detail: async () => {
      const [d, s] = await Promise.all([climate.temperature(), climate.sst()]);
      return {
        facts: [
          { value: `${signed(d.last.anomaly, 2)} °C`, label: t.termometro.anomaly(dayMonth(d.last.date), d.last.status === 'PRELIMINARY') },
          { value: `${num(d.record.value, 2)} °C`, label: t.termometro.record(dayShort(d.record.date)) },
          { value: `${signed(s.last.anomaly, 2)} °C`, label: t.termometro.sea(dayMonth(s.last.date)) },
        ],
        text: t.termometro.text,
        source: t.termometro.source,
      };
    },
    beats: async () => [
      { shot: { lon: 10, lat: 40, dist: 6 }, seconds: 7, drift: 2.4, hold: 1 },
      { shot: { lon: 34, lat: 17, dist: 5.4 }, seconds: 5, drift: 1.6, part: 1 },
    ],
    badges: async () => {
      // Where the average runs, and where the latest day is against it.
      const d = await climate.temperature();
      const at = (iso: string) => (Date.parse(iso) - Date.UTC(Number(iso.slice(0, 4)), 0, 1)) / 86400e3 / 365 * 360;
      const height = (anomaly: number) => (ringRadius(anomaly) - 1) * 6371;
      return [
        { lon: at(d.last.date), lat: 0, altKm: height(d.last.anomaly), title: `${signed(d.last.anomaly, 2)} °C`, sub: dayMonth(d.last.date) },
        { lon: at(d.last.date) - 95, lat: 0, altKm: height(0), title: '0 °C', sub: '1991–2020' },
      ];
    },
  },
  {
    id: 'fuoco',
    credit: ['firms'],
    kind: 'observed',
    mood: 'grave', sound: 'fire',
    look: { sun: 'studio', clouds: 0, dim: 0.78, desat: 0.75, night: 0.35, fires: 1, atmo: 0.6, bloom: 1.4 },
    duration: 12, impact: 'soft', hero: 0,
    narrate: async () => {
      const f = await (await fetch(fresh('layers/fires.json'))).json();
      const k = Math.round(f.detections / 1000);
      return t.fuoco.narrate({ thousands: num(k), approx: num(k * 1000) });
    },
    detail: async () => {
      const f = await (await fetch(fresh('layers/fires.json'))).json();
      return {
        facts: [{ value: num(f.detections), label: t.fuoco.count }, ...facts(t.fuoco.facts)],
        text: t.fuoco.text,
        source: t.fuoco.source(dayMonth(f.newest)),
      };
    },
    beats: async () => [
      { shot: { lon: 14, lat: -4, dist: 2.3 }, seconds: 4, drift: 1.4, hold: 1.4 },
      // Low over the savannah: every spark a fire.
      { shot: { lon: 23, lat: -15, dist: 0.7, tilt: 46 }, seconds: 4, drift: 1.4, part: 1 },
    ],
  },
  {
    id: 'forma',
    credit: ['terrain', 'pb2002'],
    kind: 'observed',
    mood: 'curious', sound: 'wind',
    look: { style: 'relief', exag: 45, sun: 'studio', clouds: 0, night: 0, atmo: 0.75, plates: 0.9, bloom: 0.9 },
    duration: 17,
    legend: {
      stops: [], get left() { return ''; }, get right() { return ''; }, get title() { return t.keys.plates; },
      classes: () => PLATE_COLORS.map((c, i) => [c, t.forma.kinds[i]] as [string, string]),
    },
    narrate: async () => t.forma.narrate,
    detail: async (g) => {
      await g.loadPlateLines();
      const km = g.plateKm!;
      return {
        facts: [
          { value: `${num(8849)} m`, label: t.forma.everest },
          { value: `${num(10935)} m`, label: t.forma.challenger },
          { value: `${num(Math.round((km[0] + km[1] + km[2]) / 1000) * 1000)} ${t.units.km}`, label: t.forma.boundaries },
          { value: '45 ×', label: t.forma.exaggeration },
        ],
        text: t.forma.text,
        source: t.forma.source,
      };
    },
    beats: async () => [
      // The roof of Asia, the Mid-Atlantic Ridge, the trenches of the western Pacific.
      { shot: { lon: 84, lat: 21, dist: 1.5, tilt: 30 }, seconds: 4.4, drift: 1.2, hold: 1 },
      { shot: { lon: -34, lat: 10, dist: 2.3 }, seconds: 4, drift: 2, hold: 0.8, part: 1 },
      { shot: { lon: 146, lat: 14, dist: 2.2 }, seconds: 4, drift: 1.6, part: 2 },
    ],
  },
  {
    id: 'terremoti',
    credit: ['usgs', 'gvp', 'pb2002'],
    kind: 'observed',
    mood: 'grave', sound: 'quake',
    look: { sun: 'studio', clouds: 0, dim: 0.74, desat: 0.75, night: 0, atmo: 0.65, quakes: 1, quakeReplay: 7, bloom: 1.3, spots: 'volcanoes', plates: 0.5 },
    duration: 14, impact: 'soft', hero: 0,
    legend: legend([[0, '#ffc76b'], [0.25, '#ff6b8c'], [1, '#8c73ff']], 'quakes'),
    narrate: async (g) => {
      await g.loadQuakes();
      const top = g.strongestQuake!;
      return t.terremoti.narrate({ count: num(g.quakeCount), mag: num(top[3], 1), where: placeIt(top[5]) });
    },
    detail: async (g) => {
      await g.loadQuakes();
      const q = await (await fetch(fresh('layers/quakes.json'))).json();
      const list = q.quakes as Quake[];
      const deepest = list.reduce((a, b) => (b[2] > a[2] ? b : a));
      return {
        facts: [
          { value: num(list.length), label: t.terremoti.count },
          { value: num(list.filter((e) => e[3] >= 5).length), label: t.terremoti.strong },
          { value: `${num(deepest[2])} ${t.units.km}`, label: t.terremoti.deepest(placeIt(deepest[5])) },
          ...(await loadSpots('volcanoes').then((v) => [{ value: num(v.spots.length), label: t.terremoti.volcanoes }]).catch(() => [])),
        ],
        text: `${t.terremoti.text} ${t.terremoti.plates}`,
        source: t.terremoti.source(dayMonth(q.newest.slice(0, 10))),
      };
    },
    beats: async (g) => {
      await g.loadQuakes();
      const top = g.strongestQuake!;
      return [
        // The Ring of Fire while the week replays, then the strongest quake.
        { shot: { lon: 160, lat: 8, dist: 3.0 }, drift: 2.6, hold: 3.4 },
        { shot: { lon: top[0], lat: top[1] - 5, dist: 1.3, tilt: 24 }, seconds: 4, drift: 0.8, part: 1 },
      ];
    },
    pin: async (g) => {
      await g.loadQuakes();
      const top = g.strongestQuake!;
      return { lon: top[0], lat: top[1], label: t.terremoti.pin(num(top[3], 1)), sub: t.terremoti.pinSub };
    },
  },
  {
    id: 'ghiaccio',
    credit: ['gamssa', 'nsidc', 'usnic', 'gibs'],
    kind: 'observed',
    mood: 'curious', sound: 'ice',
    look: { sun: 'studio', data: 'ice', clouds: 0.08, dim: 0.5, desat: 0.5, night: 0, atmo: 0.9, spots: 'icebergs' },
    duration: 14, hero: 0, clock: 'data',
    legend: legend(PALETTES.ice, 'ice'),
    narrate: async (g) => {
      const { north } = await stats.arcticIce(g), day = when((await meta(g, 'ice')).dates?.[0]);
      return t.ghiaccio.narrate({ when: day.text, today: day.today, area: num(north / 1e6, 1) });
    },
    detail: async (g) => {
      const { north, south } = await stats.arcticIce(g), m = await meta(g, 'ice');
      return {
        facts: [
          { value: t.ghiaccio.area(num(north / 1e6, 1)), label: t.ghiaccio.arctic(when(m.dates?.[0]).text) },
          { value: t.ghiaccio.area(num(south / 1e6, 1)), label: t.ghiaccio.antarctic },
          ...facts([t.ghiaccio.decline]),
          ...(await seaIceToday().then((s) => [{ value: t.ghiaccio.area(num(s.value, 1)), label: t.ghiaccio.nsidc(dayMonth(s.date), `${signed(s.value - s.normal, 1)} ${t.ghiaccio.millionKm2}`) }]).catch(() => [])),
          ...(await loadSpots('icebergs').then((b) => [{ value: num(b.spots.length), label: t.ghiaccio.icebergs }]).catch(() => [])),
        ],
        text: t.ghiaccio.text,
        source: `${t.ghiaccio.source} · ${dayMonth(m.dates![0])}`,
      };
    },
    beats: async () => [
      { shot: { lon: -30, lat: 74, dist: 2.3 }, seconds: 4.4, drift: 5, hold: 2 },
      { shot: { lon: 10, lat: 66, dist: 3 }, seconds: 3.4, drift: 5, part: 1 },
    ],
  },
  {
    id: 'luci',
    credit: ['blackMarble'],
    kind: 'observed',
    mood: 'open', sound: 'night',
    look: { sun: 'real', clouds: 0.45, night: 0.85, atmo: 1, bloom: 0.9 },
    duration: 11,
    narrate: async () => t.luci.narrate,
    detail: async () => ({ facts: facts(t.luci.facts), text: t.luci.text, source: t.luci.source }),
    beats: async (g) => {
      const n = nightSide(g);
      return [
        { shot: { ...n, dist: 0.8, tilt: 34 }, seconds: 5, drift: 1.4, hold: 0.4 },
        { shot: { lon: n.lon + 7, lat: n.lat + 1, dist: 0.42, tilt: 56, heading: 40 }, seconds: 5, drift: 2, part: 1 },
      ];
    },
  },
  {
    id: 'lassu',
    credit: ['celestrak', 'nasa3d'],
    kind: 'computed',
    mood: 'open', sound: 'station',
    look: { sun: 'real', clouds: 1, night: 1.1, iss: 1, atmo: 1 },
    duration: 27,
    follow: 'iss',
    approach: 'iss',
    telemetry: 'iss',
    narrate: async (g) => {
      const s = g.station;
      if (!s.known) await s.ready;
      if (!s.known) throw new Error('no orbit');
      const alt = s.altKm > 300 ? Math.round(s.altKm) : 415;
      return t.lassu.narrate({ alt: num(alt), speed: num(Math.round(s.speedKmh / 100) * 100 || 27600) });
    },
    arrive: async (g) => {
      const s = g.station;
      const below = placeBelow(await loadCountries().catch(() => null), s.lon, s.lat);
      const light = s.daylight(g.now, (d) => sunDirection(d));
      const known = light && Number.isFinite(light.minutes);
      return t.lassu.arrive({ below, day: known ? light.day : null, minutes: known ? num(Math.round(light.minutes)) : '' });
    },
    detail: async (g) => ({
      facts: [
        { value: `${num(Math.round(g.station.altKm || 415))} ${t.units.km}`, label: t.lassu.alt },
        { value: `${num(Math.round(g.station.speedKmh || 27600))} ${t.units.kmh}`, label: t.lassu.speed },
        ...facts([t.lassu.dawns]),
      ],
      text: t.lassu.text,
      source: t.lassu.source,
    }),
    beats: async (g) => {
      const s = g.station;
      return [
        // The whole planet, the orbit as a thread of light and the station running along it.
        { shot: { lon: s.lon - 12, lat: Math.max(-35, Math.min(35, s.lat * 0.7)), dist: 3.4 }, seconds: 3, hold: 1.6 },
        // Riding along, high up, to see where it is going.
        { shot: { lon: s.lon, lat: s.lat, dist: 0.5, tilt: 30 }, seconds: 4, hold: 2, follow: true, part: 1 },
      ];
    },
  },
  {
    id: 'giorno',
    credit: ['blackMarble', 'celestrak'],
    kind: 'computed',
    mood: 'calm', sound: 'night',
    // 0.8 hours a second: the next twenty-four hours in half a minute.
    look: { sun: 'real', clouds: 1, night: 1.15, iss: 1, atmo: 1, lapse: 0.8 },
    duration: 31, clock: 'lapse',
    narrate: async () => t.giorno.narrate,
    detail: async () => ({ facts: facts(t.giorno.facts), text: t.giorno.text, source: t.giorno.source }),
    beats: async (g) => {
      const s = g.station;
      return [
        { shot: { lon: s.lon + 40, lat: 18, dist: 3.4 }, seconds: 4.5, drift: 0.6, hold: 10 },
        { shot: { lon: s.lon + 58, lat: 26, dist: 2.7 }, seconds: 9, drift: 0.6, part: 1 },
      ];
    },
  },
]);
