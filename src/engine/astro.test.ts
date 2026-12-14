import { describe, expect, it } from 'vitest';
import { greatCircleKm, lonLatToVec, subsolarPoint, sunDirection, vecToLonLat } from './astro';

describe('where things are', () => {
  it('turns a place into a direction and back', () => {
    for (const [lon, lat] of [[0, 0], [9.19, 45.46], [-74, 40.7], [139.7, 35.7], [-58.4, -34.6], [179.5, -16]]) {
      const back = vecToLonLat(lonLatToVec(lon, lat));
      expect(back.lon).toBeCloseTo(lon, 6);
      expect(back.lat).toBeCloseTo(lat, 6);
    }
  });

  it('measures the distance between two cities', () => {
    // Milan to New York: about 6,460 km.
    const km = greatCircleKm({ lon: 9.19, lat: 45.46 }, { lon: -74.0, lat: 40.71 });
    expect(km).toBeGreaterThan(6400);
    expect(km).toBeLessThan(6520);
  });

  it('puts the Sun over the tropics at the solstices and near the equator at the equinox', () => {
    expect(subsolarPoint(new Date('2026-06-21T12:00:00Z')).lat).toBeCloseTo(23.44, 0);
    expect(subsolarPoint(new Date('2026-12-21T12:00:00Z')).lat).toBeCloseTo(-23.44, 0);
    expect(Math.abs(subsolarPoint(new Date('2026-03-20T15:00:00Z')).lat)).toBeLessThan(0.5);
  });

  it('puts the Sun near the Greenwich meridian at noon UTC', () => {
    // Within the equation of time: at most about four degrees either way.
    expect(Math.abs(subsolarPoint(new Date('2026-09-01T12:00:00Z')).lon)).toBeLessThan(4.5);
  });

  it('gives the direction of the Sun as a unit vector over the subsolar point', () => {
    const when = new Date('2026-12-12T09:30:00Z');
    const dir = sunDirection(when), at = subsolarPoint(when), back = vecToLonLat(dir);
    expect(dir.length()).toBeCloseTo(1, 6);
    expect(back.lat).toBeCloseTo(at.lat, 4);
    expect(back.lon).toBeCloseTo(at.lon, 4);
  });
});
