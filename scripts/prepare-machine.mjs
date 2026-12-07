// The data of the story "The threads of the world": the things people built to keep the world running.
//   plants   — every power station of the Global Power Plant Database v1.3 (WRI and partners,
//              June 2021, CC BY 4.0): place, capacity and primary fuel
//              → public/statistics/plants.json
//   airways  — scheduled air routes between airports as mapped by OpenFlights (June 2014, the
//              last full release; Open Database License) → public/statistics/airways.json
//   plates   — the boundaries of the tectonic plates, step by step, with the kind of each step
//              (Bird 2003, PB2002; GeoJSON by Hugo Ahlenius, ODC PDDL) → public/earth/plates.json
//   scans    — where the scans of the internet come from: the ten thousand addresses that
//              reached the most sensors of the SANS Internet Storm Center in the last thirty
//              days (DShield, CC BY-NC-SA), placed by city with the free DB-IP City Lite
//              database (CC BY 4.0), and the totals of the day before
//              → public/layers/scans.json
//              with the ports tried most that day and the count of flaws known to be used in
//              real attacks (CISA Known Exploited Vulnerabilities, public domain)
//   passengers — people carried by the world's airlines each year since 1970 (ICAO, through
//              the World Bank WDI, CC BY 4.0) → public/statistics/airpassengers.json
//   cables   — the submarine cables of TeleGeography's Submarine Cable Map (CC BY-NC-SA 3.0):
//              routes, landing points, length, year in service → public/statistics/cables.json
//   cyberwar — the Dyadic Cyber Incident Dataset v2.0 (Valeriano, Maness et al., Harvard Dataverse,
//              CC0): cyber incidents between rival states, 2000–2020, who started each and who was hit
//              → public/statistics/cyberwar.json
//   trade    — BACI (CEPII, Etalab 2.0): the seventy richest routes of six goods (coffee, cocoa, wheat,
//              crude oil, chips, smartphones) between countries in 2024 → public/statistics/trade.json
// Run by hand: node scripts/prepare-machine.mjs [plants] [airways] [plates] [passengers] [cables] [cyberwar] [trade] [scans]
// The daily workflow runs `scans` only; the others are refreshed by hand now and then.
// Needs `unzip` (plants). Downloads are kept in $UPARI_TMP (default: the system temp folder);
// the monthly DB-IP file in $DBIP_DIR when set, so the workflow can keep it between runs.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
    // Names for the large ones, and for the largest of each fuel whatever its size.
    const named = [];
    rows.forEach((r, i) => { if (r.mw >= 1000 || i === 0 || rows[i - 1].k !== r.k) named.push([i, r.name, r.country]); });
    // The country with the most capacity of each fuel: [country, GW].
    const lead = FUELS.map((_, k) => {
      const by = {};
      for (const r of rows) if (r.k === k) by[r.country] = (by[r.country] ?? 0) + r.mw / 1000;
      const [cc, x] = Object.entries(by).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
      return [cc, Math.round(x)];
    });
    write('statistics/plants.json', {
      source: 'Global Power Plant Database v1.3, World Resources Institute and partners', licence: 'CC BY 4.0', released: '2021-06-02',
      fuels: FUELS, gw: gw.map((x) => Math.round(x)), count, total: rows.length, lead,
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

  async passengers() {
    // People carried by the world's airlines, year by year (ICAO, through the World Bank).
    const res = await fetch('https://api.worldbank.org/v2/country/WLD/indicator/IS.AIR.PSGR?format=json&per_page=200', { headers: UA });
    if (!res.ok) throw new Error(`World Bank: ${res.status}`);
    const [meta, rows] = await res.json();
    const years = rows.filter((r) => r.value != null).map((r) => [Number(r.date), Math.round(r.value / 1e6)]).sort((a, b) => a[0] - b[0]);
    if (years.length < 40) throw new Error(`World Bank: only ${years.length} years of passengers`);
    write('statistics/airpassengers.json', {
      source: 'World Bank, World Development Indicators (IS.AIR.PSGR), from ICAO Civil Aviation Statistics of the World', licence: 'CC BY 4.0',
      updated: meta.lastupdated, unit: 'million passengers a year', years,
    });
  },

  async cables() {
    // TeleGeography's map: the routes as drawn by their cartographers, and a record per cable
    // (length, year in service, landings). About 700 small requests, half a second apart.
    const api = 'https://www.submarinecablemap.com/api/v3';
    const get = async (path) => {
      const res = await fetch(`${api}/${path}`, { headers: UA });
      if (!res.ok) throw new Error(`${res.status} ${path}`);
      return res.json();
    };
    const geo = await get('cable/cable-geo.json');
    const landing = await get('landing-point/landing-point-geo.json');
    const list = await get('cable/all.json');
    const info = new Map();
    for (const c of list) {
      try { info.set(c.id, await get(`cable/${c.id}.json`)); } catch (err) { console.warn(`cable ${c.id}: ${err.message}`); }
      await new Promise((ok) => setTimeout(ok, 500));
    }
    if (info.size < list.length * 0.9) throw new Error(`only ${info.size} of ${list.length} cable records`);
    const cables = [];
    for (const f of geo.features) {
      const id = f.properties.id, rec = info.get(id);
      if (!rec) continue;
      const km = Number(String(rec.length ?? '').replace(/[^0-9.]/g, '')) || null;
      const lines = f.geometry.coordinates.map((line) => line.map(([x, y]) => [r2(x), r2(y)]));
      const prev = cables.find((c) => c.id === id);
      if (prev) { prev.lines.push(...lines); continue; }
      cables.push({
        id, name: rec.name, color: f.properties.color, km, year: rec.rfs_year ?? null, planned: !!rec.is_planned,
        landings: (rec.landing_points ?? []).length, lines,
      });
    }
    const points = landing.features.map((f) => [r2(f.geometry.coordinates[0]), r2(f.geometry.coordinates[1])]);
    write('statistics/cables.json', {
      source: 'TeleGeography, Submarine Cable Map (submarinecablemap.com)', licence: 'CC BY-NC-SA 3.0',
      retrieved: new Date().toISOString().slice(0, 10), landings: points, cables,
    });
  },

  async cyberwar() {
    // DCID names each incident's pair of states and the initiator by its Correlates of War code.
    // Each state is placed at the label point of its country (not its capital), from our own map.
    const path = await download('https://dataverse.harvard.edu/api/access/datafile/6503190?format=original', 'dcid-2.0.csv', 60);
    const text = readFileSync(path, 'latin1');
    const rows = [];
    { // The whole file at once: a few cells run over several lines.
      let row = [], cur = '', quoted = false;
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
          if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') { row.push(cur); cur = ''; }
        else if (ch === '\n' || ch === '\r') {
          if (ch === '\r' && text[i + 1] === '\n') i++;
          row.push(cur); cur = ''; if (row.some((c) => c.trim())) rows.push(row); row = [];
        } else cur += ch;
      }
      if (cur || row.length) { row.push(cur); rows.push(row); }
    }
    const head = rows.shift().map((h) => h.trim());
    const col = (name) => { const i = head.indexOf(name); if (i < 0) throw new Error(`DCID: no column ${name}`); return i; };
    const [cA, cB, cName, cStart, cInit, cObj, cSev, cPair] = ['StateA', 'StateB', 'Name', 'interactionstartdate', 'initiator', 'cyber_objective', 'severity', 'Dyadpair'].map(col);
    // DCID state name → ISO code and Correlates of War code; a label point for the few our map lacks.
    const STATES = {
      'US': ['USA', 2], 'Canada': ['CAN', 20], 'UK': ['GBR', 200], 'France': ['FRA', 220], 'Germany': ['DEU', 255],
      'Poland': ['POL', 290], 'Russia': ['RUS', 365], 'Estonia': ['EST', 366], 'Lithuania': ['LTU', 368], 'Ukraine': ['UKR', 369],
      'Georgia': ['GEO', 372], 'Iran': ['IRN', 630], 'Turkey': ['TUR', 640], 'Iraq': ['IRQ', 645], 'Syria': ['SYR', 652],
      'Lebanon': ['LBN', 660], 'Israel': ['ISR', 666], 'Saudi Arabia': ['SAU', 670], 'Bahrain': ['BHR', 692, 50.56, 26.07],
      'Afghanistan': ['AFG', 700], 'China': ['CHN', 710], 'Taiwan': ['TWN', 713, 120.96, 23.7], 'N Korea': ['PRK', 731],
      'S Korea': ['KOR', 732], 'Japan': ['JPN', 740], 'India': ['IND', 750], 'Pakistan': ['PAK', 770], 'Vietnam': ['VNM', 816],
      'Singapore': ['SGP', 830, 103.82, 1.35], 'Philippines': ['PHL', 840], 'Australia': ['AUS', 900],
    };
    const map = JSON.parse(readFileSync(`${PUBLIC}statistics/countries.geojson`, 'utf8'));
    const where = new Map(map.features.map((f) => [f.properties.id, [r2(f.properties.longitude), r2(f.properties.latitude)]]));
    const states = [], index = new Map();
    const state = (raw) => {
      const name = raw.trim();
      if (index.has(name)) return index.get(name);
      const s = STATES[name];
      if (!s) throw new Error(`DCID: unknown state "${name}"`);
      const at = s[2] !== undefined ? [s[2], s[3]] : where.get(s[0]);
      if (!at) throw new Error(`DCID: no label point for ${s[0]}`);
      index.set(name, states.length);
      states.push([s[0], s[1], at[0], at[1]]);
      return states.length - 1;
    };
    const incidents = [];
    for (const r of rows) {
      const a = state(r[cA]), b = state(r[cB]);
      const init = Number(r[cInit]);
      // The initiator is one of the pair; the arc runs from it to the other.
      const from = states[a][1] === init ? a : states[b][1] === init ? b : -1;
      if (from < 0) { console.warn(`DCID: initiator ${init} not in pair ${r[cPair]} (${r[cName].trim()})`); continue; }
      const year = Number(String(r[cStart]).trim().split('/').pop());
      if (!(year >= 1990 && year <= 2030)) { console.warn(`DCID: bad date ${r[cStart]}`); continue; }
      incidents.push([year, from, from === a ? b : a, Number(r[cObj]) || 0, Number(r[cSev]) || 0, r[cName].trim().replace(/\s+/g, ' ')]);
    }
    incidents.sort((x, y) => x[0] - y[0]);
    if (incidents.length < 400) throw new Error(`DCID: only ${incidents.length} incidents`);
    write('statistics/cyberwar.json', {
      source: 'Dyadic Cyber Incident Dataset v2.0 (Valeriano, Maness et al.), Harvard Dataverse, doi:10.7910/DVN/CQOMYV',
      licence: 'CC0 1.0', retrieved: new Date().toISOString().slice(0, 10),
      // objective: 1 disruption, 2 short-term espionage, 3 long-term espionage, 4 degradation; severity 1–10.
      states, incidents,
    });
  },

  async trade() {
    // BACI (CEPII, Etalab 2.0): every flow of goods between two countries in a year, by product.
    // Six everyday goods, each with its largest routes, and the world's total of all goods.
    const zip = await download('https://www.cepii.fr/DATA_DOWNLOAD/baci/data/BACI_HS22_V202601.zip', 'BACI_HS22_V202601.zip', 400);
    const YEAR = 2024;
    const file = `BACI_HS22_Y${YEAR}_V202601.csv`;
    if (!existsSync(join(TMP, file))) execFileSync('unzip', ['-o', '-q', zip, file, 'country_codes_V202601.csv', '-d', TMP]);
    // key, HS prefixes. Order is the order of the colours in lines.ts (GOOD_COLORS).
    const GOODS = [
      ['coffee', ['0901']], ['cocoa', ['1801']], ['wheat', ['1001']],
      ['oil', ['2709']], ['chips', ['8542']], ['phones', ['851713']],
    ];
    const iso = new Map();
    for (const line of readFileSync(join(TMP, 'country_codes_V202601.csv'), 'utf8').split('\n').slice(1)) {
      const f = csv(line);
      if (f.length >= 4) iso.set(f[0], f[3]);
    }
    // BACI files Taiwan as "Other Asia, n.e.s." (S19).
    const ALIAS = { S19: 'TWN' };
    // Label points for the places our map has no shape for.
    const FIXED = { TWN: [120.96, 23.7], HKG: [114.17, 22.32], SGP: [103.82, 1.35], MAC: [113.55, 22.19], BHR: [50.56, 26.07], MLT: [14.44, 35.9] };
    const map = JSON.parse(readFileSync(`${PUBLIC}statistics/countries.geojson`, 'utf8'));
    const where = new Map(map.features.map((f) => [f.properties.id, [r2(f.properties.longitude), r2(f.properties.latitude)]]));
    const pairs = GOODS.map(() => new Map());
    let total = 0;
    const rl = createInterface({ input: createReadStream(join(TMP, file)), crlfDelay: Infinity });
    let first = true;
    for await (const line of rl) {
      if (first) { first = false; continue; }
      const [, i, j, k, v, q] = line.split(',');
      const value = Number(v);
      if (!(value > 0)) continue;
      total += value;
      const g = GOODS.findIndex(([, hs]) => hs.some((p) => k.startsWith(p)));
      if (g < 0) continue;
      const key = `${i}-${j}`;
      const cur = pairs[g].get(key) ?? [0, 0];
      cur[0] += value; cur[1] += Number(q) || 0;
      pairs[g].set(key, cur);
    }
    const places = [], index = new Map();
    const place = (code) => {
      const c = ALIAS[iso.get(code)] ?? iso.get(code);
      if (!c) return -1;
      if (index.has(c)) return index.get(c);
      const at = FIXED[c] ?? where.get(c);
      if (!at) return -1;
      index.set(c, places.length);
      places.push([c, at[0], at[1]]);
      return places.length - 1;
    };
    const goods = GOODS.map(([key, hs], g) => {
      const all = [...pairs[g]].sort((a, b) => b[1][0] - a[1][0]);
      const value = all.reduce((s, x) => s + x[1][0], 0), tonnes = all.reduce((s, x) => s + x[1][1], 0);
      // By exporter: the largest one's share of the whole.
      const byFrom = new Map();
      for (const [p, [v]] of all) { const f = p.split('-')[0]; byFrom.set(f, (byFrom.get(f) ?? 0) + v); }
      const lead = [...byFrom].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f, v]) => [ALIAS[iso.get(f)] ?? iso.get(f), Math.round(v)]);
      const flows = [];
      for (const [p, [v, q]] of all) {
        if (flows.length >= 70) break;
        const [i, j] = p.split('-');
        const a = place(i), b = place(j);
        if (a < 0 || b < 0 || a === b) continue;
        flows.push([a, b, Math.round(v), Math.round(q)]);
      }
      console.log(`${key}: ${all.length} routes, ${(value / 1e6).toFixed(1)} bn USD, ${(tonnes / 1e6).toFixed(1)} Mt, ${flows.length} kept`);
      return { key, hs, value: Math.round(value), tonnes: Math.round(tonnes), routes: all.length, lead, flows };
    });
    console.log(`all goods: ${(total / 1e9).toFixed(2)} trillion USD`);
    write('statistics/trade.json', {
      source: 'BACI, CEPII (Gaulier and Zignago 2010), version 202601, HS 2022', licence: 'Etalab Open Licence 2.0',
      year: YEAR, retrieved: new Date().toISOString().slice(0, 10),
      // Values in thousands of US dollars, quantities in tonnes.
      total: Math.round(total), places, goods,
    });
  },

  async scans() {
    // Yesterday (UTC): the last full day of reports, for the totals and the ports.
    const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    // The sources are DShield's running summary of the last thirty days, sorted by the number
    // of sensors each address reached; the API takes no day for this sorting.
    const res = await fetch('https://isc.sans.edu/api/sources/attacks/10000?json', { headers: UA });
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
    // The doors tried most: the ten ports with the most reports of the day.
    const portRows = await fetch(`https://isc.sans.edu/api/topports/records/10/${day}?json`, { headers: UA }).then((r) => r.json()).catch(() => ({}));
    const ports = Object.values(portRows).filter((x) => x && Number(x.targetport) > 0 && Number(x.records) > 0)
      .map((x) => [Number(x.targetport), Number(x.records), Number(x.sources)]).sort((a, b) => b[1] - a[1]).slice(0, 10);
    // The flaws known to be used in real attacks (CISA's catalogue, United States, public domain).
    // When CISA does not answer, the figures already published stay.
    let kev = null;
    try {
      const k = await fetch('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', { headers: UA }).then((r) => r.json());
      const year = day.slice(0, 4), since = new Date(Date.parse(day) - 29 * 864e5).toISOString().slice(0, 10);
      const v = k.vulnerabilities;
      if (!Array.isArray(v) || v.length < 1000) throw new Error('short catalogue');
      kev = {
        released: String(k.dateReleased).slice(0, 10), total: v.length, year: Number(year),
        thisYear: v.filter((x) => x.dateAdded.startsWith(year)).length,
        month: v.filter((x) => x.dateAdded >= since && x.dateAdded <= day).length,
        ransomware: v.filter((x) => x.knownRansomwareCampaignUse === 'Known').length,
      };
    } catch (err) {
      console.warn(`CISA KEV: ${err.message}`);
      try { kev = JSON.parse(readFileSync(`${PUBLIC}layers/scans.json`, 'utf8')).kev ?? null; } catch { /* none yet */ }
    }
    const list = [...cities.values()].sort((a, b) => b.reports - a.reports);
    const byCountry = {};
    for (const c of list) byCountry[c.cc] = (byCountry[c.cc] ?? 0) + c.ips;
    write('layers/scans.json', {
      source: 'SANS Internet Storm Center / DShield (the sources that reached the most sensors in the last 30 days; totals and ports of the day); places from DB-IP City Lite; exploited flaws from CISA KEV', licence: 'CC BY-NC-SA (DShield), CC BY 4.0 (DB-IP), CC0 1.0 (CISA)',
      date: day, day: summary ? { records: Number(summary.records), sources: Number(summary.sources), sensors: Number(summary.targets) } : null,
      asked: src.length, sources: placed, reports: list.reduce((s, c) => s + c.reports, 0), countries: Object.keys(byCountry).length,
      top: Object.entries(byCountry).sort((a, b) => b[1] - a[1]).slice(0, 5),
      ports, kev,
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
