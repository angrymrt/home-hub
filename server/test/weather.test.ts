import assert from 'node:assert/strict';
import { it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { RainRadar } from '../src/adapters/weather/radar.ts';
import { WeatherService } from '../src/adapters/weather/openMeteo.ts';

const place = { name: 'Utrecht', latitude: 52.09, longitude: 5.12 };
const answer = {
  current: { temperature_2m: 4.2, weather_code: 61, is_day: 0 },
  hourly: { time: ['2026-12-23T18:00'], temperature_2m: [4], weather_code: [61], precipitation_probability: [70], is_day: [0], wind_speed_10m: [22], wind_direction_10m: [225] },
  daily: { time: ['2026-12-23'], weather_code: [61], temperature_2m_max: [6], temperature_2m_min: [1], precipitation_probability_max: [null], sunrise: ['2026-12-23T08:46'], sunset: ['2026-12-23T16:30'], uv_index_max: [0.3] },
};

it('shows demo weather and sends nothing until a place is chosen', async () => {
  const service = new WeatherService(() => undefined, () => assert.fail('no request expected'));
  await service.refresh();
  assert.equal(service.snapshot()!.mock, true);
});

it('keeps the last reading, marked as old, when the service fails', async () => {
  let up = true;
  const service = new WeatherService(() => place, async () => (up ? Response.json(answer) : new Response('', { status: 500 })));
  await service.refresh();
  assert.deepEqual([service.snapshot()!.temperature, service.snapshot()!.online], [4.2, true]);
  assert.deepEqual(service.snapshot()!.hours, [{ time: '18:00', temperature: 4, code: 61, isDay: false, rain: 70, wind: 22, windFrom: 225 }]);
  assert.deepEqual(service.snapshot()!.days, [{ date: '2026-12-23', code: 61, high: 6, low: 1, rain: undefined, sunrise: '08:46', sunset: '16:30', uv: 0.3 }]);
  up = false;
  await service.refresh();
  assert.deepEqual([service.snapshot()!.temperature, service.snapshot()!.online], [4.2, false]);
  service.stop();
});

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

const town = { latitude: 52.09, longitude: 5.12 };

it('collects the two-hour nowcast and the rain at the town from KNMI', async () => {
  const urls: string[] = [];
  const radar = new RainRadar(async (input) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('GetCapabilities')) {
      return new Response('<Dimension name="reference_time" units="ISO8601" default="2026-12-23T17:20:00Z">');
    }
    if (url.includes('GetFeatureInfo')) {
      return Response.json([{ data: { run: { '2026-12-23T17:25:00Z': '1.5', '2026-12-23T17:20:00Z': '0', x: 'nodata' } } }]);
    }
    return new Response(png);
  }, 0);
  radar.state(town); // starts the download
  for (let i = 0; i < 300 && radar.state(town).frames.length < 25; i++) await sleep(10);
  const { frames, rain } = radar.state(town);
  assert.equal(frames.length, 25);
  assert.deepEqual([frames[0]!.time, frames.at(-1)!.time], ['2026-12-23T17:20:00.000Z', '2026-12-23T19:20:00.000Z']);
  assert.deepEqual(rain, [
    { time: '2026-12-23T17:20:00Z', mmPerHour: 0 },
    { time: '2026-12-23T17:25:00Z', mmPerHour: 1.5 },
  ]);
  assert.ok(radar.frame(Date.parse(frames[0]!.time)));
});

it('fetches a map tile once and refuses impossible ones', async () => {
  let calls = 0;
  const radar = new RainRadar(async () => (calls++, new Response(png)), 0);
  await radar.tile('satellite', 8, 131, 84);
  await radar.tile('satellite', 8, 131, 84);
  assert.equal(calls, 1);
  for (const [layer, z, x, y] of [['satellite', 20, 0, 0], ['labels', 8, 999, 0], ['constructor', 8, 1, 1]] as const) {
    assert.equal(await radar.tile(layer, z, x, y), undefined);
  }
});

it('says so when KNMI fails, and keeps the map when only the graph fails', async () => {
  const down = new RainRadar(async () => new Response('', { status: 429 }), 0);
  await down.refresh();
  assert.equal(down.state(town).failed, true);

  const noGraph = new RainRadar(async (input) => {
    const url = String(input);
    if (url.includes('GetFeatureInfo')) return new Response('<error/>');
    if (url.includes('GetCapabilities')) return new Response('<Dimension name="reference_time" default="2026-12-23T17:20:00Z">');
    return new Response(png);
  }, 0);
  noGraph.state(town);
  for (let i = 0; i < 300 && noGraph.state(town).frames.length < 25; i++) await sleep(10);
  assert.deepEqual([noGraph.state(town).frames.length, noGraph.state(town).rain.length], [25, 0]);
});

it('sends its own key to KNMI and never to the map tile services', async () => {
  const seen: [string, string | undefined][] = [];
  const radar = new RainRadar(async (input, init) => {
    seen.push([new URL(String(input)).host, (init?.headers as Record<string, string>).authorization]);
    return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  }, 0, () => 'my-key');
  await radar.tile('satellite', 8, 131, 84);
  await radar.checkKey('other-key');
  assert.deepEqual(seen, [['tiles.maps.eox.at', undefined], ['api.dataplatform.knmi.nl', 'other-key']]);
});
