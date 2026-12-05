// The data of the story "The machine": the things people built to keep the world running.
//   plants   — every power station of the Global Power Plant Database v1.3 (WRI and partners,
//              June 2021, CC BY 4.0): place, capacity and primary fuel
//              → public/statistics/plants.json
//   airways  — scheduled air routes between airports as mapped by OpenFlights (June 2014, the
//              last full release; Open Database License) → public/statistics/airways.json
//   plates   — the boundaries of the tectonic plates, step by step, with the kind of each step
//              (Bird 2003, PB2002; GeoJSON by Hugo Ahlenius, ODC PDDL) → public/earth/plates.json
//   scans    — where yesterday's most insistent scans of the internet came from: the top
//              sources seen by the sensors of the SANS Internet Storm Center (DShield,
//              CC BY-NC-SA), placed by city with the free DB-IP City Lite database (CC BY 4.0)
//              → public/layers/scans.json
// Run by hand: node scripts/prepare-machine.mjs [plants] [airways] [plates] [scans]
// The daily workflow runs `scans` only; the other three are releases that no longer change.
// Needs `unzip` (plants). Downloads are kept in $UPARI_TMP (default: the system temp folder);
// the monthly DB-IP file in $DBIP_DIR when set, so the workflow can keep it between runs.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PUBLIC = new URL('../public/', import.meta.url).pathname;
const TMP = process.env.UPARI_TMP || join(tmpdir(), 'upari-machine');
mkdirSync(TMP, { recursive: true });
const UA = { 'User-Agent': 'Upari/1.3 (+https://upari.earth)' };
const write = (file, obj) => { writeFileSync(`${PUBLIC}${file}.part`, JSON.stringify(obj)); renameSync(`${PUBLIC}${file}.part`, `${PUBLIC}${file}`); console.log(`wrote ${file}: ${(statSync(PUBLIC + file).size / 1024).toFixed(0)} KB`); };
const r2 = (x) => Math.round(x * 100) / 100;

async function download(url, name, maxAgeDays = 20, dir = TMP) {
  const path = join(dir, name);
  if (existsSync(path) && Date.now() - statSync(path).mtimeMs < maxAgeDays * 864e5 && statSync(path).size > 1000) return path;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  writeFileSync(path + '.part', Buffer.from(await res.arrayBuffer()));
  renameSync(path + '.part', path);
  return path;
}

/** One CSV line into fields (quotes, doubled quotes, commas inside quotes). */
function csv(line) {
  const out = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

const km = (a, b) => {
  const R = Math.PI / 180, s = Math.sin(a[1] * R) * Math.sin(b[1] * R) + Math.cos(a[1] * R) * Math.cos(b[1] * R) * Math.cos((a[0] - b[0]) * R);
  return Math.acos(Math.min(1, Math.max(-1, s))) * 6371;
};

const JOBS = {
  async plants() {
    const zip = await download('https://wri-dataportal-prod.s3.amazonaws.com/manual/global_power_plant_database_v_1_3.zip', 'gppd-1.3.zip', 400);
    const text = execFileSync('unzip', ['-p', zip, 'global_power_plant_database.csv'], { maxBuffer: 64 << 20 }).toString('utf8');
    const [head, ...lines] = text.split(/\r?\n/).filter(Boolean);
    const col = Object.fromEntries(csv(head).map((h, i) => [h, i]));
    // The fuels the story tells apart; the rarer ones are told together.
    const FUELS = ['Coal', 'Gas', 'Oil', 'Nuclear', 'Hydro', 'Wind', 'Solar', 'Other'];
    const GROUP = { Petcoke: 'Coal', Cogeneration: 'Gas', 'Wave and Tidal': 'Hydro' };
    const gw = FUELS.map(() => 0), count = FUELS.map(() => 0);
    const rows = [];
    for (const line of lines) {
      const f = csv(line);
      const mw = Number(f[col.capacity_mw]), lat = Number(f[col.latitude]), lon = Number(f[col.longitude]);
      if (!(mw > 0) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const fuel = Math.max(0, FUELS.indexOf(GROUP[f[col.primary_fuel]] ?? f[col.primary_fuel]));
      const k = FUELS.includes(GROUP[f[col.primary_fuel]] ?? f[col.primary_fuel]) ? fuel : FUELS.length - 1;
      gw[k] += mw / 1000; count[k]++;
      rows.push({ lon: r2(lon), lat: r2(lat), mw: Math.round(mw * 10) / 10, k, name: f[col.name], country: f[col.country] });
    }
    // Fuel by fuel, the largest first: the order in which the story lights them.
    rows.sort((a, b) => a.k - b.k || b.mw - a.mw);
    const named = [];
    rows.forEach((r, i) => { if (r.mw >= 1000) named.push([i, r.name, r.country]); });
    write('statistics/plants.json', {
      source: 'Global Power Plant Database v1.3, World Resources Institute and partners', licence: 'CC BY 4.0', released: '2021-06-02',
      fuels: FUELS, gw: gw.map((x) => Math.round(x)), count, total: rows.length,
      list: rows.map((r) => [r.lon, r.lat, r.mw, r.k]), named,
    });
  },

  async airways() {
    const base = 'https://raw.githubusercontent.com/jpatokal/openflights/master/data/';
    const [ap, rt] = await Promise.all([download(base + 'airports.dat', 'airports.dat', 400), download(base + 'routes.dat', 'routes.dat', 400)]);
    const read = (p) => execFileSync('cat', [p], { maxBuffer: 64 << 20 }).toString('utf8').split(/\r?\n/).filter(Boolean).map(csv);
    const airports = new Map();
    for (const f of read(ap)) {
      const lat = Number(f[6]), lon = Number(f[7]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      airports.set(f[0], { name: f[1], city: f[2], country: f[3], iata: f[4] === '\\N' ? '' : f[4], lon, lat, degree: 0, k: -1 });
    }
    const pairs = new Map();
    for (const f of read(rt)) {
      const a = airports.get(f[3]), b = airports.get(f[5]);
      // Direct flights between airports with an IATA code: the records without one are often misplaced.
      if (!a || !b || a === b || f[7] !== '0' || !a.iata || !b.iata) continue;
      const key = f[3] < f[5] ? `${f[3]}|${f[5]}` : `${f[5]}|${f[3]}`;
      if (!pairs.has(key)) pairs.set(key, [a, b]);
    }
    for (const [a, b] of pairs.values()) { a.degree++; b.degree++; }
    const used = [...airports.values()].filter((a) => a.degree > 0).sort((a, b) => b.degree - a.degree);
    used.forEach((a, i) => { a.k = i; });
    let longest = null;
    const routes = [];
    for (const [a, b] of pairs.values()) {
      routes.push(a.k, b.k);
      const d = km([a.lon, a.lat], [b.lon, b.lat]);
      if (!longest || d > longest.km) longest = { km: Math.round(d), a: a.k, b: b.k };
    }
    write('statistics/airways.json', {
      source: 'OpenFlights route and airport databases', licence: 'ODbL 1.0', asOf: '2014-06',
      airports: used.map((a) => [r2(a.lon), r2(a.lat), a.degree, a.iata, a.city, a.country]),
      routes, count: pairs.size, longest,
    });
  },

  async plates() {
    const file = await download('https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_steps.json', 'pb2002-steps.json', 400);
    const d = JSON.parse(execFileSync('cat', [file], { maxBuffer: 64 << 20 }).toString('utf8'));
    // Spreading (ridges and rifts), converging (subduction and collision), sliding past (transforms).
    const KIND = { OSR: 0, CRB: 0, SUB: 1, OCB: 1, CCB: 1, OTF: 2, CTF: 2 };
    // The model comes in steps of a kilometre or so: joined here into stretches of about 40 km
    // of the same kind, which is all a globe can show.
    const steps = [], lengths = [0, 0, 0];
    let run = null; // { k, from, to, km }
    const flush = () => { if (run) steps.push([Math.round(run.from[0] * 100), Math.round(run.from[1] * 100), Math.round(run.to[0] * 100), Math.round(run.to[1] * 100), run.k]); run = null; };
    for (const f of d.features) {
      const k = KIND[f.properties.STEPCLASS];
      if (k == null) { flush(); continue; }
      const line = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates.flat() : f.geometry.coordinates;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i];
        if (Math.abs(a[0] - b[0]) > 180) { flush(); continue; } // a step across the date line is drawn by its neighbours
        const len = km(a, b);
        lengths[k] += len;
        if (run && (run.k !== k || km(run.to, a) > 2)) flush();
        if (!run) run = { k, from: a, to: b, km: len }; else { run.to = b; run.km += len; }
        if (run.km >= 40) flush();
      }
    }
    flush();
    write('earth/plates.json', {
      source: 'Bird, P. (2003), An updated digital model of plate boundaries (PB2002); GeoJSON by Hugo Ahlenius, Nordpil', licence: 'ODC PDDL',
      kinds: ['spreading', 'converging', 'sliding'], km: lengths.map((x) => Math.round(x)), steps,
    });
  },

  async scans() {
    // Yesterday (UTC): the last full day of reports.
    const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    const res = await fetch(`https://isc.sans.edu/api/sources/attacks/10000/${day}?json`, { headers: UA });
    if (!res.ok) throw new Error(`DShield: ${res.status}`);
    const src = (await res.json()).filter((s) => /^\d+\.\d+\.\d+\.\d+$/.test(s.ip));
    if (src.length < 500) throw new Error(`DShield: only ${src.length} sources`);
    // The whole day, as the Storm Center counts it: reports, sources and the sensors that sent them.
    const days = await fetch(`https://isc.sans.edu/api/dailysummary/${day}/${day}?json`, { headers: UA }).then((r) => r.json()).catch(() => []);
    const summary = days.find?.((x) => x.date === day) ?? null;
    const toInt = (ip) => ip.split('.').reduce((n, p) => n * 256 + Number(p), 0);
    const want = src.map((s) => ({ n: toInt(s.ip), reports: Number(s.count) || 0, targets: Number(s.attacks) || 0 })).sort((a, b) => a.n - b.n);
    // DB-IP City Lite of this month (or the last one, early in the month): rows sorted by address.
    // One download a month: the file is kept and used again until the next one is out.
    const dbDir = process.env.DBIP_DIR || TMP;
    mkdirSync(dbDir, { recursive: true });
    let db = null;
    for (const back of [0, 1]) {
      const m = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - back, 1)).toISOString().slice(0, 7);
      try { db = await download(`https://download.db-ip.com/free/dbip-city-lite-${m}.csv.gz`, `dbip-city-lite-${m}.csv.gz`, 70, dbDir); break; } catch (err) { console.warn(String(err)); }
    }
    if (!db) throw new Error('DB-IP City Lite unavailable');
    // Only the month in use stays in the folder.
    for (const f of readdirSync(dbDir)) if (/^dbip-city-lite-.*\.csv\.gz(\.part)?$/.test(f) && join(dbDir, f) !== db) rmSync(join(dbDir, f), { force: true });
    const cities = new Map();
    let k = 0, placed = 0;
    const rl = createInterface({ input: createReadStream(db).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const line of rl) {
      if (k >= want.length) break;
      const first = line.indexOf(','), second = line.indexOf(',', first + 1);
      if (line.lastIndexOf(':', first) >= 0) break; // IPv6 follows IPv4
      const end = toInt(line.slice(first + 1, second));
      if (end < want[k].n) continue;
      const start = toInt(line.slice(0, first));
      const f = csv(line);
      while (k < want.length && want[k].n <= end) {
        const w = want[k++];
        if (w.n < start) continue;
        const lat = Number(f[6]), lon = Number(f[7]);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        const key = `${f[3]}|${f[5]}`;
        const c = cities.get(key) ?? { lon: r2(lon), lat: r2(lat), ips: 0, reports: 0, targets: 0, cc: f[3], city: f[5] };
        c.ips++; c.reports += w.reports; c.targets = Math.max(c.targets, w.targets);
        cities.set(key, c); placed++;
      }
    }
    rl.close();
    // A database that places too few addresses is a broken download: keep the published day.
    if (placed < src.length * 0.8) throw new Error(`DB-IP placed only ${placed} of ${src.length} addresses`);
    if (!summary || !(Number(summary.records) > 0)) throw new Error(`DShield: no summary of ${day}`);
    const list = [...cities.values()].sort((a, b) => b.reports - a.reports);
    const byCountry = {};
    for (const c of list) byCountry[c.cc] = (byCountry[c.cc] ?? 0) + c.ips;
    write('layers/scans.json', {
      source: 'SANS Internet Storm Center / DShield (top sources of the day); places from DB-IP City Lite', licence: 'CC BY-NC-SA (DShield), CC BY 4.0 (DB-IP)',
      date: day, day: summary ? { records: Number(summary.records), sources: Number(summary.sources), sensors: Number(summary.targets) } : null,
      asked: src.length, sources: placed, reports: list.reduce((s, c) => s + c.reports, 0), countries: Object.keys(byCountry).length,
      top: Object.entries(byCountry).sort((a, b) => b[1] - a[1]).slice(0, 5),
      list: list.map((c) => [c.lon, c.lat, c.ips, c.reports, c.cc, c.city]),
    });
  },
};

const which = process.argv.slice(2);
let failed = false;
for (const id of which.length ? which : Object.keys(JOBS)) {
  if (!JOBS[id]) { console.error(`unknown job: ${id}`); failed = true; continue; }
  try { await JOBS[id](); } catch (err) { console.error(`${id}: ${err.message}`); failed = true; }
}
process.exitCode = failed ? 1 : 0;
