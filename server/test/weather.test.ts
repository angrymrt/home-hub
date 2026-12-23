import assert from 'node:assert/strict';
import { it } from 'node:test';
import { WeatherService } from '../src/adapters/weather/openMeteo.ts';

const place = { name: 'Utrecht', latitude: 52.09, longitude: 5.12 };
const answer = {
  current: { temperature_2m: 4.2, weather_code: 61, is_day: 0 },
  daily: { temperature_2m_max: [6], temperature_2m_min: [1] },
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
  up = false;
  await service.refresh();
  assert.deepEqual([service.snapshot()!.temperature, service.snapshot()!.online], [4.2, false]);
  service.stop();
});
