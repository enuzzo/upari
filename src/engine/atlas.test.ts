/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ATLAS, atlasN, atlasRise, type AtlasId } from './atlas';

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../public/statistics/${file}.json`, import.meta.url), 'utf8'));
type Series = Record<string, (number | null)[]>;

describe('the scales of the atlas', () => {
  it('places a value between the ends of a linear scale', () => {
    expect(atlasN(ATLAS.life, 35)).toBe(0);
    expect(atlasN(ATLAS.life, 85)).toBe(1);
    expect(atlasN(ATLAS.life, 60)).toBeCloseTo(0.5, 6);
    expect(atlasN(ATLAS.life, 120)).toBe(1);   // past the top it stays at the top
  });

  it('gives every doubling the same step on a logarithmic scale', () => {
    const steps = [1250, 2500, 5000, 10000].map((v) => atlasN(ATLAS.gdp, v * 2) - atlasN(ATLAS.gdp, v));
    for (const s of steps) expect(s).toBeCloseTo(1 / 8, 6);
  });

  it('raises a country twice as tall for twice the number where the heights are plain', () => {
    for (const id of ['under5', 'co2', 'refugees'] as AtlasId[]) {
      const def = ATLAS[id];
      expect(def.min).toBe(0);
      expect(atlasRise(def, def.max * 0.5)).toBeCloseTo(2 * atlasRise(def, def.max * 0.25), 6);
      // The colours keep their own curve, which spreads the low end.
      expect(atlasN(def, def.max * 0.25)).toBeGreaterThan(atlasRise(def, def.max * 0.25));
    }
  });

  it('keeps colours and heights together where no other exponent is given', () => {
    for (const [, def] of Object.entries(ATLAS)) {
      if (def.rise == null) expect(atlasRise(def, (def.min + def.max) / 2)).toBe(atlasN(def, (def.min + def.max) / 2));
    }
  });

  it('gives every palette stops from 0 to 1 in order', () => {
    for (const [id, def] of Object.entries(ATLAS)) {
      const at = def.palette.map((s) => s[0]);
      expect(at[0], id).toBe(0);
      expect(at.at(-1), id).toBe(1);
      expect([...at].sort((a, b) => a - b), id).toEqual(at);
    }
  });
});

describe('the statistics on disk', () => {
  const world = read('world') as { years: number[]; countries: { id: string }[]; values: Record<string, Series> };

  it('has one value or one gap for every year of every country', () => {
    const files: [string, Series][] = [
      ...Object.entries(world.values).map(([k, v]) => [`world.${k}`, v] as [string, Series]),
      ...['health', 'electricity', 'migrants', 'co2', 'refugees', 'internet', 'mobile', 'gdp', 'inflation', 'poverty', 'gap'].map((f) => [f, read(f).values as Series] as [string, Series]),
    ];
    for (const [name, series] of files) {
      for (const [code, row] of Object.entries(series)) expect(row.length, `${name} ${code}`).toBe(world.years.length);
    }
  });

  it('counts about eight billion people and their births and deaths', () => {
    const y = world.years.indexOf(2024);
    let people = 0, births = 0, deaths = 0;
    for (const [code, row] of Object.entries(world.values.population)) {
      const p = row[y], b = world.values.birth[code]?.[y], d = world.values.death[code]?.[y];
      if (!p) continue;
      people += p;
      if (b != null && d != null) { births += p * b / 1000; deaths += p * d / 1000; }
    }
    const perSecond = (n: number) => n / (365.25 * 86400);
    expect(people).toBeGreaterThan(7.9e9);
    expect(people).toBeLessThan(8.4e9);
    // UN World Population Prospects: about 132 million births and 62 million deaths in 2024.
    expect(perSecond(births)).toBeGreaterThan(4.0);
    expect(perSecond(births)).toBeLessThan(4.4);
    expect(perSecond(deaths)).toBeGreaterThan(1.8);
    expect(perSecond(deaths)).toBeLessThan(2.1);
  });

  it('keeps every value inside what the indicator can be', () => {
    const inside = (series: Series, lo: number, hi: number, name: string) => {
      for (const [code, row] of Object.entries(series)) for (const v of row) if (v != null) expect(v >= lo && v <= hi, `${name} ${code} ${v}`).toBe(true);
    };
    inside(read('electricity').values, 0, 100, 'electricity');
    inside(read('internet').values, 0, 100, 'internet');
    inside(read('poverty').values, 0, 100, 'poverty');
    inside(read('health').values, 0, 1000, 'under5');
    inside(world.values.life, 5, 95, 'life');
    inside(world.values.birth, 0, 70, 'birth');
  });

  it('has the estimates of child mortality for almost every country from 1990, the year the chapter starts', () => {
    const health = read('health').values as Series;
    const count = (year: number) => Object.values(health).filter((row) => row[world.years.indexOf(year)] != null).length;
    expect(count(1990)).toBeGreaterThan(190);
    expect(count(1990)).toBe(count(2024));
  });
});
