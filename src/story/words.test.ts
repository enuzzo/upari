import { describe, expect, it, vi } from 'vitest';

vi.mock('../i18n', () => ({ lang: 'it', t: {} }));
const { parts, readingTime } = await import('./words');

const LANGS = ['it', 'en', 'fr', 'de', 'es', 'pt', 'ru', 'zh', 'ja', 'ko', 'ar', 'hi'] as const;
type Node = Record<string, unknown>;

/** Any parameter a narration asks for, as text that has no bar in it. */
const anything = (): unknown => new Proxy({}, {
  get: (_, k) => (k === Symbol.toPrimitive ? () => '5' : k === 'toString' ? () => '5' : typeof k === 'string' && /^(replace|toString|trim|toLowerCase|toUpperCase|slice|split|startsWith|endsWith|includes|match|charAt)$/.test(k) ? (...a: unknown[]) => ('5' as unknown as Record<string, (...x: unknown[]) => unknown>)[k](...a) : '5'),
});
const say = (n: unknown): string => (typeof n === 'function' ? String((n as (p: unknown) => unknown)(anything())) : String(n));

const dicts = Object.fromEntries(await Promise.all(LANGS.map(async (l) => [l, (await import(`../i18n/${l}.ts`)).default as Record<string, Node>] as const)));
const chapters = Object.keys(dicts.it).filter((k) => dicts.it[k] && typeof dicts.it[k] === 'object' && 'narrate' in dicts.it[k]);

describe('narrations', () => {
  it('finds the chapters', () => expect(chapters.length).toBeGreaterThan(50));
  for (const l of LANGS) {
    it(`${l}: every chapter has as many scenes as in Italian`, () => {
      for (const c of chapters) expect([c, parts(say(dicts[l][c].narrate)).length]).toEqual([c, parts(say(dicts.it[c].narrate)).length]);
    });
  }
  // A list one line short has put that line somewhere else (six credits once ended among the lightning).
  const lists = (n: unknown, path = ''): [string, number][] => (Array.isArray(n) ? [[path, n.length]]
    : n && typeof n === 'object' ? Object.entries(n).flatMap(([k, v]) => lists(v, `${path}.${k}`)) : []);
  for (const l of LANGS) it(`${l}: every list is as long as in Italian`, () => expect(lists(dicts[l])).toEqual(lists(dicts.it)));
  it('gives a longer line more time', () => expect(readingTime('a'.repeat(120), 'it')).toBeGreaterThan(readingTime('a'.repeat(40), 'it')));
});
