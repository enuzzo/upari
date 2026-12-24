import type { Globe } from '../engine/globe';
import { DEBRIS_COLORS } from '../engine/satellites';
import { Vector3 } from 'three';
import { gmst, sunDirection, vecToLonLat } from '../engine/astro';
import { loadSpots } from '../engine/spots';
import type { Fireball } from '../engine/meteors';
import { ascent, type Launch } from '../engine/trajectories';
import { legend, titled, type Chapter } from './chapters';
import { climate } from './charts';
import { t } from '../i18n';
import { dayMonth, dayShort, num, timeUtc } from '../i18n/format';
import { HOME } from './probe';

// The fourth story: the sky around the planet, now. The Sun of this morning, the aurora of
// this hour, every satellite, the rockets about to leave, the fireballs, the asteroids that
// pass and the two Voyagers at the edge of the Sun's wind.

const SKY = { sun: 'real' as const, night: 1, clouds: 0.8, stars: 1 };
const KM_LD = 384400;

/** The pole in the dark now (the aurora shows only there), seen from above its night side. */
function darkPole(g: Globe) {
  const s = vecToLonLat(sunDirection(g.now));
  const north = s.lat < 0;
  return { lon: ((s.lon + 360) % 360) - 180, lat: north ? 62 : -62, north };
}

async function aurora(g: Globe) {
  const { meta } = await g.layers.get('aurora');
  const m = meta as typeof meta & { kp?: { now: number; max24h: number } | null };
  return { time: meta.dates?.[0] ?? '', kp: m.kp ?? null };
}

/** The breakups whose pieces are shown, in the order of the file: proper names, the same in every language. */
const DEBRIS_EVENTS = ['Fengyun-1C · 2007', 'Cosmos 2251 · 2009', 'Iridium 33 · 2009', 'Cosmos 1408 · 2021'];

export const SKY_CHAPTERS: Chapter[] = titled([
  {
    id: 'sole',
    credit: ['sdo'],
    kind: 'observed',
    mood: 'open',
    // The Sun as a body beside the Earth: to scale in size, much nearer than it really is.
    look: { ...SKY, solar: 1, reach: 1400, clouds: 1, bloom: 0.45 },
    duration: 23,
    narrate: async () => {
      const d = await climate.sun();
      return t.sole.narrate;
    },
    detail: async () => {
      const d = await climate.sun();
      return {
        facts: [
          { value: `${timeUtc(d.time)} UTC`, label: t.sole.taken(dayMonth(d.time)) },
          { value: '8′ 20″', label: t.sole.light },
          { value: '≈ 1 000 000 °C', label: t.sole.corona },
        ],
        text: t.sole.text,
        source: t.sole.source,
      };
    },
    beats: async (g) => {
      const s = vecToLonLat(sunDirection(g.now));
      return [
        // Backing away from behind the Earth, with the Sun in sight all the way: the planet ends
        // up a speck beside it. On a phone held upright the Sun stands above instead.
        g.rig.portrait
          ? { shot: { lon: s.lon + 180, lat: -s.lat + 30, dist: 260 }, seconds: 5, hold: 2.8, portraitShift: 0 }
          : { shot: { lon: s.lon + 180 + 33, lat: -s.lat + 3, dist: 800 }, seconds: 5, hold: 2.8 },
        // Then the planet slides in front of it: the face it sees, the last day of it at 304 Å, moving, and the
        // planet a small silhouette.
        { shot: { lon: s.lon + 180 - 4, lat: -s.lat + 3, dist: 260 }, seconds: 4.3, hold: 1.5, part: 1, portraitShift: 0.05 },
        // Then close, with the Sun behind the planet as a measure.
        { shot: { lon: s.lon + 180 - 18, lat: -s.lat * 0.5 + 8, dist: 4.2 }, seconds: 4.3, drift: 0.4 },
      ];
    },
    pin: async (g) => {
      const s = vecToLonLat(sunDirection(g.now));
      return { lon: s.lon + 180, lat: -s.lat, label: t.sole.earth, sub: t.sole.earthSub };
    },
  },
  {
    id: 'aurora',
    credit: ['swpc'],
    kind: 'forecast',
    mood: 'open', sound: 'night',
    look: { ...SKY, data: 'aurora', clouds: 0.5, bloom: 0.9 },
    duration: 16,
    // The light of the curtains themselves, from where the forecast starts to show to its brightest.
    legend: legend([[0, '#04100a'], [0.25, '#0c4a29'], [0.55, '#178a49'], [1, '#3fe08a']], 'aurora'),
    narrate: async (g) => {
      const a = await aurora(g), p = darkPole(g);
      return t.aurora.narrate({ pole: p.north ? t.aurora.north : t.aurora.south, kp: a.kp ? num(a.kp.now, 0) : null });
    },
    detail: async (g) => {
      const a = await aurora(g);
      return {
        facts: [
          ...(a.kp ? [{ value: num(a.kp.now, 0), label: t.aurora.kp }, { value: num(a.kp.max24h, 0), label: t.aurora.kpMax }] : []),
          { value: `${timeUtc(a.time)} UTC`, label: t.aurora.forecast(dayMonth(a.time)) },
        ],
        text: t.aurora.text,
        source: t.aurora.source,
      };
    },
    beats: async (g) => {
      const p = darkPole(g), pole = p.north ? 1 : -1, east = 1 - 2 * Number(p.north);
      const { sampler } = await g.layers.get('aurora');
      // The middle of the forecast band at a longitude, and its highest chance.
      const oval = (lon: number) => {
        let sum = 0, at = 0, top = 0;
        for (let l = 50; l <= 82; l++) {
          const v = sampler[0].read(((lon + 540) % 360) - 180, l * pole)[0] || 0;
          sum += v * v; at += l * v * v; top = Math.max(top, v);
        }
        return { lat: sum > 1e-4 ? at / sum : 67, top };
      };
      // Where the light is strongest on the night side.
      let lon = p.lon, best = 0;
      for (let d = -48; d <= 48; d += 4) {
        const v = oval(p.lon + d).top * Math.cos((d * Math.PI) / 150);
        if (v > best) { best = v; lon = p.lon + d; }
      }
      // From above, the arcs winding around the pole; then down beside them, and along them low over
      // the night, always the same way round, with the curtains on the right and the words on the left.
      const beside = (shift: number, dist: number, tilt: number, inward: number, away: number) => {
        const here = lon + east * shift, a = oval(here - 8).lat, b = oval(here + 8).lat, lat = (a + b) / 2;
        const lean = (Math.atan2((b - a) * east, 16 * Math.cos((lat * Math.PI) / 180)) * 180) / Math.PI;
        return { lon: here, lat: (lat - away) * pole, dist, tilt, heading: p.north ? lean + inward - 90 : 90 + lean + inward };
      };
      return [
        { shot: { lon, lat: 72 * pole, dist: 2.2 }, drift: 1.2 * east, hold: 1.2 },
        { shot: beside(-5, 0.52, 60, 14, 3), seconds: 5, drift: 0.5 * east, hold: 0.6, part: 1 },
        { shot: beside(6, 0.27, 73, g.rig.portrait ? 34 : 27, 3), seconds: 5, drift: 0.35 * east },
      ];
    },
  },
  {
    id: 'satelliti',
    explains: true,
    credit: ['celestrak'],
    kind: 'computed',
    mood: 'curious', sound: 'station',
    look: { ...SKY, satellites: 1, clouds: 0.6, dim: 0.25 },
    duration: 13, hero: 0,
    narrate: async (g) => {
      // The elements come from CelesTrak every morning; on a day they did not, say so.
      if (!(await g.loadSats().then(() => true).catch(() => false))) return t.satelliti.unavailable;
      const m = g.satellites!;
      return t.satelliti.narrate({ count: num(m.count), starlink: num(m.kinds.starlink) });
    },
    detail: async (g) => {
      await g.loadSats();
      const m = g.satellites!;
      return {
        facts: [
          { value: num(m.count), label: t.satelliti.count },
          { value: num(m.kinds.starlink), label: t.satelliti.starlink },
          { value: num(m.kinds.geostationary), label: t.satelliti.geo },
          { value: num(m.kinds.navigation), label: t.satelliti.navigation },
        ],
        text: t.satelliti.text,
        source: t.satelliti.source(dayMonth(m.fetched)),
      };
    },
    beats: async () => [
      { shot: { lon: 10, lat: 25, dist: 4 }, drift: 1.5, hold: 2.8 },
      { shot: { lon: -20, lat: 16, dist: 14.5 }, seconds: 4.6, drift: 1.6, part: 1 },
    ],
  },
  {
    id: 'detriti',
    explains: true,
    credit: ['celestrak'],
    kind: 'computed',
    mood: 'grave', sound: 'station',
    look: { ...SKY, debris: 1, satellites: 0.12, clouds: 0.5, dim: 0.35 },
    duration: 14,
    legend: {
      stops: [], get left() { return ''; }, get right() { return ''; }, get title() { return t.keys.debris; },
      classes: () => DEBRIS_EVENTS.map((name, i) => [DEBRIS_COLORS[i], name] as [string, string]),
    },
    narrate: async (g) => {
      if (!(await g.loadDebris().then(() => true).catch(() => false))) return t.detriti.unavailable;
      return t.detriti.narrate({ count: num(g.debris!.count) });
    },
    detail: async (g) => {
      await g.loadDebris();
      const m = g.debris!;
      return {
        facts: m.events.map((e, i) => ({ value: num(e.count), label: t.detriti.pieces(DEBRIS_EVENTS[i]) })),
        text: t.detriti.text,
        source: t.detriti.source(dayMonth(m.fetched)),
      };
    },
    beats: async () => [
      { shot: { lon: 60, lat: 30, dist: 3.6 }, drift: 1.8, hold: 3.6 },
      { shot: { lon: 100, lat: 62, dist: 5.2 }, seconds: 5, drift: 1.2 },
    ],
  },
  {
    id: 'partenze',
    credit: ['spacedevs'],
    kind: 'observed',
    mood: 'open',
    look: { sun: 'studio', clouds: 0.1, night: 0, dim: 0.55, desat: 0.6, atmo: 0.8, rockets: 1 },
    duration: 16, hero: 0,
    narrate: async () => {
      const d = await climate.launches(), soon = soonLaunches(d);
      return t.partenze.narrate({ flown: soon.flown, coming: soon.coming, year: num(d.past?.length ?? 0) });
    },
    detail: async () => {
      const d = await climate.launches();
      return {
        facts: [
          { value: num(d.past?.length ?? 0), label: t.partenze.yearCount },
          ...(d.launchedThisYear != null ? [{ value: num(d.launchedThisYear), label: t.partenze.done(d.year) }] : []),
          { value: d.launches[0].rocket || d.launches[0].name, label: t.partenze.first(dayShort(d.launches[0].net)) },
        ],
        text: t.partenze.text,
        source: t.partenze.source(dayMonth(d.fetched)),
      };
    },
    beats: async (g) => {
      const d = await climate.launches(), soon = soonLaunches(d);
      g.showRockets(soon.list);
      g.showRocketYear((d.past ?? []) as Launch[]);
      const first = soon.list[0] ?? d.launches[0];
      // Where most of the year's launches left from: the camera looks there first.
      const busy = busiestPad((d.past ?? []) as Launch[]) ?? first;
      return [
        // The rockets of these days climbing from their pads, with where each is going.
        { shot: { lon: first.lon + 30, lat: first.lat * 0.6 + 8, dist: 2.4 }, drift: 0.6, hold: 4.4 },
        // Then the whole year at once: every launch of the last twelve months leaves its pad
        // at the same moment, and the planet turns to show them all.
        { shot: { lon: busy.lon + 25, lat: 24, dist: 3.9 }, seconds: 3, drift: 6, clear: true, part: 1, look: { rockets: 0, rocketYear: 1 } },
      ];
    },
    badges: async () => {
      const d = await climate.launches();
      return soonLaunches(d).list.slice(0, 7).map((l) => {
        const end = ascent(l)(1);
        const ll = vecToLonLat(end);
        const [rocket, mission] = l.name.split(' | ');
        return { lon: ll.lon, lat: ll.lat, altKm: (end.length() - 1) * 6371, title: mission ?? rocket, sub: `${dayShort(l.net)} · ${rocket} · ${t.orbits[l.orbit as keyof typeof t.orbits] ?? l.orbit}` };
      });
    },
  },
  {
    id: 'bolidi',
    credit: ['cneos'],
    kind: 'observed',
    mood: 'curious', sound: 'night',
    look: { sun: 'studio', clouds: 0, night: 0, dim: 0.72, desat: 0.8, atmo: 0.7, spots: 'fireballs', spotReplay: 6, bloom: 1.3 },
    duration: 18, hero: 0,
    narrate: async () => {
      const f = await fireballs();
      return t.bolidi.narrate({ count: num(f.count), year: f.first.slice(0, 4), kt: num(f.top[3]), topYear: f.top[0].slice(0, 4), falls: num(f.falls) });
    },
    detail: async () => {
      const f = await fireballs();
      return {
        facts: [
          { value: num(f.count), label: t.bolidi.count(f.first.slice(0, 4)) },
          { value: `${num(f.top[3])} kt`, label: t.bolidi.biggest(dayShort(f.top[0].slice(0, 10))) },
          { value: dayShort(f.last[0].slice(0, 10)), label: t.bolidi.latest },
        ],
        text: t.bolidi.text,
        source: t.bolidi.source,
      };
    },
    beats: async (g) => {
      const f = await fireballs();
      g.showMeteors(f.list);
      const b = f.list[f.biggestFall];
      return [
        // Every one in the order they came, the falls of those whose direction is known.
        { shot: { lon: 30, lat: 20, dist: 3.4 }, drift: 2.2, hold: 5.6 },
        // Then the largest of those, falling again and again, seen from the side.
        { shot: { lon: b[2] + 1, lat: b[1] - 4.5, dist: 0.22, tilt: 60 }, seconds: 4.3, drift: 0, part: 1, look: { meteorLoop: f.biggestFall } },
      ];
    },
    badges: async () => {
      const f = await fireballs(), b = f.list[f.biggestFall];
      return [{ lon: b[2], lat: b[1], altKm: b[4] ?? 30, title: t.spots.fireball(num(b[3])), sub: `${t.spots.fireballSub(dayShort(b[0].slice(0, 10)), b[4] == null ? null : num(b[4]))} · ${num(b[5] ?? 0, 1)} km/s` }];
    },
  },
  {
    id: 'passaggi',
    credit: ['cneos', 'horizons'],
    kind: 'computed',
    mood: 'curious',
    // The real path of the pass around the Earth, and the Moon's orbit for scale.
    look: { ...SKY, flyby: 1, reach: 400, clouds: 1, stars: 3.2 },
    duration: 18, hero: 1,
    narrate: async () => {
      const d = await climate.neo(), o = d.list[0];
      return t.passaggi.narrate({ name: o.name, day: dayMonth(o.time), km: num(Math.round((o.ld * KM_LD) / 1000) * 1000), ld: num(o.ld, 2) });
    },
    detail: async () => {
      const d = await climate.neo(), o = d.list[0];
      return {
        facts: [
          { value: num(d.list.length), label: t.passaggi.count },
          { value: `${num(o.kms, 1)} km/s`, label: t.passaggi.speed(o.name) },
          { value: `${num(o.ld, 2)}`, label: t.passaggi.distance },
        ],
        text: t.passaggi.text,
        source: t.passaggi.source(dayMonth(d.fetched)),
      };
    },
    beats: async (g) => {
      await g.loadFlyby();
      const p = g.flybyPoints(), d = await climate.neo(), o = d.list[0];
      if (!p) return [];
      const label = (v: Vector3, title: string, sub: string) => {
        const ll = vecToLonLat(v);
        return { lon: ll.lon, lat: ll.lat, altKm: (v.length() - 1) * 6371, title, sub };
      };
      // Beside the asteroid at its closest, the Earth beyond it; then with it along its path, out to
      // where the whole orbit of the Moon is in sight (engine/flyby.ts finds both places).
      const shift = g.rig.portrait ? 0.14 : 0.08, s = p.shots(g.rig.camera, g.rig.portrait, { near: shift, wide: shift });
      return [
        { shot: s.near, seconds: 5.5, hold: 1.6, frameShift: shift, portraitShift: shift, badges: [label(s.name, o.name, t.passaggi.closest(dayMonth(o.time), num(Math.round((o.ld * KM_LD) / 1000) * 1000)))] },
        { shot: s.wide, seconds: 7, part: 1, clear: true, frameShift: shift, portraitShift: shift },
        // The Moon has its name when it is in sight.
        { shot: s.wide, seconds: 0.5, drift: 0.05, frameShift: shift, portraitShift: shift, badges: [label(s.moon, t.passaggi.moon, t.passaggi.moonSub)] },
      ];
    },
  },
  {
    id: 'voyager',
    credit: ['horizons', 'nasa3d'],
    kind: 'computed',
    mood: 'open', sound: 'station',
    // From out there the Sun is only the brightest star: the globe's own (as large as from here) is not drawn.
    look: { ...SKY, sun: 'studio', stars: 4.4, clouds: 0, reach: 1400 },
    duration: 23, chart: 'voyager', chartAfter: 5, probe: true,
    narrate: async () => {
      const d = await climate.voyager();
      return t.voyager.narrate({ hours: num(d.v1.lightHours, 2), day: d.v1.lightDay ? dayMonth(d.v1.lightDay) : null });
    },
    detail: async () => {
      const d = await climate.voyager();
      return {
        facts: [
          { value: `${num(d.v1.au, 1)} ${t.charts.auShort}`, label: t.voyager.v1 },
          { value: `${num(d.v2.au, 1)} ${t.charts.auShort}`, label: t.voyager.v2 },
          { value: '1977', label: t.voyager.launched },
        ],
        text: t.voyager.text,
        source: t.voyager.source,
      };
    },
    beats: async (g) => {
      const d = await climate.voyager();
      const v1 = voyagerDir(d.v1, g.now);
      // Looking home from where Voyager 1 is: the Earth is lost in the light of the Sun, and the stars
      // around it are those that Voyager has there, Orion among them. One slow flight, then stillness.
      return [{ shot: { lon: v1.lon, lat: v1.lat, dist: 1200 }, seconds: 8, drift: 0.02, ...HOME }];
    },
  },
]);

/** Where a Voyager is in the sky, as the Earth-fixed direction the globe uses. */
function voyagerDir(v: { ra: number; dec: number }, now: Date) {
  const ra = v.ra * Math.PI / 180, dec = v.dec * Math.PI / 180;
  const dir = new Vector3(Math.cos(dec) * Math.cos(ra), Math.sin(dec), -Math.cos(dec) * Math.sin(ra)).applyAxisAngle(new Vector3(0, 1, 0), -gmst(now));
  return vecToLonLat(dir);
}

/** The launches of yesterday (the last two days); on a quiet day, the last three. */
/** The launches of these days: flown since yesterday, and planned for the next three days. */
function soonLaunches(d: { past?: Launch[]; launches: Launch[] }) {
  const now = Date.now();
  const flown = (d.past ?? []).filter((l) => now - Date.parse(l.net) < 2 * 86400e3).reverse();
  const coming = d.launches.filter((l) => Date.parse(l.net) >= now && Date.parse(l.net) - now < 3 * 86400e3);
  const list = [...flown, ...coming];
  return { list: list.length ? list : (d.past ?? []).slice(-3).reverse(), flown: flown.length, coming: coming.length };
}

/** The pad most of these launches left from. */
function busiestPad(list: Launch[]) {
  const n = new Map<string, { l: Launch; k: number }>();
  for (const l of list) { const key = `${l.lat},${l.lon}`; const e = n.get(key) ?? { l, k: 0 }; e.k++; n.set(key, e); }
  return [...n.values()].sort((a, b) => b.k - a.k)[0]?.l ?? null;
}

async function fireballs() {
  const d = (await loadSpots('fireballs')).data as { count: number; list: Fireball[] };
  const top = d.list.reduce((a, b) => (b[3] > a[3] ? b : a));
  // The largest of those whose fall can be drawn (velocity known).
  let biggestFall = -1;
  d.list.forEach((x, i) => { if (x[6] != null && (biggestFall < 0 || x[3] > d.list[biggestFall][3])) biggestFall = i; });
  return { list: d.list, count: d.list.length, first: d.list[0][0], last: d.list.at(-1)!, top, falls: d.list.filter((x) => x[6] != null).length, biggestFall: Math.max(0, biggestFall) };
}
