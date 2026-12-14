import { describe, expect, it } from 'vitest';
import { cumulative, draw, poisson } from './pulse';

describe('the pulse of births and deaths', () => {
  it('sums the weights and ignores negative ones', () => {
    const { sums, total } = cumulative([2, -1, 3, 0, 5]);
    expect(total).toBe(10);
    expect([...sums]).toEqual([2, 2, 5, 5, 10]);
  });

  it('draws each place with the odds of its weight', () => {
    const { sums } = cumulative([2, 0, 3, 5]);
    expect(draw(sums, 0)).toBe(0);
    expect(draw(sums, 1.99)).toBe(0);
    expect(draw(sums, 2)).toBe(2);       // the empty place is never drawn
    expect(draw(sums, 4.99)).toBe(2);
    expect(draw(sums, 5)).toBe(3);
    expect(draw(sums, 9.99)).toBe(3);
  });

  it('counts, on average, as many events as expected', () => {
    // A fixed sequence instead of chance, so the test says the same thing every time.
    let seed = 12345;
    const random = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const mean = 4.19 / 30;   // births in a thirtieth of a second
    let n = 0;
    const frames = 200000;
    for (let i = 0; i < frames; i++) n += poisson(mean, random);
    expect(n / frames).toBeGreaterThan(mean * 0.97);
    expect(n / frames).toBeLessThan(mean * 1.03);
  });
});
