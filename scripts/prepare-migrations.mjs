// The journeys of animals tagged by researchers, for the chapter on migrations in "Nature".
//
//   Arctic tern, Greenland 2007–08 (Egevang et al., OBIS-SEAMAP, CC BY-NC 4.0)
//   Hudsonian godwit, Chiloé 2019–21 (Linscott et al., Movebank Data Repository, CC0)
//   Bar-tailed godwit, New Zealand 2013–14 (Battley, Lisovski, Conklin, Movebank, CC BY 4.0)
//   Humpback whale, eastern Australia 2008–11 (Andrews-Goff et al., Movebank, CC0)
//   Green turtle, Chagos 2012–19 (Hays, Esteban, Rattray, Movebank, CC0)
//   Southern elephant seal, Kerguelen (IMOS Animal Tracking Facility, AODN, CC BY 4.0)
//   → public/statistics/migrations.json
//
// Each journey is cut to its first 300 days, thinned to a position every few hours, cleaned of
// fixes that would need an impossible speed, and for the tern (light-level geolocators, about
// ±185 km) smoothed with a five-day running median and a nine-day running mean. The facts on the page are computed here.
// Run by hand: node scripts/prepare-migrations.mjs   (needs `unzip`)

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PUBLIC = new URL('../public/', import.meta.url).pathname;
const TMP = process.env.UPARI_TMP || join(tmpdir(), 'upari-migrations');
mkdirSync(TMP, { recursive: true });
const UA = { 'User-Agent': 'Upari/1.3 (+https://upari.earth)' };
const r2 = (x) => Math.round(x * 100) / 100;
const DAYS = 300;

async function download(url, name) {
  const path = join(TMP, name);
  if (existsSync(path) && statSync(path).size > 1000) return path;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  writeFileSync(path + '.part', Buffer.from(await res.arrayBuffer()));
  renameSync(path + '.part', path);
  return path;
}
const movebank = (uuid) => `https://datarepository.movebank.org/server/api/core/bitstreams/${uuid}/content`;

/** A CSV or TSV file as objects, one per row (quoted fields with commas are handled). */
function table(path, sep = ',') {
  const text = readFileSync(path, 'utf8').replace(/^﻿/, '');
  const rows = [];
  let row = [], cur = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += ch;
    } else if (ch === '"' && cur === '') quoted = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.length > 1) rows.push(row);
      row = [];
    } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); if (row.length > 1) rows.push(row); }
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const RAD = Math.PI / 180;
function km(a, b) {
  const dLat = (b[1] - a[1]) * RAD, dLon = (b[0] - a[0]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const time = (s) => Date.parse(s.includes('T') || s.endsWith('Z') ? s : `${s.replace(' ', 'T')}Z`);

/**
 * Fixes [time ms, lon, lat] grouped by animal → tracks: sorted, cleaned of fixes reached at more
 * than `maxKmh`, cut to the first 300 days, one every `everyH` hours.
 */
function tracks(fixes, { maxKmh, everyH }) {
  const by = new Map();
  for (const [id, t, lon, lat] of fixes) {
    if (!Number.isFinite(t) || !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90) continue;
    if (!by.has(id)) by.set(id, []);
    by.get(id).push([t, lon, lat]);
  }
  const out = [];
  for (const [id, list] of by) {
    list.sort((a, b) => a[0] - b[0]);
    const kept = [];
    for (const f of list) {
      const last = kept[kept.length - 1];
      if (last) {
        const h = (f[0] - last[0]) / 36e5;
        if (h <= 0) continue;
        if (km([last[1], last[2]], [f[1], f[2]]) / h > maxKmh) continue;
        if (h < everyH) continue;
      }
      if (kept.length && f[0] - kept[0][0] > DAYS * 864e5) break;
      kept.push(f);
    }
    if (kept.length >= 5) out.push({ id, fixes: kept });
  }
  return out;
}

/** The farthest any animal got from where its track starts. */
function farthest(list) {
  let best = null;
  for (const tr of list) {
    const s = [tr.fixes[0][1], tr.fixes[0][2]];
    for (const f of tr.fixes) {
      const d = km(s, [f[1], f[2]]);
      if (!best || d > best.km) best = { id: tr.id, km: Math.round(d), days: Math.round((f[0] - tr.fixes[0][0]) / 864e5), from: s.map(r2), to: [r2(f[1]), r2(f[2])] };
    }
  }
  return best;
}

/** The longest run of fixes moving at 15 km/h or more with no gap over 36 h: a flight without a stop. */
function longestFlight(list) {
  let best = null;
  for (const tr of list) {
    const f = tr.fixes;
    let start = 0;
    for (let i = 1; i <= f.length; i++) {
      const moving = i < f.length && (f[i][0] - f[i - 1][0]) / 36e5 <= 36
        && km([f[i - 1][1], f[i - 1][2]], [f[i][1], f[i][2]]) / ((f[i][0] - f[i - 1][0]) / 36e5) >= 15;
      if (moving) continue;
      if (i - 1 > start) {
        const a = [f[start][1], f[start][2]], b = [f[i - 1][1], f[i - 1][2]];
        const d = km(a, b);
        if (!best || d > best.km) best = { id: tr.id, km: Math.round(d), hours: Math.round((f[i - 1][0] - f[start][0]) / 36e5), from: a.map(r2), to: b.map(r2), date: new Date(f[start][0]).toISOString().slice(0, 10) };
      }
      start = i;
    }
  }
  return best;
}

const species = [];
const add = (key, list, fact, extra = {}) => {
  const out = list.map((tr) => {
    const t0 = tr.fixes[0][0];
    return { id: tr.id, pts: tr.fixes.map(([t, lon, lat]) => [r2(lon), r2(lat), Math.round((t - t0) / 864e4) / 10]) };
  });
  species.push({ key, animals: out.length, fixes: out.reduce((s, x) => s + x.pts.length, 0), fact, ...extra, tracks: out });
  console.log(`${key}: ${out.length} animals, ${species.at(-1).fixes} positions`, JSON.stringify(fact));
};
const mb = (rows, filter = () => true) => rows
  .filter((r) => r.visible !== 'false' && filter(r))
  .map((r) => [r['individual-local-identifier'], time(r.timestamp), Number(r['location-long']), Number(r['location-lat'])]);

// Arctic tern: geolocators, about two positions a day; daily medians, then a five-day running median.
{
  const zip = await download('https://ipt.env.duke.edu/archive.do?r=zd_705', 'arctic-tern.zip');
  const dir = join(TMP, 'arctic-tern');
  mkdirSync(dir, { recursive: true });
  execFileSync('unzip', ['-o', '-q', zip, 'occurrence.txt', '-d', dir]);
  const rows = table(join(dir, 'occurrence.txt'), '\t');
  const by = new Map();
  for (const r of rows) {
    const t = time(r.eventDate), lon = Number(r.decimalLongitude), lat = Number(r.decimalLatitude);
    if (!Number.isFinite(t) || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const key = `${r.organismID}|${Math.floor(t / 864e5)}`;
    if (!by.has(key)) by.set(key, { id: r.organismID, day: Math.floor(t / 864e5), lon: [], lat: [] });
    by.get(key).lon.push(lon); by.get(key).lat.push(lat);
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const birds = new Map();
  for (const d of by.values()) {
    if (!birds.has(d.id)) birds.set(d.id, []);
    birds.get(d.id).push({ day: d.day, lon: med(d.lon), lat: med(d.lat) });
  }
  const fixes = [];
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const [id, days] of birds) {
    days.sort((a, b) => a.day - b.day);
    // A five-day running median against the outliers, then a nine-day running mean against the
    // staircase that a geolocator's day-by-day error draws. The terns stay in the Atlantic and the
    // Indian Ocean, far from the date line, so longitudes can be averaged as they are.
    const m = days.map((d) => {
      const win = days.filter((x) => Math.abs(x.day - d.day) <= 2);
      return { day: d.day, lon: med(win.map((x) => x.lon)), lat: med(win.map((x) => x.lat)) };
    });
    for (const d of m) {
      const win = m.filter((x) => Math.abs(x.day - d.day) <= 4);
      fixes.push([id, d.day * 864e5, mean(win.map((x) => x.lon)), mean(win.map((x) => x.lat))]);
    }
  }
  const list = tracks(fixes, { maxKmh: 60, everyH: 47 });
  add('tern', list, farthest(list));
}

// Hudsonian godwit: GPS, a few positions a day; the flights without a stop.
{
  const rows = table(await download(movebank('75f1d579-dc16-45b1-9135-cc62a419ac74'), 'hudsonian-godwit-gps.csv'));
  const list = tracks(mb(rows, (r) => r['manually-marked-outlier'] !== 'true' && r['import-marked-outlier'] !== 'true'), { maxKmh: 120, everyH: 1 });
  add('hudsonian', list, longestFlight(list));
}

// Bar-tailed godwit: only the places where the birds stopped (geolocators); the legs between
// them are drawn as straight lines over the sphere, and the longest one is the fact.
{
  const rows = table(await download(movebank('c1908560-b8b8-4fc4-8b76-d2fbbf7beee9'), 'bartailed-godwit.csv'));
  const by = new Map();
  for (const r of rows.filter((x) => x.visible !== 'false')) {
    const id = r['individual-local-identifier'];
    if (!by.has(id)) by.set(id, []);
    by.get(id).push({ arrive: time(r['start-timestamp'] || r.timestamp), leave: time(r['end-timestamp'] || r.timestamp), lon: Number(r['location-long']), lat: Number(r['location-lat']) });
  }
  const fixes = [];
  let leg = null;
  for (const [id, stops] of by) {
    stops.sort((a, b) => a.arrive - b.arrive);
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      fixes.push([id, s.arrive, s.lon, s.lat]);
      if (s.leave > s.arrive) fixes.push([id, s.leave, s.lon, s.lat]);
      const n = stops[i + 1];
      if (n) {
        const d = km([s.lon, s.lat], [n.lon, n.lat]);
        if (!leg || d > leg.km) leg = { id, km: Math.round(d), days: Math.round((n.arrive - s.leave) / 864e5), from: [r2(s.lon), r2(s.lat)], to: [r2(n.lon), r2(n.lat)], date: new Date(s.leave).toISOString().slice(0, 10) };
      }
    }
  }
  add('bartailed', tracks(fixes, { maxKmh: 200, everyH: 0 }), leg);
}

// Humpback whale: the positions modelled by the authors (a state-space model over Argos fixes).
{
  const rows = table(await download(movebank('aca1254b-7574-4677-a4d0-5fc23415859f'), 'humpback.csv'));
  const list = tracks(mb(rows, (r) => r.modelled === 'true'), { maxKmh: 20, everyH: 12 });
  add('humpback', list, farthest(list));
}

// Green turtle: GPS.
{
  const rows = table(await download(movebank('f6a7d086-a4e3-434f-bbce-6ba9022543e3'), 'green-turtle-gps.csv'));
  const list = tracks(mb(rows), { maxKmh: 10, everyH: 24 });
  add('turtle', list, farthest(list));
}

// Southern elephant seal: IMOS quality-controlled positions every six hours (state-space model).
{
  const url = 'https://geoserver-123.aodn.org.au/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=imos:aatams_sattag_qc_dm_ssm_data&outputFormat=csv&propertyName=sattag_program,device_id,common_name,release_site,age_class,sex,timestamp,qc_ssm_lon,qc_ssm_lat';
  const rows = table(await download(url, 'imos-ssm.csv'));
  const seals = rows.filter((r) => r.common_name === 'Southern elephant seal')
    .map((r) => [r.device_id, time(r.timestamp), Number(r.qc_ssm_lon), Number(r.qc_ssm_lat)]);
  // One tag starts with a position far from any island: its first fix is dropped by the speed filter.
  const list = tracks(seals, { maxKmh: 15, everyH: 48 });
  add('seal', list, farthest(list), { release: [...new Set(rows.filter((r) => r.common_name === 'Southern elephant seal').map((r) => r.release_site))] });
}

const file = `${PUBLIC}statistics/migrations.json`;
// Each track: [lon, lat, days since its first position].
writeFileSync(file + '.part', JSON.stringify({ retrieved: new Date().toISOString().slice(0, 10), days: DAYS, species }));
renameSync(file + '.part', file);
console.log(`wrote statistics/migrations.json: ${(statSync(file).size / 1024).toFixed(0)} KB`);
