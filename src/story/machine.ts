import type { Globe } from '../engine/globe';
import { ATLAS, PRICES_BASE, atlasRise, atlasText, type AtlasId } from '../engine/atlas';
import { BLOCK_BASE, BLOCK_LIFT } from '../engine/blocks';
import { titled, type Badge, type Beat, type Chapter, type Legend } from './chapters';
import { FUEL_COLORS, loadSpots } from '../engine/spots';
import { GOOD_COLORS, STRIKE_COLORS } from '../engine/lines';
import { fresh } from '../engine/fresh';
import { countryName } from '../i18n/regions';
import { gc, midpoint } from './nature';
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

/** The cables in service (not the planned ones), their length, and how many there were in 1990. */
async function net(g: Globe) {
  await g.loadCables();
  const c = g.cables!;
  const live = c.list.filter((x) => !x.planned && (x.year ?? 0) <= new Date().getUTCFullYear());
  return { c, live, km: live.reduce((s, x) => s + (x.km ?? 0), 0), by1990: live.filter((x) => (x.year ?? 9999) <= 1990).length };
}

/** People not online: each country's people times the share not using the Internet, latest year. */
function offline(a: Awaited<ReturnType<typeof atlas>>) {
  const list: { name: string; lon: number; lat: number; n: number }[] = [];
  let total = 0;
  const year = a.lastYear('internet');
  for (const code of a.slots.keys()) {
    let share: number | null = null;
    for (let y = year; y >= year - 3 && share == null; y--) share = a.value('internet', code, y);
    const pop = a.value('population', code, Math.min(year, a.lastYear('population')));
    const at = a.places.get(code);
    if (share == null || !pop || !at) continue;
    const n = pop * (1 - share / 100);
    total += n;
    list.push({ name: at.name, lon: at.lon, lat: at.lat, n });
  }
  return { total, top: list.sort((x, y) => y.n - x.n).slice(0, 3) };
}

/** People under the poverty line in the world: the World Bank's share of humanity times the people. */
function poorWorld(a: Awaited<ReturnType<typeof atlas>>, share: { value: number; year: number }) {
  return a.total('population', Math.min(share.year, a.lastYear('population'))) * share.value / 100;
}

/** Names and numbers on the tallest prisms of a statistic (and on the lowest, when asked). */
async function crowns(g: Globe, id: AtlasId, year: number, high: number, low = 0) {
  const a = await atlas(g);
  const s = ATLAS[id];
  const top = (v: number) => (BLOCK_BASE + atlasRise(s, v)) * BLOCK_LIFT * 6371;
  // Neighbours would write over each other: of two within twenty-one degrees, the first one
  // stays. A phone held upright has room for fewer names.
  const few = g.rig.portrait;
  const kept: ReturnType<typeof a.ranked> = [];
  const take = (list: ReturnType<typeof a.ranked>, n: number) => {
    let taken = 0;
    for (const c of list) {
      if (taken < n && kept.every((k) => Math.hypot((k.lon - c.lon) * Math.cos(c.lat * Math.PI / 180), k.lat - c.lat) > 21)) { kept.push(c); taken++; }
    }
  };
  take(a.ranked(id, year, true, high * 4), few ? Math.min(high, 2) : high);
  take(a.ranked(id, year, false, low * 4), few ? Math.min(low, 1) : low);
  return kept.map((c) => ({ lon: c.lon, lat: c.lat, altKm: top(c.value), title: c.name, sub: atlasText(id).format(c.value) }));
}

async function atlas(g: Globe) {
  await g.loadAtlas();
  return g.atlas;
}

interface PlantsFile {
  fuels: string[]; gw: number[]; count: number[]; total: number; released: string; lead?: [string, number][];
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
  /** The ports with the most reports of the day: port, reports, sources. */
  ports?: [number, number, number][];
  /** CISA's catalogue of flaws known to be used in attacks. */
  kev?: { released: string; total: number; year: number; thisYear: number; month: number; ransomware: number } | null;
}

/** What usually answers behind a port: names that are the same in every language. */
const SERVICES: Record<number, string> = {
  21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS', 80: 'HTTP', 443: 'HTTPS', 445: 'SMB', 1433: 'SQL Server', 2222: 'SSH',
  3306: 'MySQL', 3389: 'RDP', 5060: 'SIP', 5555: 'ADB', 5900: 'VNC', 6379: 'Redis', 7547: 'TR-069', 8080: 'HTTP', 8443: 'HTTPS',
};
const door = (port: number) => (SERVICES[port] ? `${port} (${SERVICES[port]})` : String(port));

interface Passengers { years: [number, number][]; updated: string }
let passengersFile: Promise<Passengers | null> | null = null;
/** People carried by the world's airlines, millions a year; null when the file is not there. */
const passengers = () => (passengersFile ??= fetch(fresh('statistics/airpassengers.json')).then((r) => (r.ok ? r.json() : null)).catch(() => null));
/** The first year, the best year before the fall, the worst year after it, the last year. */
function flightYears(p: Passengers) {
  const last = p.years.at(-1)!;
  let low = p.years[0], peak = p.years[0];
  for (const y of p.years) if (y[1] > peak[1] && y[0] < 2020) peak = y;
  low = p.years.filter((y) => y[0] > peak[0]).reduce((a, b) => (b[1] < a[1] ? b : a), last);
  return { first: p.years[0], peak, low, last };
}

async function scans() {
  const d = (await loadSpots('scans')).data as ScansFile;
  const names = new Intl.DisplayNames([t.lang.locale], { type: 'region' });
  const place = (cc: string) => { try { return names.of(cc) ?? cc; } catch { return cc; } };
  return { d, top: d.top.slice(0, 3).map(([cc, n]) => ({ name: place(cc), share: n / d.sources })) };
}

/** Cyber incidents between states: who started most of them, and how many were spying. */
async function war(g: Globe) {
  await g.loadStrikes();
  const s = g.strikes!;
  const count = new Map<number, number>();
  for (const x of s.list) count.set(x.from, (count.get(x.from) ?? 0) + 1);
  const a = await atlas(g);
  const top = [...count].sort((x, y) => y[1] - x[1]).map(([i, n]) => {
    const st = s.states[i];
    return { name: countryName(st.iso, a.places.get(st.iso)?.name ?? st.iso), lon: st.lon, lat: st.lat, n };
  });
  const spy = s.list.filter((x) => x.objective === 2 || x.objective === 3).length / s.list.length;
  const pairs = new Set(s.list.map((x) => (x.from < x.to ? `${x.from}-${x.to}` : `${x.to}-${x.from}`))).size;
  return { s, top, spy, pairs };
}

/** The six goods of trade.json, in order. */
const GOOD_KEYS = ['coffee', 'cocoa', 'wheat', 'oil', 'chips', 'phones'] as const;

/** The goods: names, totals, the largest seller and the richest route of each. */
async function goods(g: Globe) {
  await g.loadTrade();
  const d = g.trade!;
  const a = await atlas(g);
  // Hubs our map has no shape for: their short names in the language of the page.
  const SMALL: Record<string, string> = { TWN: 'TW', HKG: 'HK', SGP: 'SG', MAC: 'MO' };
  const short = new Intl.DisplayNames([t.lang.locale], { type: 'region', style: 'short' });
  const name = (iso: string) => (SMALL[iso] ? short.of(SMALL[iso]) ?? iso : countryName(iso, a.places.get(iso)?.name ?? iso));
  const list = d.goods.map((x, i) => {
    const [from, to, route] = x.flows[0];
    const pf = d.places[from], pt = d.places[to];
    const lead = x.lead.map(([iso, v]) => ({ iso, name: name(iso), share: (v / x.value) * 100, at: a.places.get(iso) ?? d.places.find((p) => p.iso === iso)! }));
    return { ...x, key: GOOD_KEYS[i], lead, from: { ...pf, name: name(pf.iso) }, to: { ...pt, name: name(pt.iso) }, route };
  });
  return { d, list };
}

/** Billions of dollars from thousands, and millions of tonnes from tonnes, with one decimal under ten. */
const bn = (k: number) => num(k / 1e6, k < 1e7 ? 1 : 0);
const mt = (t: number) => num(t / 1e6, t < 1e7 ? 1 : 0);

/** The goods as a legend of kinds. */
const goodLegend: Legend = {
  stops: [], get left() { return ''; }, get right() { return ''; }, get title() { return t.merci.legend; },
  classes: () => GOOD_KEYS.map((k, i) => [GOOD_COLORS[i], t.merci.goods[k].name] as [string, string]),
};

/** The latest survey of each country, if it is recent enough to compare: from 2014 on. */
function gaps(a: Awaited<ReturnType<typeof atlas>>) {
  const list: { code: string; name: string; lon: number; lat: number; value: number; year: number }[] = [];
  for (const code of a.slots.keys()) {
    const m = a.measured('gap', code, 2025), at = a.places.get(code);
    if (m && at && m.year >= 2014) list.push({ code, name: at.name, lon: at.lon, lat: at.lat, value: m.value, year: m.year });
  }
  return list.sort((x, y) => y.value - x.value);
}

/** Why each arc was drawn: spying, disrupting, damaging. */
const strikeLegend: Legend = {
  stops: [], get left() { return ''; }, get right() { return ''; }, get title() { return t.guerra.legend; },
  classes: () => [[STRIKE_COLORS.spy, t.guerra.kinds[0]], [STRIKE_COLORS.disrupt, t.guerra.kinds[1]], [STRIKE_COLORS.degrade, t.guerra.kinds[2]]],
};

/** The fuels of the census as a legend of kinds. */
const fuelLegend: Legend = {
  stops: [], get left() { return ''; }, get right() { return ''; }, get title() { return t.keys.fuels; },
  classes: () => FUEL_COLORS.map((c, i) => [c, t.spots.fuels[i]] as [string, string]),
};

/** The threads of the world: energy, routes, networks, and those who try to get in. */
export const MACHINE: Chapter[] = titled([
  {
    id: 'centrali',
    credit: ['wri'],
    kind: 'inventory',
    mood: 'curious', sound: 'city',
    look: { sun: 'studio', clouds: 0, dim: 0.76, desat: 0.75, night: 0, atmo: 0.7, spots: 'plants', spotReplay: 10, bloom: 1.15 },
    duration: 62,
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
    beats: async (g) => {
      const p = await plants();
      const a = await atlas(g).catch(() => null);
      const n = p.d.fuels.length;
      // All of them first; then one fuel at a time, over its largest plant, the others dimmed.
      const beats: Beat[] = [{ shot: { lon: 62, lat: 26, dist: 3.5 }, drift: 1.2, hold: 9 }];
      let first = 0;
      const starts = p.d.count.map((c) => { const at = first; first += c; return at; });
      for (const f of [0, 1, 3, 4, 5, 6]) {
        const big = p.d.list[starts[f]], name = p.d.named.find((x) => x[0] === starts[f]);
        const lead = p.d.lead?.[f];
        const fuel = t.spots.fuels[f];
        const Fuel = fuel.charAt(0).toLocaleUpperCase(t.lang.locale) + fuel.slice(1);
        beats.push({
          shot: { lon: big[0], lat: Math.max(-50, Math.min(58, big[1])), dist: 2.75 }, seconds: 3.6, drift: 0.9, hold: 4.4,
          look: { spotBand: [f / n * 0.97 - 0.0005, (f + 0.8) / n * 0.97 + 0.0005] }, keep: true,
          say: lead?.[0] ? t.centrali.fuel({
            fuel: Fuel, count: num(p.d.count[f]), gw: num(p.d.gw[f]), share: num(p.d.gw[f] / p.gw * 100),
            country: a?.places.get(lead[0])?.name ?? lead[0], countryShare: num(lead[1] / p.d.gw[f] * 100),
          }) : undefined,
          badges: name ? [{ lon: big[0], lat: big[1], altKm: 0, title: name[1], sub: `${Fuel} · ${num(big[2])} MW` }] : [],
        });
      }
      beats.push({ shot: { lon: 8, lat: 38, dist: 3.4 }, seconds: 5, drift: 1.3, look: { spotBand: null }, keep: true, say: t.centrali.since, clear: true });
      return beats;
    },
  },
  {
    id: 'rotteaeree',
    credit: ['openflights', 'wdi'],
    kind: 'inventory',
    mood: 'open', sound: 'sky',
    look: { sun: 'real', clouds: 0.2, night: 1, dim: 0.55, desat: 0.45, airways: 1, airReplay: 13, bloom: 0.9 },
    duration: 60,
    narrate: async (g) => {
      await g.loadAir();
      const a = g.airways!;
      return t.rotteaeree.narrate({ routes: num(a.count), airports: num(a.airports.length), month: monthYear(`${a.asOf}-01`) });
    },
    detail: async (g) => {
      await g.loadAir();
      const a = g.airways!;
      const hub = a.airports.reduce((x, y) => (y.routes > x.routes ? y : x));
      const flown = await passengers();
      return {
        facts: [
          { value: num(a.count), label: t.rotteaeree.routes },
          { value: num(a.airports.length), label: t.rotteaeree.airports },
          { value: hub.city, label: t.rotteaeree.hub(num(hub.routes)) },
          { value: `${num(a.longest.km)} ${t.units.km}`, label: t.rotteaeree.longest(a.longest.a.city, a.longest.b.city) },
          ...(flown ? [{ value: num(flown.years.at(-1)![1]), label: t.rotteaeree.carried(flown.years.at(-1)![0]) }] : []),
        ],
        text: t.rotteaeree.text,
        source: `${t.rotteaeree.source(monthYear(`${a.asOf}-01`))}${flown ? ` · ${t.rotteaeree.sourcePassengers}` : ''}`,
      };
    },
    beats: async (g) => {
      await g.loadAir();
      const a = g.airways!;
      const hubs = [...a.airports].sort((x, y) => y.routes - x.routes);
      // One label for each part of the world: of two hubs within fifteen degrees, the larger one.
      const apart: typeof hubs = [];
      for (const h of hubs) {
        if (apart.length < (g.rig.portrait ? 3 : 5) && apart.every((k) => Math.hypot((k.lon - h.lon) * Math.cos(h.lat * Math.PI / 180), k.lat - h.lat) > 15)) apart.push(h);
      }
      const tag = (h: typeof hubs[0]): Badge => ({ lon: h.lon, lat: h.lat, altKm: 0, title: h.city, sub: `${h.iata} · ${num(h.routes)}` });
      const lonely = a.airports.filter((x) => x.routes === 1).length;
      const far = a.longest;
      const flown = await passengers();
      const beats: Beat[] = [
        { shot: { lon: 12, lat: 44, dist: 3.15 }, drift: 0.9, hold: 9 },
        {
          shot: { lon: hubs[0].lon, lat: hubs[0].lat, dist: 2.8 }, seconds: 5, drift: 0.8, hold: 6,
          say: t.rotteaeree.hubs({ a: hubs[0].city, b: hubs[1].city, c: hubs[2].city, n: num(hubs[0].routes) }),
          badges: apart.map(tag),
        },
        {
          shot: { lon: -150, lat: -8, dist: 3.5 }, seconds: 7, drift: 1.2, hold: 5, clear: true,
          say: t.rotteaeree.lonely({ n: num(lonely), share: num(lonely / a.airports.length * 100) }),
        },
        {
          shot: { lon: (far.a.lon + far.b.lon) / 2 + (Math.abs(far.a.lon - far.b.lon) > 180 ? 180 : 0), lat: (far.a.lat + far.b.lat) / 2, dist: 3.6 }, seconds: 6, drift: 0.8, hold: 5,
          say: t.rotteaeree.far({ a: far.a.city, b: far.b.city, km: num(far.km) }),
          badges: [far.a, far.b].map((x) => ({ lon: x.lon, lat: x.lat, altKm: 0, title: x.city, sub: x.iata })),
        },
      ];
      if (flown) {
        const y = flightYears(flown);
        beats.push({
          shot: { lon: -38, lat: 40, dist: 3.7 }, seconds: 6, drift: 1.3, clear: true,
          say: t.rotteaeree.passengers({
            first: num(y.first[1]), firstYear: y.first[0], peak: num(y.peak[1]), peakYear: y.peak[0],
            low: num(y.low[1]), lowYear: y.low[0], last: num(y.last[1]), lastYear: y.last[0],
          }),
        });
      }
      return beats;
    },
  },
  {
    id: 'rottemare',
    credit: ['ships'],
    kind: 'observed',
    mood: 'open', sound: 'waves',
    // Six years of ship positions, and the narrow passages the whole world's goods squeeze through.
    look: { sun: 'studio', clouds: 0, dim: 0.86, desat: 0.85, night: 0, atmo: 0.7, data: 'ships', bloom: 1.05 },
    duration: 50,
    narrate: async () => t.rottemare.narrate,
    detail: async () => ({
      facts: t.rotte.facts.map(([value, label]) => ({ value, label })),
      text: t.rottemare.text,
      source: t.rotte.source,
    }),
    beats: async () => {
      const passages: [number, number, keyof typeof t.rottemare.straits][] = [
        [101.0, 2.6, 'malacca'], [43.4, 12.6, 'bab'], [32.4, 30.4, 'suez'], [56.4, 26.5, 'hormuz'], [-5.6, 35.95, 'gibraltar'], [-79.7, 9.1, 'panama'],
      ];
      const beats: Beat[] = [{ shot: { lon: 70, lat: 12, dist: 3.3 }, drift: 1.1, hold: 9 }];
      for (const [lon, lat, key] of passages) {
        const s = t.rottemare.straits[key];
        beats.push({
          shot: { lon: lon + 4, lat: lat - 3, dist: 2.05 }, seconds: 4, drift: 0.7, hold: 3.6, clear: true,
          say: s.say, badges: [{ lon, lat, altKm: 0, title: s.name, sub: s.sub }],
        });
      }
      beats.push({ shot: { lon: 20, lat: 20, dist: 3.4 }, seconds: 5, drift: 1, clear: true, say: t.rottemare.end });
      return beats;
    },
  },
  {
    id: 'merci',
    credit: ['baci', 'naturalEarth'],
    kind: 'statistics',
    mood: 'curious', sound: 'waves',
    // Six everyday goods, each a colour, from the country that sells to the one that buys:
    // the pulses run the way the goods go. Then one good at a time.
    look: { sun: 'studio', clouds: 0, dim: 0.9, desat: 0.85, night: 0, atmo: 0.65, stars: 0.6, trade: 1, bloom: 1.3 },
    duration: 84, legend: goodLegend,
    narrate: async (g) => {
      const { d } = await goods(g);
      return t.merci.narrate({ total: num(d.total / 1e9, 1), year: d.year });
    },
    detail: async (g) => {
      const { d, list } = await goods(g);
      const coffee = list[0], chips = list[4], oil = list[3];
      return {
        facts: [
          { value: t.merci.trillion(num(d.total / 1e9, 1)), label: t.merci.all(d.year) },
          { value: t.merci.billion(bn(oil.value)), label: t.merci.oilFact },
          { value: `${num(Math.round(chips.value * 1000 / (chips.tonnes * 1000)))} $`, label: t.merci.perKg(t.merci.goods.chips.name) },
          { value: `${num(coffee.value * 1000 / (coffee.tonnes * 1000), 1)} $`, label: t.merci.perKg(t.merci.goods.coffee.name) },
        ],
        text: t.merci.text,
        source: t.merci.source(d.year),
      };
    },
    beats: async (g) => {
      const { list } = await goods(g);
      const beats: Beat[] = [{ shot: { lon: 40, lat: 22, dist: 3.6 }, drift: 1.1, hold: 13 }];
      const coffee = list[0];
      list.forEach((x, i) => {
        const [lead] = x.lead;
        // The camera frames the richest route when the first seller drives it; otherwise the first seller.
        const own = x.from.iso === lead.iso;
        const mid = own ? midpoint([x.from.lon, x.from.lat], [x.to.lon, x.to.lat]) : [lead.at.lon, lead.at.lat];
        const span = own ? gc([x.from.lon, x.from.lat], [x.to.lon, x.to.lat]) : 40;
        const p = {
          value: bn(x.value), tonnes: mt(x.tonnes), lead: lead.name, share: num(lead.share), from: x.from.name, to: x.to.name, route: bn(x.route),
          second: x.lead[1]?.name ?? '', third: x.lead[2]?.name ?? '', roasted: x.lead[2]?.iso === 'CHE',
          times: num(Math.round(x.value / coffee.value)), lighter: num(Math.round(coffee.tonnes / Math.max(1, x.tonnes))),
        };
        const badges: Badge[] = [{ lon: lead.at.lon, lat: lead.at.lat, altKm: 0, title: lead.name, sub: t.merci.sells(num(lead.share)) }];
        if (own && x.to.iso !== lead.iso) badges.push({ lon: x.to.lon, lat: x.to.lat, altKm: 0, title: x.to.name, sub: t.merci.buys(t.merci.billion(bn(x.route))) });
        beats.push({
          shot: { lon: mid[0], lat: Math.max(-50, Math.min(55, mid[1] - 4)), dist: 2.9 + Math.min(1, span / 80) }, seconds: 4.5, drift: 0.8, hold: 5.6,
          look: { cableFocus: i }, keep: true, say: t.merci.goods[x.key].say(p), badges,
        });
      });
      beats.push({ shot: { lon: 60, lat: 20, dist: 3.7 }, seconds: 5, drift: 1, clear: true, look: { cableFocus: -1 }, say: t.merci.end });
      return beats;
    },
  },
  {
    id: 'rete',
    credit: ['telegeography', 'wdi'],
    kind: 'inventory',
    mood: 'curious', sound: 'station',
    // Not shares on a map: the threads themselves. Every cable lights up in the year it went
    // into service, and pulses run along it.
    look: { sun: 'studio', clouds: 0, dim: 0.9, desat: 0.85, night: 0, atmo: 0.6, cables: 1, years: [1990, 2026], yearSeconds: 16, bloom: 1.3 },
    duration: 58, clock: 'year',
    narrate: async (g) => {
      const n = await net(g);
      return t.rete.narrate({ count: num(n.live.length), km: num(Math.round(n.km / 1000) * 1000), before: num(n.by1990) });
    },
    detail: async (g) => {
      const n = await net(g);
      const a = await atlas(g);
      const now = a.worldValue('internet', 2025)!;
      return {
        facts: [
          { value: num(n.live.length), label: t.rete.cables },
          { value: `${num(Math.round(n.km / 1000) * 1000)} ${t.units.km}`, label: t.rete.length },
          { value: num(n.c.landings.length), label: t.rete.landings },
          { value: `${num(now.value, 1)}%`, label: t.rete.world(now.year) },
        ],
        text: t.rete.text,
        source: t.rete.source(n.c.retrieved),
      };
    },
    beats: async (g) => {
      const n = await net(g);
      const a = await atlas(g);
      const beats: Beat[] = [{ shot: { lon: 20, lat: 22, dist: 3.4 }, drift: 1.1, hold: 17 }];
      // The longest cable in service, alone.
      const longest = n.live.reduce((x, y) => ((y.km ?? 0) > (x.km ?? 0) ? y : x));
      const ends = longest.lines.flat();
      const mid = ends[Math.floor(ends.length / 2)];
      beats.push({
        shot: { lon: mid[0], lat: Math.max(-40, Math.min(40, mid[1])), dist: 3.0 }, seconds: 4, drift: 0.8, hold: 7,
        look: { cableFocus: n.c.list.indexOf(longest) }, keep: true,
        say: t.rete.longest({ name: longest.name, km: num(longest.km!), landings: num(longest.landings), year: longest.year ?? 0 }),
      });
      // The narrow passage between the Red Sea and the Mediterranean.
      const red = n.live.filter((c) => c.lines.some((l) => l.some(([x, y]) => x > 32 && x < 44 && y > 12 && y < 30))).length;
      beats.push({
        shot: { lon: 36, lat: 22, dist: 2.3 }, seconds: 4, drift: 0.7, hold: 7, look: { cableFocus: -1 }, keep: true,
        say: t.rete.narrow({ n: num(red) }),
        badges: [{ lon: 32.6, lat: 29.9, altKm: 0, title: t.rete.suez, sub: t.rete.suezSub(num(red)) }],
      });
      // Who is still outside.
      const off = offline(a);
      if (off.top.length === 3) {
        beats.push({
          shot: { lon: 50, lat: 12, dist: 3.3 }, seconds: 4, drift: 0.9, clear: true,
          say: t.rete.offline({ people: num(off.total / 1e9, 1), a: off.top[0].name, b: off.top[1].name, c: off.top[2].name }),
          badges: off.top.map((x) => ({ lon: x.lon, lat: x.lat, altKm: 0, title: x.name, sub: t.rete.offlineSub(num(x.n / 1e6)) })),
        });
      }
      return beats;
    },
  },
  {
    id: 'sonde',
    credit: ['dshield', 'dbip', 'cisa'],
    kind: 'observed',
    mood: 'grave', sound: 'station',
    look: { style: 'blueprint', sun: 'studio', clouds: 0, night: 0, stars: 0.8, atmo: 0.5, spots: 'scans', spotReplay: 11, bloom: 1.35 },
    duration: 44,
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
          ...(s.d.ports?.length ? [{ value: s.d.ports.slice(0, 3).map((p) => door(p[0])).join(' · '), label: t.sonde.ports(dayMonth(s.d.date)) }] : []),
          ...(s.d.kev ? [{ value: num(s.d.kev.total), label: t.sonde.kev(dayMonth(s.d.kev.released)) }] : []),
        ],
        text: t.sonde.text,
        source: `${t.sonde.source(dayMonth(s.d.date))}${s.d.kev ? ` · ${t.sonde.sourceKev}` : ''}`,
      };
    },
    beats: async () => {
      const s = await scans();
      const beats: Beat[] = [{ shot: { lon: -30, lat: 36, dist: 3.4 }, drift: 1.6, hold: 10 }];
      if ((s.d.ports?.length ?? 0) >= 3) {
        const [a, b, c] = s.d.ports!.map((p) => door(p[0]));
        beats.push({ shot: { lon: 96, lat: 30, dist: 3.0 }, seconds: 7, drift: 1.1, hold: 6, say: t.sonde.doors({ a, b, c }) });
      }
      if (s.d.kev) {
        beats.push({
          shot: { lon: -96, lat: 38, dist: 3.2 }, seconds: 8, drift: 1.2,
          say: t.sonde.flaws({ total: num(s.d.kev.total), year: s.d.kev.year, thisYear: num(s.d.kev.thisYear), ransomware: num(s.d.kev.ransomware) }),
        });
      }
      if (beats.length === 1) beats.push({ shot: { lon: 96, lat: 30, dist: 3.0 }, seconds: 7, drift: 1.1 });
      return beats;
    },
  },
  {
    id: 'guerra',
    credit: ['dcid', 'naturalEarth'],
    kind: 'inventory',
    mood: 'grave', sound: 'station',
    // Twenty years of cyber incidents between rival states, from the one that started each to the one it hit.
    look: { sun: 'studio', clouds: 0, dim: 0.93, desat: 0.92, night: 0, stars: 0.7, atmo: 0.45, strikes: 1, years: [2000, 2021], yearSeconds: 20, bloom: 1.45 },
    duration: 96, clock: 'year',
    legend: strikeLegend,
    narrate: async (g) => {
      const w = await war(g);
      return t.guerra.narrate({ count: num(w.s.list.length), spy: num(Math.round(w.spy * 100)) });
    },
    detail: async (g) => {
      const w = await war(g);
      return {
        facts: [
          { value: num(w.s.list.length), label: t.guerra.incidents },
          { value: `${num(Math.round(w.spy * 100))}%`, label: t.guerra.spying },
          { value: w.top.slice(0, 4).map((x) => x.name).join(' · '), label: t.guerra.started },
          { value: num(w.pairs), label: t.guerra.pairs },
        ],
        text: t.guerra.text,
        source: t.guerra.source(w.s.retrieved),
      };
    },
    beats: async (g) => {
      const w = await war(g);
      const beats: Beat[] = [{ shot: { lon: 70, lat: 42, dist: 3.5 }, drift: 1.2, hold: 21 }];
      // A few incidents that changed what people thought a cyber attack could do.
      const find = (re: RegExp) => w.s.list.findIndex((x) => re.test(x.name));
      const scenes: [RegExp, keyof typeof t.guerra.cases, number, number, number, number][] = [
        [/^Stuxnet_A/i, 'stuxnet', 51.73, 33.72, 50, 30],
        [/^Shamoon$/i, 'shamoon', 49.98, 26.31, 47, 24],
        [/Sandworm.*Sabotage/i, 'grid', 30.52, 50.45, 32, 47],
        [/^NotPetya_A/i, 'notpetya', 30.52, 50.45, 18, 45],
      ];
      for (const [re, key, lon, lat, cLon, cLat] of scenes) {
        const i = find(re);
        if (i < 0) continue;
        const c = t.guerra.cases[key];
        beats.push({
          shot: { lon: cLon, lat: cLat, dist: 2.6 }, seconds: 4, drift: 0.7, hold: 3.5, clear: true,
          look: { cableFocus: i }, keep: true,
          say: c.say, badges: [{ lon, lat, altKm: 0, title: c.name, sub: c.sub }],
        });
      }
      // Who started them.
      beats.push({
        // Seen from above the Arctic: the bundles from Asia to North America go over the pole.
        shot: { lon: 150, lat: 62, dist: 3.6 }, seconds: 5, drift: 1, clear: true, look: { cableFocus: -1 }, keep: true,
        say: t.guerra.who({ a: w.top[0].name, b: w.top[1].name, c: w.top[2].name, d: w.top[3].name }),
        badges: w.top.slice(0, 4).map((x) => ({ lon: x.lon, lat: x.lat, altKm: 0, title: x.name, sub: t.guerra.whoSub(num(x.n)) })),
      });
      beats.push({ shot: { lon: 40, lat: 30, dist: 3.5 }, seconds: 5, drift: 1.1, clear: true, say: t.guerra.end });
      return beats;
    },
  },
]);

/** Money: who has, and who has not. */
export const MONEY: Chapter[] = titled([
  {
    id: 'ricchezza',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'open', sound: 'city',
    look: { ...LOOK, dim: 0.7, atlas: 'gdp', lift: 1, years: [1990, 2025], yearSeconds: 18 },
    duration: 44, clock: 'year', legend: legend('gdp'),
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
    beats: async (g) => {
      const a = await atlas(g);
      const year = a.worldValue('gdp', 2025)!.year;
      const top = a.extreme('gdp', year, true)!, bottom = a.extreme('gdp', year, false)!;
      // The names and numbers come once the years have run: they are the last year's.
      return [
        { shot: { lon: 18, lat: 26, dist: 3.1 }, drift: 1.5, hold: 18 },
        {
          shot: { lon: 16, lat: 18, dist: 4.0 }, seconds: 6, drift: 1.2, badges: await crowns(g, 'gdp', year, 3, 2),
          say: t.ricchezza.gap({ top: top.name, bottom: bottom.name, ratio: num(top.value / bottom.value) }),
        },
      ];
    },
  },
  {
    id: 'prezzi',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'grave', sound: 'city',
    look: { ...LOOK, dim: 0.7, atlas: 'prices', lift: 1, years: [PRICES_BASE, 2025], yearSeconds: 14 },
    duration: 52, clock: 'year', legend: legend('prices'),
    narrate: async (g) => {
      const a = await atlas(g);
      const now = a.worldValue('prices', 2025)!;
      return t.prezzi.narrate({ world: num(now.value), year: now.year, base: PRICES_BASE });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const now = a.worldValue('prices', 2025)!;
      const top = a.ranked('prices', now.year, true, 1)[0];
      const topAt = a.measured('prices', top.code, now.year)!;
      return {
        facts: [
          { value: num(now.value), label: t.prezzi.world(now.year, PRICES_BASE) },
          { value: num(a.count('prices', now.year, (v) => v >= 200)), label: t.prezzi.high(PRICES_BASE) },
          { value: num(a.count('prices', now.year, (v) => v < 110)), label: t.prezzi.calm(PRICES_BASE) },
          { value: top.name, label: t.prezzi.highest(num(topAt.value), topAt.year) },
        ],
        text: noted(t.prezzi.text),
        source: atlasText('prices').source,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      const year = a.worldValue('prices', 2025)!.year;
      const def = ATLAS.prices;
      const alt = (v: number) => (BLOCK_BASE + atlasRise(def, v)) * BLOCK_LIFT * 6371;
      // The years run over the whole world first; then the towers, one by one, and the calm.
      const beats: Beat[] = [{ shot: { lon: 24, lat: 22, dist: 3.3 }, drift: 0.9, hold: 15 }];
      const towers: ReturnType<typeof a.ranked> = [];
      for (const c of a.ranked('prices', year, true, 12)) {
        if (towers.length < 4 && towers.every((k) => Math.hypot(k.lon - c.lon, k.lat - c.lat) > 12)) towers.push(c);
      }
      towers.forEach((c, i) => {
        const at = a.measured('prices', c.code, year)!;
        beats.push({
          shot: { lon: c.lon + 8, lat: c.lat - 6, dist: 2.35 }, seconds: 3.4, drift: 0.8, hold: 4.2,
          say: i === 0
            ? t.prezzi.first({ country: c.name, value: num(at.value), year: at.year, base: PRICES_BASE, times: num(at.value / 100) })
            : t.prezzi.tower({ country: c.name, value: num(at.value), year: at.year }),
          badges: [{ lon: c.lon, lat: c.lat, altKm: alt(at.value), title: c.name, sub: atlasText('prices').format(at.value) }],
        });
      });
      const low = a.ranked('prices', year, false, 2);
      if (low.length === 2) {
        beats.push({
          shot: { lon: (low[0].lon + low[1].lon) / 2, lat: 30, dist: 3.4 }, seconds: 4, drift: 1, clear: true,
          say: t.prezzi.steady({ a: low[0].name, av: num(low[0].value), b: low[1].name, bv: num(low[1].value) }),
          badges: low.map((c) => ({ lon: c.lon, lat: c.lat, altKm: alt(c.value), title: c.name, sub: atlasText('prices').format(c.value) })),
        });
      }
      return beats;
    },
  },
  {
    id: 'poverta',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'calm', sound: 'wind',
    // No coloured countries: people. Every point of light is a quarter of a million people;
    // the warm ones live on less than three dollars a day (each country's latest survey).
    look: { ...LOOK, dim: 0.93, desat: 0.9, dust: 1, dustShare: 'poverty', year: 2024, bloom: 1.3 },
    duration: 46,
    narrate: async (g) => {
      const a = await atlas(g);
      const then = a.worldValue('poverty', 1990)!, now = a.worldValue('poverty', 2025)!;
      return t.poverta.narrate({ then: num(then.value), thenYear: then.year, now: num(now.value), year: now.year, poor: num(poorWorld(a, now) / 1e6) });
    },
    detail: async (g) => {
      const a = await atlas(g);
      const then = a.worldValue('poverty', 1990)!, now = a.worldValue('poverty', 2025)!;
      const top = a.extreme('poverty', 2024, true)!;
      const seen = a.measured('poverty', top.code, 2024);
      return {
        facts: [
          { value: `${num(now.value, 1)}%`, label: t.poverta.world(now.year) },
          { value: `${num(then.value, 1)}%`, label: t.poverta.world(then.year) },
          { value: t.poverta.millions(num(poorWorld(a, now) / 1e6)), label: t.poverta.people(now.year) },
          { value: top.name, label: t.poverta.highest(atlasText('poverty').format(top.value), seen?.year ?? 2024) },
        ],
        text: noted(t.poverta.text),
        source: atlasText('poverty').source,
      };
    },
    beats: async (g) => {
      const a = await atlas(g);
      const poor = (code: string, year: number) => {
        const m = a.measured('poverty', code, year);
        const pop = m ? a.value('population', code, m.year) : null;
        return m && pop ? { n: pop * m.value / 100, year: m.year } : null;
      };
      const beats: Beat[] = [{ shot: { lon: 30, lat: 8, dist: 3.2 }, drift: 0.8, hold: 10 }];
      // Asia: where most of the fall happened.
      const cn0 = poor('CHN', 1990), cn1 = poor('CHN', 2024), in0 = poor('IND', 1990), in1 = poor('IND', 2024);
      if (cn0 && cn1 && in0 && in1) {
        beats.push({
          shot: { lon: 96, lat: 26, dist: 2.7 }, seconds: 4, drift: 0.8, hold: 6,
          say: t.poverta.asia({
            cn: a.places.get('CHN')!.name, in: a.places.get('IND')!.name,
            cnThen: num(cn0.n / 1e6), cnThenYear: cn0.year, cnNow: num(cn1.n / 1e6, cn1.n < 1e7 ? 1 : 0), cnYear: cn1.year,
            inThen: num(in0.n / 1e6), inThenYear: in0.year, inNow: num(in1.n / 1e6), inYear: in1.year,
          }),
        });
      }
      // Today: the countries with the most people under the line.
      const most = [...a.slots.keys()].map((code) => ({ code, p: poor(code, 2024) })).filter((x) => x.p)
        .sort((x, y) => y.p!.n - x.p!.n).slice(0, 3);
      if (most.length === 3) {
        const [x, y, z] = most.map((m) => ({ ...m, at: a.places.get(m.code)! }));
        beats.push({
          shot: { lon: (x.at.lon + y.at.lon) / 2 + 6, lat: 2, dist: 2.9 }, seconds: 4, drift: 0.8, hold: 7, clear: true,
          say: t.poverta.most({ a: x.at.name, an: num(x.p!.n / 1e6), b: y.at.name, bn: num(y.p!.n / 1e6), c: z.at.name, cn: num(z.p!.n / 1e6) }),
          badges: [x, y, z].map((m) => ({ lon: m.at.lon, lat: m.at.lat, altKm: 0, title: m.at.name, sub: t.poverta.badge(num(m.p!.n / 1e6), m.p!.year) })),
        });
      }
      beats.push({ shot: { lon: 20, lat: 12, dist: 3.4 }, seconds: 5, drift: 1, clear: true, say: t.poverta.dots });
      return beats;
    },
  },
  {
    id: 'divario',
    credit: ['wdi', 'naturalEarth'],
    kind: 'statistics',
    mood: 'grave', sound: 'city',
    // Inside each country: how many times the richest tenth's share of income is the poorest
    // tenth's. Each country keeps its latest survey; the towers are where the two are farthest apart.
    look: { ...LOOK, dim: 0.72, atlas: 'gap', lift: 1, year: 2025 },
    duration: 52, legend: legend('gap'),
    narrate: async (g) => {
      const list = gaps(await atlas(g));
      const hi = list[0], lo = list.at(-1)!;
      return t.divario.narrate({ count: list.length, hi: hi.name, hv: num(hi.value), lo: lo.name, lv: num(lo.value, 1) });
    },
    detail: async (g) => {
      const list = gaps(await atlas(g));
      const median = list[Math.floor(list.length / 2)];
      return {
        facts: [
          { value: list[0].name, label: t.divario.highest(num(list[0].value), list[0].year) },
          { value: list.at(-1)!.name, label: t.divario.lowest(num(list.at(-1)!.value, 1), list.at(-1)!.year) },
          { value: t.divario.times(num(median.value, 1)), label: t.divario.median },
          { value: num(list.filter((x) => x.value >= 20).length), label: t.divario.over20 },
        ],
        text: noted(t.divario.text),
        source: atlasText('gap').source,
      };
    },
    beats: async (g) => {
      const list = gaps(await atlas(g));
      const def = ATLAS.gap;
      const alt = (v: number) => (BLOCK_BASE + atlasRise(def, v)) * BLOCK_LIFT * 6371;
      const badge = (c: (typeof list)[number]) => ({ lon: c.lon, lat: c.lat, altKm: alt(c.value), title: c.name, sub: t.divario.badge(num(c.value, c.value < 10 ? 1 : 0), c.year) });
      // A region: its highest towers, apart enough for their names.
      const pick = (inside: (c: (typeof list)[number]) => boolean, n: number, high = true) => {
        const kept: typeof list = [];
        for (const c of high ? list : [...list].reverse()) {
          if (kept.length < n && inside(c) && kept.every((k) => Math.hypot(k.lon - c.lon, k.lat - c.lat) > 9)) kept.push(c);
        }
        return kept;
      };
      const beats: Beat[] = [{ shot: { lon: -22, lat: 2, dist: 3.5 }, drift: 0.9, hold: 13 }];
      const regions: [(c: (typeof list)[number]) => boolean, [number, number, number], 'africa' | 'americas'][] = [
        [(c) => c.lat < -5 && c.lon > 10 && c.lon < 45, [26, -26, 2.5], 'africa'],
        [(c) => c.lon < -30 && c.lat < 20, [-66, -12, 2.6], 'americas'],
      ];
      for (const [inside, [lon, lat, dist], key] of regions) {
        const top = pick(inside, 3);
        if (top.length < 2) continue;
        beats.push({
          shot: { lon, lat, dist }, seconds: 4.5, drift: 0.8, hold: 6.5, clear: true,
          say: t.divario[key]({ a: top[0].name, av: num(top[0].value), b: top[1].name, bv: num(top[1].value) }), badges: top.map(badge),
        });
      }
      const europe = pick((c) => c.lon > -12 && c.lon < 40 && c.lat > 36 && c.lat < 70, 3, false);
      if (europe.length >= 2) {
        beats.push({
          shot: { lon: 16, lat: 44, dist: 2.6 }, seconds: 4.5, drift: 0.8, hold: 6, clear: true,
          say: t.divario.europe({ a: europe[0].name, av: num(europe[0].value, 1), b: europe[1].name, bv: num(europe[1].value, 1) }), badges: europe.map(badge),
        });
      }
      beats.push({ shot: { lon: 10, lat: 10, dist: 3.6 }, seconds: 5, drift: 1, clear: true, say: t.divario.end });
      return beats;
    },
  },
]);
