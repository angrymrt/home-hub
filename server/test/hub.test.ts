import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { MockAudio } from '../src/adapters/mock/audio.ts';
import { MockLights } from '../src/adapters/mock/lights.ts';
import { ConfigStore } from '../src/core/config.ts';
import { Hub, parseCommand } from '../src/core/hub.ts';
import { redact, registerSecret } from '../src/core/log.ts';
import { createHttpServer } from '../src/http.ts';
import { setupRoutes } from '../src/setup.ts';

function makeHub(timeoutMs = 1000, dataDir?: string) {
  const lights = new MockLights(0);
  const audio = new MockAudio(0);
  return { lights, audio, hub: new Hub(lights, audio, new ConfigStore(dataDir), timeoutMs) };
}

describe('command service', () => {
  it('enforces the volume limit and brightness range in the backend', async () => {
    const { hub } = makeHub();
    await hub.execute({ type: 'speaker.set', speakerId: 'spk-living', volume: 100 });
    await hub.execute({ type: 'lights.set', lightGroupId: 'living', brightness: 500 });
    assert.equal(hub.state().speakers['spk-living']!.volume, 60);
    assert.equal(hub.state().lights.living!.brightness, 100);
  });

  it('reports a failing device and keeps the old state', async () => {
    const { hub, lights } = makeHub();
    lights.failNext();
    const result = await hub.execute({ type: 'lights.set', lightGroupId: 'living', on: false });
    assert.equal(result.ok, false);
    assert.equal(result.state.lights.living!.on, true);
  });

  it('gives up on a device that does not answer', async () => {
    const { hub, lights } = makeHub(20);
    lights.delayMs = 200;
    const result = await hub.execute({ type: 'lights.set', lightGroupId: 'living', on: false });
    assert.equal(result.ok, false);
  });

  it('turns everything off and skips offline devices', async () => {
    const { hub, audio } = makeHub();
    audio.setOnline('spk-living', false);
    const result = await hub.execute({ type: 'all.off' });
    assert.equal(result.ok, true);
    assert.ok(Object.values(result.state.lights).every((g) => !g.on));
    assert.equal(result.state.speakers['spk-living']!.power, true);
  });

  it('rejects malformed commands', () => {
    for (const bad of [null, {}, { type: 'rm' }, { type: 'lights.set' }, { type: 'speaker.set', speakerId: 'a', volume: 'loud' }]) {
      assert.throws(() => parseCommand(bad));
    }
  });

  it('hides a room from the dashboard but still turns it off with "All off"', async () => {
    const { hub } = makeHub();
    await setupRoutes(hub)['rooms/visibility']!({ roomId: 'living', hidden: true });
    assert.equal(hub.state().rooms.find((r) => r.id === 'living')!.hidden, true);
    const result = await hub.execute({ type: 'all.off' });
    assert.equal(result.state.lights.living!.on, false);
    await setupRoutes(hub)['rooms/visibility']!({ roomId: 'living', hidden: false });
    assert.equal(hub.state().rooms.find((r) => r.id === 'living')!.hidden, false);
  });

  it('puts tiles in the chosen order, with new rooms after them', async () => {
    const { hub } = makeHub();
    await setupRoutes(hub)['rooms/order']!({ ids: ['office', 'living'] });
    assert.deepEqual(hub.state().rooms.slice(0, 3).map((r) => r.id), ['office', 'living', 'kitchen']);
  });

  it('remembers which tiles are small', async () => {
    const { hub } = makeHub();
    await setupRoutes(hub)['rooms/size']!({ roomId: 'hall', small: true });
    assert.deepEqual(hub.state().rooms.filter((r) => r.small).map((r) => r.id), ['hall']);
  });

  it('gives a speaker its own tile when asked, even with a room of the same name', async () => {
    const { hub } = makeHub();
    await setupRoutes(hub)['speakers/assign']!({ speakerId: 'spk-kitchen', roomId: 'own' });
    const rooms = hub.state().rooms;
    assert.deepEqual(rooms.find((r) => r.id === 'kitchen')!.speakerIds, []);
    assert.deepEqual(rooms.find((r) => r.id === 'room-spk-kitchen')!.speakerIds, ['spk-kitchen']);
  });

  it('keeps room assignments and extra rooms after a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hub-'));
    after(() => rmSync(dir, { recursive: true, force: true }));
    const first = makeHub(1000, dir).hub;
    await setupRoutes(first)['rooms/add']!({ name: 'Garden' });
    const garden = first.state().rooms.find((r) => r.name === 'Garden')!;
    await setupRoutes(first)['speakers/assign']!({ speakerId: 'spk-bedroom', roomId: garden.id });
    const rooms = makeHub(1000, dir).hub.state().rooms;
    assert.deepEqual(rooms.find((r) => r.id === garden.id)!.speakerIds, ['spk-bedroom']);
  });
});

describe('logging', () => {
  it('redacts registered secrets', () => {
    registerSecret('abcdef123456');
    assert.equal(redact('key=abcdef123456!'), 'key=[secret]!');
  });
});

describe('http', async () => {
  const { hub } = makeHub();
  const server = createHttpServer({ hub, setup: setupRoutes(hub), webDir: import.meta.dirname });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  after(() => server.close());
  const { port } = server.address() as { port: number };

  const call = (path: string, headers: Record<string, string> = {}, body?: string) =>
    new Promise<number>((done, fail) => {
      const req = request({ port, path, headers, method: body ? 'POST' : 'GET' }, (res) => {
        res.resume();
        done(res.statusCode!);
      });
      req.on('error', fail).end(body);
    });
  const json = { 'content-type': 'application/json' };
  const off = JSON.stringify({ type: 'all.off' });

  it('accepts local requests', async () => {
    assert.equal(await call('/api/state'), 200);
    assert.equal(await call('/api/command', json, off), 200);
  });

  it('refuses other hosts, other origins and form posts', async () => {
    assert.equal(await call('/api/state', { host: 'evil.example' }), 403);
    assert.equal(await call('/api/command', { ...json, origin: 'http://evil.example' }, off), 403);
    assert.equal(await call('/api/command', { 'content-type': 'text/plain' }, off), 403);
  });

  it('does not serve files outside the web folder', async () => {
    assert.equal(await call('/..%2f..%2fpackage.json'), 404);
  });
});
