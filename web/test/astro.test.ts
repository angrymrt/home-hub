import assert from 'node:assert/strict';
import { it } from 'node:test';
import { CIVIL, moon, moonPath, sunTimes } from '../src/astro.ts';

// Utrecht, checked against Open-Meteo: sunrise 08:46 and sunset 16:30 (UTC+1) on 23 December 2026.
it('works out sunrise and sunset to within a couple of minutes', () => {
  const { rise, set } = sunTimes('2026-12-23', 52.09, 5.12)!;
  const near = (moment: Date, utc: string) => Math.abs(moment.getTime() - Date.parse(`2026-12-23T${utc}:00Z`)) < 150_000;
  assert.ok(near(rise, '07:46'), rise.toISOString());
  assert.ok(near(set, '15:30'), set.toISOString());
  const civil = sunTimes('2026-12-23', 52.09, 5.12, CIVIL)!;
  assert.ok(civil.rise < rise && civil.set > set);
  assert.equal(sunTimes('2026-12-23', 80, 0), undefined);
});

it('gives the coming moon phases to within a couple of hours', () => {
  const today = moon(new Date('2026-12-23T12:00:00Z'));
  assert.equal(today.name, 'Full moon');
  assert.ok(today.lit >= 98);
  assert.deepEqual(today.upcoming.map((p) => p.name), ['Full moon', 'Last quarter', 'New moon', 'First quarter']);
  // Published times: full 24 Dec 01:28, last quarter 30 Dec 18:59, new 7 Jan 20:24, first quarter 15 Jan 20:34 (UTC).
  const published = ['2026-12-24T01:28', '2026-12-30T18:59', '2027-01-07T20:24', '2027-01-15T20:34'];
  today.upcoming.forEach((p, i) => {
    const off = Math.abs(p.date.getTime() - Date.parse(`${published[i]}:00Z`)) / 3_600_000;
    assert.ok(off < 2, `${p.name}: ${p.date.toISOString()}`);
  });
  assert.equal(moon(new Date('2027-01-03T12:00:00Z')).name, 'Waning crescent');
  assert.match(moonPath(0.5), /A40\.0,40/);
});
