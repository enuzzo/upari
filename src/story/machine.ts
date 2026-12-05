import type { Globe } from '../engine/globe';
import { ATLAS, atlasText, type AtlasId } from '../engine/atlas';
import { titled, type Chapter, type Legend } from './chapters';
import { FUEL_COLORS, loadSpots } from '../engine/spots';
import { countryName } from '../i18n/regions';
import { t } from '../i18n';
import { num, dayMonth, monthYear } from '../i18n/format';

// The fifth story: the machine the planet's people have built on it, and what it runs on.
// Power plants, air routes, the network and those who knock on its doors, and the numbers
// that money leaves behind: wealth, prices, poverty.

const LOOK = { sun: 'studio' as const, clouds: 0, dim: 0.66, desat: 0.6, night: 0, atmo: 0.8 };
const legend = (id: AtlasId): Legend => ({
  stops: ATLAS[id].palette,
  get left() { return atlasText(id).left; }, get right() { return atlasText(id).right; }, get title() { return atlasText(id).title; },
});
const noted = (text: string) => `${text} ${t.wdiNote}`;

async function atlas(g: Globe) {
  await g.loadAtlas();
  return g.atlas;
}

interface PlantsFile {
  fuels: string[]; gw: number[]; count: number[]; total: number; released: string;
  list: [number, number, number, number][]; named: [number, string, string][];
}

/** The census of power plants: how many, how much they can make, how much of it by burning. */
async function plants() {
  const d = (await loadSpots('plants')).data as PlantsFile;
  const gw = d.gw.reduce((a, b) => a + b, 0);
  // Coal, gas and oil are the first three fuels of the file.
  const fossil = (d.gw[0] + d.gw[1] + d.gw[2]) / gw;
  let top = 0;
  d.list.forEach((p, i) => { if (p[2] > d.list[top][2]) top = i; });
  const name = d.named.find((n) => n[0] === top);
  return { d, gw, fossil, largest: { mw: d.list[top][2], name: name?.[1] ?? '', country: name ? countryName(name[2], name[2]) : '' } };
}

interface ScansFile {
  date: string; day: { records: number; sources: number; sensors: number }; asked: number; sources: number; countries: number;
  top: [string, number][]; list: [number, number, number, number, string, string][];
}

async function scans() {
  const d = (await loadSpots('scans')).data as ScansFile;
  const names = new Intl.DisplayNames([t.lang.locale], { type: 'region' });
  const place = (cc: string) => { try { return names.of(cc) ?? cc; } catch { return cc; } };
  return { d, top: d.top.slice(0, 3).map(([cc, n]) => ({ name: place(cc), share: n / d.sources })) };
}

/** The fuels of the census as a legend of kinds. */
const fuelLegend: Legend = {
  stops: [], get left() { return ''; }, get right() { return ''; }, get title() { return t.keys.fuels; },
  classes: () => FUEL_COLORS.map((c, i) => [c, t.spots.fuels[i]] as [string, string]),
};

export const MACHINE: Chapter[] = titled([
  {
    id: 'centrali',
    credit: ['wri'],
    kind: 'inventory',
    mood: 'curious', sound: 'city',
    look: { sun: 'studio', clouds: 0, dim: 0.76, desat: 0.75, night: 0, atmo: 0.7, spots: 'plants', spotReplay: 18, bloom: 1.15 },
    duration: 27,
    legend: fuelLegend,
    narrate: async () => {
      const p = await plants();
      return t.centrali.narrate({ total: num(p.d.total), gw: num(p.gw), fossil: num(p.fossil * 100) });
    },
    detail: async () => {
      const p = await plants();
      return {
        facts: [
          { value: num(p.d.total), label: t.centrali.total },
          { value: `${num(p.gw)} GW`, label: t.centrali.capacity },
          { value: `${num(p.fossil * 100)}%`, label: t.centrali.fossil },
          { value: `${num(p.largest.mw)} MW`, label: t.centrali.largest(p.largest.name, p.largest.country) },
        ],
        text: t.centrali.text,
        source: t.centrali.source(monthYear(p.d.released)),
      };
    },
    beats: async () => [
      // Coal first, where most of it burns; then gas and the atom over Europe and America.
      { shot: { lon: 104, lat: 28, dist: 3.0 }, drift: 1.2, hold: 9 },
      { shot: { lon: 8, lat: 42, dist: 2.9 }, seconds: 6, drift: 1.4 },
    ],
  },
  {
    id: 'rotteaeree',
    credit: ['openflights'],
    kind: 'inventory',
    mood: 'open', sound: 'sky',
    look: { sun: 'real', clouds: 0.2, night: 1, dim: 0.55, desat: 0.45, airways: 1, airReplay: 15, bloom: 0.9 },
    duration: 25,
    narrate: async (g) => {
      await g.loadAir();
      const a = g.airways!;
      return t.rotteaeree.narrate({ routes: num(a.count), airports: num(a.airports.length), month: monthYear(`${a.asOf}-01`) });
    },
    detail: async (g) => {
      await g.loadAir();
      const a = g.airways!;
      const hub = a.airports.reduce((x, y) => (y.routes > x.routes ? y : x));
      return {
        facts: [
          { value: num(a.count), label: t.rotteaeree.routes },
          { value: num(a.airports.length), label: t.rotteaeree.airports },
          { value: hub.city, label: t.rotteaeree.hub(num(hub.routes)) },
          { value: `${num(a.longest.km)} ${t.units.km}`, label: t.rotteaeree.longest(a.longest.a.city, a.longest.b.city) },
        ],
        text: t.rotteaeree.text,
        source: t.rotteaeree.source(monthYear(`${a.asOf}-01`)),
      };
    },
    beats: async () => [
      { shot: { lon: 12, lat: 44, dist: 3.15 }, drift: 0.9, hold: 8 },
      { shot: { lon: -38, lat: 40, dist: 3.7 }, seconds: 7, drift: 1.3 },
    ],
  },
  {
    id: 'rete',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'curious', sound: 'city',
    look: { ...LOOK, atlas: 'internet', years: [2000, 2024], yearSeconds: 18 },
    duration: 23, clock: 'year', legend: legend('internet'),
    narrate: async (g) => {
      const a = await atlas(g);
      const then = a.worldValue('internet', 2005)!, now = a.worldValue('internet', 2025)!;
      return t.rete.narrate({ then: num(then.value, 1), now: num(now.value, 1), year: now.year, below: num(a.count('internet', 2024, (v) => v < 50)) });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const now = a.worldValue('internet', 2025)!, sims = a.worldValue('mobile', 2025);
      return {
        facts: [
          { value: `${num(now.value, 1)}%`, label: t.rete.world(now.year) },
          { value: num(a.count('internet', 2024, (v) => v >= 90)), label: t.rete.high },
          { value: num(a.count('internet', 2024, (v) => v < 50)), label: t.rete.low },
          ...(sims ? [{ value: num(sims.value), label: t.rete.mobile(sims.year) }] : []),
        ],
        text: noted(t.rete.text),
        source: atlasText('internet').source,
      };
    },
    beats: async () => [{ shot: { lon: 32, lat: 14, dist: 3.2 }, drift: 0.9 }],
  },
  {
    id: 'sonde',
    credit: ['dshield', 'dbip'],
    kind: 'observed',
    mood: 'grave', sound: 'station',
    look: { style: 'blueprint', sun: 'studio', clouds: 0, night: 0, stars: 0.8, atmo: 0.5, spots: 'scans', spotReplay: 11, bloom: 1.35 },
    duration: 26,
    narrate: async () => {
      const s = await scans();
      return t.sonde.narrate({
        day: dayMonth(s.d.date), records: num(s.d.day.records / 1e6), sources: num(s.d.day.sources), shown: num(s.d.sources),
      });
    },
    detail: async () => {
      const s = await scans();
      return {
        facts: [
          { value: t.sonde.millions(num(s.d.day.records / 1e6, 1)), label: t.sonde.records(dayMonth(s.d.date)) },
          { value: num(s.d.day.sources), label: t.sonde.sources },
          { value: num(s.d.list.length), label: t.sonde.cities(num(s.d.countries)) },
          { value: s.top.map((c) => c.name).join(' · '), label: t.sonde.top(num(s.top.reduce((a, c) => a + c.share, 0) * 100)) },
        ],
        text: t.sonde.text,
        source: t.sonde.source(dayMonth(s.d.date)),
      };
    },
    beats: async () => [
      { shot: { lon: -30, lat: 36, dist: 3.4 }, drift: 1.6, hold: 9 },
      { shot: { lon: 96, lat: 30, dist: 3.0 }, seconds: 7, drift: 1.1 },
    ],
  },
  {
    id: 'ricchezza',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'open', sound: 'city',
    look: { ...LOOK, dim: 0.7, atlas: 'gdp', lift: 1, years: [1990, 2025], yearSeconds: 18 },
    duration: 25, clock: 'year', legend: legend('gdp'),
    narrate: async (g) => {
      const a = await atlas(g);
      const then = a.worldValue('gdp', 1990)!, now = a.worldValue('gdp', 2025)!;
      return t.ricchezza.narrate({ then: num(Math.round(then.value / 100) * 100), now: num(Math.round(now.value / 100) * 100), year: now.year });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const now = a.worldValue('gdp', 2025)!;
      const top = a.extreme('gdp', now.year, true)!, bottom = a.extreme('gdp', now.year, false)!;
      return {
        facts: [
          { value: atlasText('gdp').format(now.value), label: t.ricchezza.world(now.year) },
          { value: top.name, label: t.ricchezza.highest(atlasText('gdp').format(top.value)) },
          { value: bottom.name, label: t.ricchezza.lowest(atlasText('gdp').format(bottom.value)) },
          { value: `${num(top.value / bottom.value)} : 1`, label: t.ricchezza.ratio },
        ],
        text: noted(t.ricchezza.text),
        source: atlasText('gdp').source,
      };
    },
    beats: async () => [
      { shot: { lon: 18, lat: 26, dist: 3.1 }, drift: 1.5, hold: 12 },
      { shot: { lon: 100, lat: 20, dist: 3.1 }, seconds: 7, drift: 1.2 },
    ],
  },
  {
    id: 'prezzi',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'grave', sound: 'city',
    look: { ...LOOK, atlas: 'inflation', years: [2019, 2025], yearSeconds: 16 },
    duration: 23, clock: 'year', legend: legend('inflation'),
    narrate: async (g) => {
      const a = await atlas(g);
      const now = a.worldValue('inflation', 2025)!;
      // The year the world's median was highest since 2019.
      let peak = now;
      for (let y = 2019; y <= now.year; y++) { const v = a.worldValue('inflation', y); if (v && v.year === y && v.value > peak.value) peak = v; }
      return t.prezzi.narrate({ before: num(a.worldValue('inflation', 2019)!.value, 1), peak: num(peak.value, 1), peakYear: peak.year, now: num(now.value, 1), year: now.year });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const now = a.worldValue('inflation', 2025)!;
      const top = a.extreme('inflation', now.year, true)!;
      return {
        facts: [
          { value: `${num(now.value, 1)}%`, label: t.prezzi.world(now.year) },
          { value: num(a.count('inflation', now.year, (v) => v >= 10)), label: t.prezzi.high(now.year) },
          { value: num(a.count('inflation', now.year, (v) => v < 0)), label: t.prezzi.falling },
          { value: top.name, label: t.prezzi.highest(atlasText('inflation').format(top.value)) },
        ],
        text: noted(t.prezzi.text),
        source: atlasText('inflation').source,
      };
    },
    beats: async () => [{ shot: { lon: 24, lat: 22, dist: 3.3 }, drift: 0.9 }],
  },
  {
    id: 'poverta',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'calm', sound: 'wind',
    look: { ...LOOK, atlas: 'poverty', year: 2024 },
    duration: 23, legend: legend('poverty'),
    narrate: async (g) => {
      const a = await atlas(g);
      const then = a.worldValue('poverty', 1981)!, now = a.worldValue('poverty', 2025)!;
      return t.poverta.narrate({ then: num(then.value), thenYear: then.year, now: num(now.value), year: now.year });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const then = a.worldValue('poverty', 1981)!, now = a.worldValue('poverty', 2025)!;
      const top = a.extreme('poverty', 2024, true)!;
      const seen = a.measured('poverty', top.code, 2024);
      return {
        facts: [
          { value: `${num(now.value, 1)}%`, label: t.poverta.world(now.year) },
          { value: `${num(then.value, 1)}%`, label: t.poverta.world(then.year) },
          { value: top.name, label: t.poverta.highest(atlasText('poverty').format(top.value), seen?.year ?? 2024) },
        ],
        text: noted(t.poverta.text),
        source: atlasText('poverty').source,
      };
    },
    beats: async () => [{ shot: { lon: 24, lat: -2, dist: 3.0 }, drift: 0.8 }],
  },
]);
