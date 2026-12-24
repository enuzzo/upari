import type { Globe } from '../engine/globe';
import { ATLAS, ORIGINS, atlasRise, atlasText, type AtlasId } from '../engine/atlas';
import { BLOCK_BASE, BLOCK_LIFT } from '../engine/blocks';
import { legend as legendOf, titled, type Badge, type Beat, type Chapter, type Legend } from './chapters';
import { PALETTES } from '../engine/palettes';
import { loadSpots } from '../engine/spots';
import { more } from './words';
import { t } from '../i18n';
import { num, dayMonth } from '../i18n/format';

// The second story: the people of the planet since 1960, from the atlas snapshots.

const LOOK = { sun: 'studio' as const, clouds: 0, dim: 0.66, desat: 0.6, night: 0, atmo: 0.8 };
const legend = (id: AtlasId): Legend => ({
  stops: ATLAS[id].palette,
  get left() { return atlasText(id).left; }, get right() { return atlasText(id).right; }, get title() { return atlasText(id).title; },
});
/** The text of a statistic, then the note every World Bank chapter carries. */
const noted = (...text: (string | null | false)[]) => more(`${text[0]} ${t.wdiNote}`, ...text.slice(1));

async function atlas(g: Globe) {
  await g.loadAtlas();
  return g.atlas;
}

const mean = async (g: Globe, id: AtlasId, year: number) => (await atlas(g)).worldMean(id, year) ?? 0;

type World = Awaited<ReturnType<typeof atlas>>;
type Ranked = ReturnType<World['ranked']>[number];
const YEAR_SECONDS = 365.25 * 86400;

/** The height of a raised country's cap, km above the ground, for the labels that sit on it. */
const capKm = (id: AtlasId, v: number) => (BLOCK_BASE + atlasRise(ATLAS[id], v)) * BLOCK_LIFT * 6371;
const people = (a: World, code: string, year: number) => a.value('population', code, year) ?? 0;

/** The countries of at least `minPop` people by a statistic, the highest (or lowest) first:
 *  a statistic per person says little about a few thousand inhabitants. */
function ranked(a: World, id: AtlasId, year: number, highest: boolean, minPop = 1e6): Ranked[] {
  return a.ranked(id, year, highest, 400).filter((c) => people(a, c.code, year) >= minPop);
}

/** The first `n` of a list that stand far enough apart for their names not to cross. */
function apart<T extends { lon: number; lat: number }>(list: T[], n: number, degrees = 9): T[] {
  const kept: T[] = [];
  for (const c of list) {
    if (kept.length < n && kept.every((k) => Math.hypot((k.lon - c.lon) * Math.cos(c.lat * Math.PI / 180), k.lat - c.lat) > degrees)) kept.push(c);
  }
  return kept;
}

const inBox = (west: number, east: number, south: number, north: number) => (c: { lon: number; lat: number }) => c.lon >= west && c.lon <= east && c.lat >= south && c.lat <= north;
/** Africa south of the Sahara, the Gulf, eastern Asia, southern Africa: where the scenes look. */
const SUBSAHARA = inBox(-18, 52, -35, 17), GULF = inBox(44, 60, 20, 32), EAST_ASIA = inBox(98, 146, 18, 46), SOUTHERN_AFRICA = inBox(10, 42, -35, -15);

/** A name and a line on the cap of a raised country. */
const crown = (id: AtlasId, c: { lon: number; lat: number; name: string; value: number }, sub = atlasText(id).format(c.value)): Badge =>
  ({ lon: c.lon, lat: c.lat, altKm: capKm(id, c.value), title: c.name, sub });

/** Births and deaths of a year, country by country: the rate per thousand times the people. */
function vital(a: World, year: number) {
  const list: { code: string; name: string; lon: number; lat: number; births: number; deaths: number }[] = [];
  for (const [code, at] of a.places) {
    const p = people(a, code, year), b = a.value('birth', code, year), d = a.value('death', code, year);
    if (p && b != null && d != null) list.push({ code, name: at.name, lon: at.lon, lat: at.lat, births: p * b / 1000, deaths: p * d / 1000 });
  }
  const births = list.reduce((x, c) => x + c.births, 0), deaths = list.reduce((x, c) => x + c.deaths, 0);
  return { list, births, deaths };
}

/** People without electricity, country by country (the share without it times the people). */
function unlit(a: World, year: number) {
  const list: { code: string; name: string; lon: number; lat: number; n: number }[] = [];
  for (const [code, at] of a.places) {
    const v = a.value('electricity', code, year), p = people(a, code, year);
    if (v != null && p) list.push({ code, name: at.name, lon: at.lon, lat: at.lat, n: p * (1 - v / 100) });
  }
  return list.sort((x, y) => y.n - x.n);
}

/** Seconds between two events that happen `perYear` times a year, with one decimal under ten. */
const every = (perYear: number) => { const sec = YEAR_SECONDS / perYear; return num(sec, sec < 10 ? 1 : 0); };

/** Dams: how many, how many dated, the busiest decade, the water they hold. */
async function dams() {
  const d = (await loadSpots('dams')).data as { list: [number, number, number, number, number][] };
  const decades = new Map<number, number>();
  let km3 = 0, dated = 0;
  for (const [, , year, cap] of d.list) {
    km3 += cap / 1000;
    if (year) { dated++; const k = Math.floor(year / 10) * 10; decades.set(k, (decades.get(k) ?? 0) + 1); }
  }
  const [peakDecade, peakCount] = [...decades.entries()].sort((a, b) => b[1] - a[1])[0];
  return { total: d.list.length, dated, peakDecade, peakCount, km3: Math.round(km3) };
}

/** Organised violence: the last full year, the years before, this year so far. */
async function conflicts() {
  const d = (await loadSpots('conflicts')).data as {
    latest: number; countries: number; years: Record<string, { best: number; low: number; high: number; civilians: number }>;
    recent: { best: number; to: string };
  };
  return { ...d, year: d.years[d.latest] };
}

/** The Earth's surface, millions of km². */
const EARTH_MKM2 = 510.07;

/** The share of the Earth's surface brightly lit at night in each year, computed when the layer was made. */
async function nightFrames(g: Globe) {
  const frames = (await g.layers.get('nightlights')).meta.frames as unknown as { time: string; lit: number }[];
  return frames.map((f) => ({ year: Number(f.time.slice(0, 4)), lit: f.lit }));
}

/** Built-up land in each epoch of GHSL, km², summed at full resolution when the layer was made. */
async function builtArea(g: Globe) {
  const { meta } = await g.layers.get('built');
  const frames = meta.frames as { time: string; km2: number }[];
  const km2 = frames.map((f) => f.km2);
  const years = frames.map((f) => Number(f.time.slice(0, 4)));
  // The latest epoch that is a measurement, not a projection (GHSL projects 2025 and 2030).
  const nowIndex = Math.max(0, years.filter((y) => y <= 2020).length - 1);
  return { km2, years, nowIndex };
}

export const PEOPLE: Chapter[] = titled([
  {
    id: 'popolazione',
    credit: ['wdi', 'naturalEarth', 'blackMarble'],
    kind: 'statistics',
    mood: 'calm', sound: 'city',
    look: { ...LOOK, dim: 0.76, atlas: 'population', dust: 1, years: [1960, 2025], yearSeconds: 10, bloom: 1.2 },
    duration: 13, hero: 0, clock: 'year',
    narrate: async (g) => {
      const a = await atlas(g);
      return t.popolazione.narrate({ then: num(a.total('population', 1960) / 1e9, 1), now: num(a.total('population', 2025) / 1e9, 1) });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const top = a.extreme('population', 2025, true)!;
      const words = t.popolazione;
      return {
        facts: [
          { value: words.billions(num(a.total('population', 2025) / 1e9, 2)), label: words.total },
          { value: words.dot[0], label: words.dot[1] },
          { value: top.name, label: words.largest(atlasText('population').format(top.value)) },
        ],
        text: words.text,
        source: `${atlasText('population').source} · ${words.borders}`,
      };
    },
    beats: async () => [
      { shot: { lon: 56, lat: 20, dist: 2.8 }, seconds: 4, drift: 1.4, hold: 3.6 },
      { shot: { lon: 82, lat: 24, dist: 1.9 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'citta',
    credit: ['ghsl'],
    kind: 'projection',
    mood: 'curious', sound: 'city',
    look: { ...LOOK, data: 'built', dim: 0.74, desat: 0.75, bloom: 1.3 },
    duration: 13, hero: 1, clock: 'data',
    legend: legendOf(PALETTES.built, 'built'),
    narrate: async (g) => {
      const b = await builtArea(g);
      return t.citta.narrate({ then: num(b.km2[0] / 1e3), now: num(b.km2[b.nowIndex] / 1e3), future: num(b.km2.at(-1)! / 1e3) });
    },
    detail: async (g) => {
      const b = await builtArea(g);
      return {
        facts: [
          { value: t.citta.thousand(num(b.km2[0] / 1e3)), label: t.citta.in(b.years[0]) },
          { value: t.citta.thousand(num(b.km2[b.nowIndex] / 1e3)), label: t.citta.in(b.years[b.nowIndex]) },
          { value: t.citta.thousand(num(b.km2.at(-1)! / 1e3)), label: t.citta.projected(b.years.at(-1)!) },
        ],
        text: t.citta.text,
        source: t.citta.source,
      };
    },
    beats: async () => [
      { shot: { lon: 92, lat: 27, dist: 2.0 }, seconds: 4, drift: 1.4, hold: 2 },
      { shot: { lon: 114, lat: 31, dist: 1.2 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'dighe',
    credit: ['gdw'],
    kind: 'inventory',
    mood: 'curious', sound: 'waves',
    look: { ...LOOK, dim: 0.66, desat: 0.7, spots: 'dams', spotReplay: 8, bloom: 1.1 },
    duration: 13, hero: 0, clock: 'replay', replay: [1900, 2022],
    narrate: async () => {
      const d = await dams();
      return t.dighe.narrate({ total: num(d.total), dated: num(d.dated), peak: d.peakDecade });
    },
    detail: async () => {
      const d = await dams();
      return {
        facts: [
          { value: num(d.total), label: t.dighe.total },
          { value: `${d.peakDecade}`, label: t.dighe.peak(num(d.peakCount)) },
          { value: `${num(d.km3)} km³`, label: t.dighe.storage },
        ],
        text: t.dighe.text,
        source: t.dighe.source,
      };
    },
    beats: async () => [
      { shot: { lon: 14, lat: 40, dist: 1.5 }, seconds: 4, drift: 1.4, hold: 2 },
      { shot: { lon: 100, lat: 30, dist: 2.7 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'rotte',
    credit: ['ships'],
    kind: 'observed',
    mood: 'open', sound: 'waves',
    look: { ...LOOK, data: 'ships', dim: 0.8, desat: 0.8, bloom: 0.9 },
    duration: 12,
    legend: legendOf(PALETTES.ships, 'ships'),
    narrate: async () => t.rotte.narrate,
    detail: async () => ({
      facts: t.rotte.facts.map(([value, label]) => ({ value, label })),
      text: t.rotte.text,
      source: t.rotte.source,
    }),
    beats: async () => [
      { shot: { lon: 100, lat: 6, dist: 1.8 }, seconds: 4, drift: 1.4, hold: 0.6 },
      { shot: { lon: 46, lat: 18, dist: 2.3 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'nascite',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'curious', sound: 'city',
    // Every country as tall as its births: a plateau in 1960 that sinks almost everywhere.
    look: { ...LOOK, dim: 0.7, atlas: 'birth', lift: 1, years: [1960, 2024], yearSeconds: 9 },
    duration: 28, hero: 0, clock: 'year', legend: legend('birth'),
    narrate: async (g) => t.nascite.narrate({ then: num(await mean(g, 'birth', 1960)), now: num(await mean(g, 'birth', 2024)) }),
    detail: async (g) => {
      const a = await atlas(g);
      const low = a.extreme('birth', 2024, false)!, top = a.extreme('birth', 2024, true)!;
      return {
        facts: [
          { value: `${num(await mean(g, 'birth', 2024), 1)} ‰`, label: t.nascite.world },
          { value: num(top.value, 1), label: t.nascite.highest(top.name) },
          { value: num(low.value, 1), label: t.nascite.lowest(low.name) },
        ],
        text: noted(t.nascite.text),
        source: atlasText('birth').source,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      // The years run over the whole world first; the names come on the last year.
      const beats: Beat[] = [{ shot: { lon: 24, lat: 4, dist: 3.2 }, drift: 1, hold: 6.4 }];
      const high = apart(ranked(a, 'birth', 2024, true).filter(SUBSAHARA), 3, 10);
      if (high.length >= 2) {
        beats.push({
          shot: { lon: 22, lat: -8, dist: 2.5 }, seconds: 3, drift: 0.8, hold: 2.8,
          say: t.nascite.high({ a: high[0].name, av: num(high[0].value), b: high[1].name, bv: num(high[1].value) }),
          badges: high.map((c) => crown('birth', c)),
        });
      }
      const low = apart(ranked(a, 'birth', 2024, false, 1e7).filter(EAST_ASIA), 2, 6);
      const then = low[0] ? a.value('birth', low[0].code, 1960) : null;
      if (low.length === 2 && then != null) {
        beats.push({
          shot: { lon: 132, lat: 22, dist: 2.5 }, seconds: 3.6, drift: 0.8, hold: 2.8, clear: true,
          say: t.nascite.low({ a: low[0].name, av: num(low[0].value, 1), then: num(then), b: low[1].name, bv: num(low[1].value, 1) }),
          badges: low.map((c) => crown('birth', c)),
        });
      }
      const v = vital(a, 2024);
      beats.push({
        shot: { lon: 60, lat: 14, dist: 3.5 }, seconds: 3.6, drift: 1, clear: true,
        say: t.nascite.end({ millions: num(v.births / 1e6), perSecond: num(v.births / YEAR_SECONDS, 1) }),
      });
      return beats;
    },
  },
  {
    id: 'vita',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'open', sound: 'city',
    // Every country as tall as the life a newborn can expect: the whole world rises, with falls.
    look: { ...LOOK, dim: 0.7, atlas: 'life', lift: 1, years: [1960, 2024], yearSeconds: 9 },
    duration: 30, hero: 0, clock: 'year', legend: legend('life'),
    narrate: async (g) => t.vita.narrate({ then: num(await mean(g, 'life', 1960)), now: num(await mean(g, 'life', 2024)) }),
    detail: async (g) => {
      const a = await atlas(g);
      const top = a.extreme('life', 2024, true)!, low = a.extreme('life', 2024, false)!;
      return {
        facts: [
          { value: t.vita.years(num(await mean(g, 'life', 2024), 1)), label: t.vita.world },
          { value: num(top.value, 1), label: t.vita.highest(top.name) },
          { value: num(low.value, 1), label: t.vita.lowest(low.name) },
        ],
        text: noted(t.vita.text),
        source: atlasText('life').source,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      const beats: Beat[] = [{ shot: { lon: 62, lat: 6, dist: 3.3 }, drift: 1, hold: 6.4 }];
      // Two falls the series records, each in its worst year: the year is found in the data.
      const worst = (code: string, from: number, to: number) => {
        let best: { year: number; value: number } | null = null;
        for (let y = from; y <= to; y++) { const v = a.value('life', code, y); if (v != null && (!best || v < best.value)) best = { year: y, value: v }; }
        const at = a.places.get(code), now = a.value('life', code, 2024);
        return best && at && now != null ? { ...best, name: at.name, lon: at.lon, lat: at.lat, now } : null;
      };
      const khm = worst('KHM', 1970, 1985), rwa = worst('RWA', 1988, 1998);
      if (khm && rwa) {
        beats.push({
          shot: { lon: 70, lat: -6, dist: 3.0 }, seconds: 3, drift: 0.8, hold: 3.2,
          say: t.vita.falls({ a: khm.name, ay: khm.year, av: num(khm.value), b: rwa.name, by: rwa.year, bv: num(rwa.value) }),
          badges: [khm, rwa].map((c) => ({ lon: c.lon, lat: c.lat, altKm: capKm('life', c.now), title: c.name, sub: t.vita.fell(c.year, num(c.value), num(c.now)) })),
        });
      }
      // Where a life grew shorter between 1990 and 2002; the two deepest falls in southern Africa.
      const shorter = [...a.places.keys()].map((code) => ({ code, at: a.places.get(code)!, v0: a.value('life', code, 1990), v1: a.value('life', code, 2002), v2: a.value('life', code, 2024) }))
        .filter((c): c is typeof c & { v0: number; v1: number; v2: number } => c.v0 != null && c.v1 != null && c.v2 != null && c.v1 < c.v0 && a.slots.has(c.code));
      const south = shorter.filter((c) => SOUTHERN_AFRICA(c.at)).sort((x, y) => (x.v1 - x.v0) - (y.v1 - y.v0)).slice(0, 2);
      if (south.length === 2) {
        const [x, y] = south;
        beats.push({
          shot: { lon: 30, lat: -30, dist: 2.4 }, seconds: 3.6, drift: 0.7, hold: 3.2, clear: true,
          say: t.vita.aids({ count: shorter.length, a: x.at.name, a0: num(x.v0), a1: num(x.v1), a2: num(x.v2), b: y.at.name, b0: num(y.v0), b1: num(y.v1), b2: num(y.v2) }),
          badges: south.map((c) => ({ lon: c.at.lon, lat: c.at.lat, altKm: capKm('life', c.v2), title: c.at.name, sub: t.vita.years(num(c.v2)) })),
        });
      }
      const top = ranked(a, 'life', 2024, true)[0], bottom = ranked(a, 'life', 2024, false)[0];
      beats.push({
        shot: { lon: 62, lat: 12, dist: 3.8 }, seconds: 3.6, drift: 1, clear: true,
        say: t.vita.span({ top: top.name, tv: num(top.value), bottom: bottom.name, bv: num(bottom.value), gap: num(top.value - bottom.value) }),
        badges: [top, bottom].map((c) => crown('life', c, t.vita.years(num(c.value)))),
      });
      return beats;
    },
  },
  {
    id: 'bambini',
    credit: ['wdi', 'naturalEarth'],
    kind: 'estimate',
    mood: 'grave', sound: 'city',
    // Every country as tall as the children who do not reach five. From 1990: before, many
    // countries have no estimate, and a country without one would lie flat as if no child died.
    look: { ...LOOK, dim: 0.7, atlas: 'under5', lift: 1, years: [1990, 2024], yearSeconds: 8 },
    duration: 28, impact: 'soft', hero: 1, clock: 'year', legend: legend('under5'),
    narrate: async (g) => {
      const a = await atlas(g);
      return t.bambini.narrate({ then: num(a.count('under5', 1990, (v) => v > 100)), now: num(a.count('under5', 2024, (v) => v > 100)) });
    },
    detail: async (g) => {
      const a = await atlas(g);
      return {
        facts: [
          { value: num(a.count('under5', 1960, (v) => v >= 250)), label: t.bambini.then },
          { value: num(a.count('under5', 2024, (v) => v >= 100)), label: t.bambini.now },
          { value: t.bambini.goal[0], label: t.bambini.goal[1] },
        ],
        text: noted(t.bambini.text),
        source: atlasText('under5').source,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      const beats: Beat[] = [{ shot: { lon: 30, lat: -4, dist: 3.2 }, drift: 0.9, hold: 5.6 }];
      // The longest descents since 1990, among countries with both years.
      const fallen = ranked(a, 'under5', 2024, true).map((c) => ({ ...c, then: a.value('under5', c.code, 1990) }))
        .filter((c): c is typeof c & { then: number } => c.then != null).sort((x, y) => (y.then - y.value) - (x.then - x.value));
      const falls = apart(fallen, 2, 12);
      if (falls.length === 2) {
        const [x, y] = falls;
        beats.push({
          shot: { lon: (x.lon + y.lon) / 2 + 4, lat: (x.lat + y.lat) / 2 - 12, dist: 2.7 }, seconds: 3, drift: 0.8, hold: 2.8,
          say: t.bambini.falls({ a: x.name, a0: num(x.then), a1: num(x.value), b: y.name, b0: num(y.then), b1: num(y.value) }),
          badges: falls.map((c) => crown('under5', c, t.bambini.badge(num(c.then), num(c.value)))),
        });
      }
      const high = apart(ranked(a, 'under5', 2024, true), 3, 10);
      beats.push({
        shot: { lon: high[0].lon + 6, lat: high[0].lat - 14, dist: 2.5 }, seconds: 3.6, drift: 0.8, hold: 2.8, clear: true,
        say: t.bambini.high({ a: high[0].name, av: num(high[0].value), b: high[1].name, bv: num(high[1].value) }),
        badges: high.map((c) => crown('under5', c)),
      });
      beats.push({
        shot: { lon: 40, lat: 6, dist: 3.5 }, seconds: 3.6, drift: 1, clear: true,
        say: t.bambini.above(num(a.count('under5', 2024, (v) => v > 25))),
      });
      return beats;
    },
  },
  {
    id: 'saldo',
    credit: ['wdi', 'naturalEarth', 'blackMarble'],
    kind: 'computed',
    mood: 'calm', sound: 'night',
    // No coloured countries: the births and the deaths themselves, at the pace of the latest
    // year, over the faint dust of everyone alive. The clock counts them while the chapter plays.
    look: { ...LOOK, dim: 0.93, desat: 0.9, dust: 0.3, pulse: 1, year: 2024, bloom: 1.5 },
    duration: 29, impact: 'soft', hero: 0, clock: 'pulse',
    narrate: async (g) => {
      const v = vital(await atlas(g), 2024);
      return t.saldo.narrate({ b: num(v.births / YEAR_SECONDS, 1), d: num(v.deaths / YEAR_SECONDS, 1) });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const v = vital(a, 2024);
      return {
        facts: [
          { value: num(v.births / YEAR_SECONDS, 1), label: t.saldo.birthsPerSecond },
          { value: num(v.deaths / YEAR_SECONDS, 1), label: t.saldo.deathsPerSecond },
          { value: `+${num(Math.round((v.births - v.deaths) / 365.25 / 1000) * 1000)}`, label: t.saldo.perDay },
          { value: num(v.list.filter((c) => c.deaths > c.births && a.slots.has(c.code)).length), label: t.saldo.now },
        ],
        text: more(t.saldo.text, t.saldo.end(num((v.births - v.deaths) / YEAR_SECONDS, 1))),
        source: `${atlasText('birth').source} · ${atlasText('death').source}`,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      const v = vital(a, 2024);
      const beats: Beat[] = [{ shot: { lon: 48, lat: 14, dist: 3.3 }, drift: 0.9, hold: 5.2 }];
      // Where most children are born: the first two countries far enough apart to be named.
      const busy = apart([...v.list].sort((x, y) => y.births - x.births), 2, 40);
      if (busy.length === 2) {
        const [x, y] = busy;
        beats.push({
          shot: { lon: (x.lon + y.lon) / 2, lat: 12, dist: 3.0 }, seconds: 3, drift: 0.8, hold: 3.2,
          say: t.saldo.pace({ a: x.name, as: every(x.births), b: y.name, bs: every(y.births) }),
          badges: busy.map((c) => ({ lon: c.lon, lat: c.lat, altKm: 0, title: c.name, sub: t.saldo.every(every(c.births)) })),
        });
      }
      // Where more die than are born: the country that loses the most people that way.
      const shrinking = v.list.filter((c) => c.deaths > c.births && a.slots.has(c.code)).sort((x, y) => (y.deaths - y.births) - (x.deaths - x.births));
      if (shrinking.length) {
        const c = shrinking[0];
        beats.push({
          shot: { lon: c.lon + 8, lat: c.lat - 6, dist: 2.7 }, seconds: 3.6, drift: 0.8, hold: 3.2, clear: true,
          say: t.saldo.cold({ count: shrinking.length, a: c.name, ab: every(c.births), ad: every(c.deaths) }),
        });
      }
      return beats;
    },
  },
  {
    id: 'luce',
    credit: ['wdi', 'naturalEarth', 'blackMarble'],
    kind: 'statistics',
    mood: 'calm', sound: 'night',
    // No coloured countries: people. Every point of light is a quarter of a million people; the
    // lit ones have electricity that year, the faint ones do not.
    look: { ...LOOK, dim: 0.93, desat: 0.9, dust: 0.8, dustShare: 'electricity', dustRest: 0.6, years: [2000, 2024], yearSeconds: 7, bloom: 0.85 },
    duration: 32, impact: 'soft', hero: 0, clock: 'year',
    narrate: async (g) => {
      const a = await atlas(g);
      return t.luce.narrate({ then: num(await mean(g, 'electricity', 2000)), now: num(await mean(g, 'electricity', 2024)), without: num(unlit(a, 2024).reduce((x, c) => x + c.n, 0) / 1e6) });
    },
    detail: async (g) => {
      const ranked = unlit(await atlas(g), 2024);
      return {
        facts: [
          { value: `${num(await mean(g, 'electricity', 2024))}%`, label: t.luce.world },
          { value: t.luce.millions(num(ranked[0].n / 1e6)), label: t.luce.first(ranked[0].name) },
          { value: t.luce.millions(num(ranked[1].n / 1e6)), label: t.luce.second(ranked[1].name) },
        ],
        text: noted(t.luce.text, t.luce.dots),
        source: atlasText('electricity').source,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      const then = unlit(a, 2000), now = unlit(a, 2024);
      const beats: Beat[] = [{ shot: { lon: 52, lat: 12, dist: 3.2 }, drift: 0.9, hold: 5.2 }];
      // Where most people came out of the dark between the two years.
      const gained = then.map((c) => ({ ...c, after: now.find((n) => n.code === c.code)?.n })).filter((c): c is typeof c & { after: number } => c.after != null)
        .sort((x, y) => (y.n - y.after) - (x.n - x.after))[0];
      if (gained) {
        beats.push({
          shot: { lon: gained.lon + 4, lat: gained.lat - 2, dist: 2.5 }, seconds: 3, drift: 0.8, hold: 2.4,
          say: t.luce.lit({ a: gained.name, then: num(gained.n / 1e6), now: num(gained.after / 1e6, gained.after < 1e7 ? 1 : 0) }),
        });
      }
      const dark = apart(now, 3, 9);
      beats.push({
        shot: { lon: 22, lat: 0, dist: 2.6 }, seconds: 3.6, drift: 0.8, hold: 3.2, clear: true,
        say: t.luce.dark({ a: dark[0].name, an: num(dark[0].n / 1e6), b: dark[1].name, bn: num(dark[1].n / 1e6), c: dark[2].name, cn: num(dark[2].n / 1e6) }),
        badges: dark.map((c) => ({ lon: c.lon, lat: c.lat, altKm: 0, title: c.name, sub: t.luce.badge(num(c.n / 1e6)) })),
      });
      return beats;
    },
  },
  {
    id: 'accendersi',
    credit: ['nightlights'],
    kind: 'observed',
    mood: 'calm', sound: 'night',
    look: { ...LOOK, data: 'nightlights', dim: 0.9, desat: 0.85, atmo: 0.6, bloom: 1.4 },
    duration: 13, hero: 2, clock: 'data',
    legend: legendOf(PALETTES.nightlights, 'nightlights'),
    narrate: async (g) => {
      const f = await nightFrames(g);
      return t.accendersi.narrate({ from: f[0].year, to: f.at(-1)!.year, then: num(f[0].lit * EARTH_MKM2, 1), now: num(f.at(-1)!.lit * EARTH_MKM2, 1) });
    },
    detail: async (g) => {
      const f = await nightFrames(g);
      return {
        facts: [
          { value: t.accendersi.million(num(f[0].lit * EARTH_MKM2, 1)), label: t.accendersi.lit(f[0].year) },
          { value: t.accendersi.million(num(f.at(-1)!.lit * EARTH_MKM2, 1)), label: t.accendersi.lit(f.at(-1)!.year) },
          { value: `×${num(f.at(-1)!.lit / f[0].lit, 1)}`, label: t.accendersi.growth },
        ],
        text: t.accendersi.text,
        source: t.accendersi.source,
      };
    },
    beats: async () => [{ shot: { lon: 78, lat: 24, dist: 2.6 }, drift: 0.9, hold: 4 }, { shot: { lon: 10, lat: 10, dist: 2.8 }, seconds: 3.6, drift: 0.8 }],
  },
  {
    id: 'fumo',
    credit: ['odiac'],
    kind: 'estimate',
    mood: 'grave', sound: 'city',
    look: { ...LOOK, data: 'odiac', dim: 0.85, desat: 0.85, atmo: 0.6, bloom: 1.3 },
    duration: 12, hero: 0,
    legend: legendOf(PALETTES.odiac, 'odiac'),
    narrate: async (g) => {
      const m = (await g.layers.get('odiac')).meta as unknown as { totalGt: number };
      return t.fumo.narrate(num(m.totalGt, 0));
    },
    detail: async (g) => {
      const m = (await g.layers.get('odiac')).meta as unknown as { totalGt: number };
      return {
        facts: [{ value: `${num(m.totalGt, 1)} Gt`, label: t.fumo.total }, ...t.fumo.facts.map(([value, label]) => ({ value, label }))],
        text: t.fumo.text,
        source: t.fumo.source,
      };
    },
    beats: async () => [{ shot: { lon: 112, lat: 30, dist: 2.6 }, drift: 1.2, hold: 4 }, { shot: { lon: 0, lat: 45, dist: 2.7 }, seconds: 3.6, drift: 1 }],
  },
  {
    id: 'impronta',
    credit: ['wdi', 'naturalEarth'],
    kind: 'estimate',
    mood: 'grave', sound: 'city',
    // Every country as tall as the carbon dioxide of one of its people in a year.
    look: { ...LOOK, dim: 0.7, atlas: 'co2', lift: 1, years: [1970, 2024], yearSeconds: 8 },
    duration: 31, hero: 0, clock: 'year', legend: legend('co2'),
    narrate: async (g) => t.impronta.narrate({ then: num(await mean(g, 'co2', 1970), 1), now: num(await mean(g, 'co2', 2024), 1) }),
    detail: async (g) => {
      const a = await atlas(g);
      const low = a.count('co2', 2024, (v) => v < 1);
      const us0 = a.value('co2', 'USA', 1970), us1 = a.value('co2', 'USA', 2024);
      return {
        facts: [
          { value: `${num(await mean(g, 'co2', 2024), 1)} t`, label: t.impronta.world },
          { value: num(a.count('co2', 2024, (v) => v > 10)), label: t.impronta.high },
          { value: num(low), label: t.impronta.low },
        ],
        text: noted(t.impronta.text, us0 != null && us1 != null && t.impronta.west({ a: a.places.get('USA')!.name, then: num(us0, 1), now: num(us1, 1) })),
        source: atlasText('co2').source,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      const beats: Beat[] = [{ shot: { lon: 44, lat: 16, dist: 3.3 }, drift: 0.9, hold: 5.6 }];
      const at = (code: string) => {
        const p = a.places.get(code), v0 = a.value('co2', code, 1970), v1 = a.value('co2', code, 2024);
        return p && v0 != null && v1 != null ? { name: p.name, lon: p.lon, lat: p.lat, then: v0, value: v1 } : null;
      };
      const gulf = apart(ranked(a, 'co2', 2024, true).filter(GULF), 2, 2);
      if (gulf.length === 2) {
        beats.push({
          shot: { lon: 58, lat: 14, dist: 2.3 }, seconds: 3, drift: 0.7, hold: 2.4,
          say: t.impronta.gulf({ a: gulf[0].name, av: num(gulf[0].value), b: gulf[1].name, bv: num(gulf[1].value) }),
          badges: gulf.map((c) => crown('co2', c)),
        });
      }
      const chn = at('CHN'), ind = at('IND');
      if (chn && ind) {
        beats.push({
          shot: { lon: 96, lat: 12, dist: 2.6 }, seconds: 3.6, drift: 0.8, hold: 2.8, clear: true,
          say: t.impronta.east({ a: chn.name, a0: num(chn.then, 1), a1: num(chn.value, 1), b: ind.name, b0: num(ind.then, 1), b1: num(ind.value, 1) }),
          badges: [crown('co2', chn), crown('co2', ind)],
        });
      }
      const low = ranked(a, 'co2', 2024, false, 2e7).filter(SUBSAHARA)[0];
      if (low) {
        beats.push({
          shot: { lon: 24, lat: -6, dist: 2.8 }, seconds: 3.6, drift: 0.8, clear: true,
          say: t.impronta.little({ a: low.name, av: num(low.value, 2), count: num(a.count('co2', 2024, (v) => v < 1)) }),
          badges: [crown('co2', low)],
        });
      }
      return beats;
    },
  },
  {
    id: 'esilio',
    credit: ['unhcr', 'wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'grave', sound: 'wind',
    // Every country as tall as the share of its people who live as refugees elsewhere: almost
    // all the world lies flat, and a few towers stand.
    look: { ...LOOK, dim: 0.7, atlas: 'refugees', lift: 1, year: 2024 },
    duration: 32, impact: 'none', legend: legend('refugees'),
    narrate: async (g) => {
      const top = ranked(await atlas(g), 'refugees', 2024, true)[0];
      return t.esilio.narrate({ top: top.name, per: num(top.value) });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const top = a.extreme('refugees', 2024, true)!;
      return {
        facts: [
          { value: num(top.value), label: t.esilio.top(top.name) },
          { value: num(a.count('refugees', 2024, (v) => v >= 10)), label: t.esilio.many },
        ],
        text: noted(t.esilio.text),
        source: atlasText('refugees').source,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      // The refugees of a country: the figure per thousand times the people who stayed.
      const millions = (c: Ranked) => { const n = c.value * people(a, c.code, 2024) / 1e9; return num(n, n < 10 ? 1 : 0); };
      const crownOf = (c: Ranked) => crown('refugees', c, t.esilio.badge(num(c.value), millions(c)));
      const beats: Beat[] = [{ shot: { lon: 30, lat: 14, dist: 3.4 }, drift: 0.9, hold: 3.6 }];
      // The towers, the tallest first; two that stand close share a shot.
      const towers = ranked(a, 'refugees', 2024, true).slice(0, 6);
      const seen = new Set<string>();
      for (const c of towers) {
        if (seen.has(c.code) || beats.length > 2) continue;
        const near = towers.find((o) => o !== c && !seen.has(o.code) && Math.hypot(o.lon - c.lon, o.lat - c.lat) < 26 && Math.hypot(o.lon - c.lon, o.lat - c.lat) > 5);
        seen.add(c.code);
        if (near) seen.add(near.code);
        const lon = near ? (c.lon + near.lon) / 2 : c.lon, lat = near ? (c.lat + near.lat) / 2 : c.lat;
        beats.push({
          shot: { lon: lon + 6, lat: lat - 13, dist: 2.5 }, seconds: 3.2, drift: 0.7, hold: 2.2, clear: true,
          say: near
            ? t.esilio.pair({ a: c.name, av: num(c.value), an: millions(c), b: near.name, bv: num(near.value), bn: millions(near) })
            : t.esilio.one({ a: c.name, av: num(c.value), an: millions(c) }),
          badges: (near ? [c, near] : [c]).map(crownOf),
        });
      }
      beats.push({ shot: { lon: 30, lat: 20, dist: 3.6 }, seconds: 3.6, drift: 1, clear: true, say: t.esilio.end });
      return beats;
    },
  },
  {
    id: 'fuga',
    credit: ['unhcr', 'naturalEarth'],
    kind: 'statistics',
    mood: 'grave', sound: 'wind',
    look: { ...LOOK, dim: 0.72, migration: 1, years: [2011, 2024], yearSeconds: 10, bloom: 1.3 },
    duration: 13, impact: 'none', clock: 'year',
    legend: legendOf([[0, '#5af2e6'], [0.34, '#5af2e6'], [0.35, '#ff8ccc'], [0.66, '#ff8ccc'], [0.67, '#ffc059'], [1, '#ffc059']], 'asylum'),
    narrate: async (g) => {
      const syr = (await atlas(g)).asylumPeak('SYR');
      return t.fuga.narrate({ year: syr.year, total: num(syr.total) });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const peaks = Object.keys(ORIGINS).map((o) => ({ o, ...a.asylumPeak(o) }));
      return {
        facts: peaks.map((p) => ({ value: num(p.total), label: t.fuga.peak(ORIGINS[p.o].name, p.year) })),
        text: t.fuga.text,
        source: t.fuga.source,
      };
    },
    beats: async () => [{ shot: { lon: 32, lat: 42, dist: 2.4 }, drift: 0.5 }],
  },
  {
    id: 'rotte_asilo',
    credit: ['unhcr', 'wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'grave', sound: 'wind',
    look: { ...LOOK, dim: 0.74, migrationAll: 1, years: [2000, 2024], yearSeconds: 9, bloom: 1.3 },
    duration: 13, impact: 'none', clock: 'year',
    narrate: async (g) => {
      const top = (await atlas(g)).allRelations.map((r) => ({ r, v: r.values[2024 - 1960] ?? 0 })).sort((a, b) => b.v - a.v)[0];
      const a = await atlas(g);
      return t.rotte_asilo.narrate({ from: a.places.get(top.r.origin)?.name ?? top.r.origin, to: a.places.get(top.r.destination)?.name ?? top.r.destination, n: num(top.v) });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const y = 2024 - a.years[0];
      const live = a.allRelations.filter((r) => r.values[y]);
      return {
        facts: [
          { value: num(a.allRelations.length), label: t.rotte_asilo.routes },
          { value: num(live.reduce((s, r) => s + (r.values[y] ?? 0), 0)), label: t.rotte_asilo.sum },
        ],
        text: t.rotte_asilo.text,
        source: t.rotte_asilo.source,
      };
    },
    beats: async () => [{ shot: { lon: 25, lat: 30, dist: 2.9 }, drift: 0.6 }],
  },
  {
    id: 'guerre',
    credit: ['ucdp'],
    kind: 'estimate',
    // No sound and no music swell: the dots are people killed.
    mood: 'grave',
    look: { ...LOOK, dim: 0.62, desat: 0.85, spots: 'conflicts', spotReplay: 8, bloom: 0.8 },
    // The places first, one by one; the count of the years when they have all been seen.
    duration: 25, impact: 'none', chart: 'conflicts', chartAfter: 20,
    narrate: async () => {
      const c = await conflicts();
      return t.guerre.narrate({ year: c.latest, deaths: num(Math.round(c.year.best / 1000) * 1000), countries: c.countries });
    },
    detail: async () => {
      const c = await conflicts();
      return {
        facts: [
          { value: num(c.year.best), label: t.guerre.deaths(c.latest) },
          { value: `${num(c.year.low)} – ${num(c.year.high)}`, label: t.guerre.range },
          { value: num(c.year.civilians), label: t.guerre.civilians },
          { value: num(c.recent.best), label: t.guerre.recent(dayMonth(c.recent.to)) },
        ],
        text: t.guerre.text,
        source: t.guerre.source,
      };
    },
    beats: async () => [
      { shot: { lon: 32, lat: 26, dist: 2.5 }, drift: 0.6, hold: 3 },
      { shot: { lon: 24, lat: 10, dist: 1.6 }, seconds: 5.5, drift: 0.5, hold: 0.6 },
      { shot: { lon: 34, lat: 20, dist: 3.4 }, seconds: 4.5, drift: 0.5, frameShift: 0.1 },
    ],
  },
]);
