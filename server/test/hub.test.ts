import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { MockAudio } from '../src/adapters/mock/audio.ts';
import { MockLights } from '../src/adapters/mock/lights.ts';
import { MockScreen } from '../src/adapters/mock/screen.ts';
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

  it('runs a kitchen timer, and leaves it alone on "All off"', async () => {
    const { hub } = makeHub();
    const before = Date.now();
    await hub.execute(parseCommand({ type: 'timer.set', seconds: 300 }));
    await hub.execute({ type: 'all.off' });
    assert.ok(hub.state().timer!.endsAt >= before + 300_000);
    await hub.execute({ type: 'timer.set', seconds: 0 });
    assert.equal(hub.state().timer, undefined);
    assert.throws(() => parseCommand({ type: 'timer.set' }));
  });

  it('does not squeeze a new timer tile onto an arranged dashboard', () => {
    const { hub } = makeHub();
    const tile = () => hub.state().rooms.find((r) => r.timer)!;
    assert.equal(tile().hidden, false);
    hub.config.update({ roomOrder: ['living'] });
    assert.equal(tile().hidden, true);
    hub.config.update({ roomOrder: ['living', 'timer'] });
    assert.equal(tile().hidden, false);
  });

  it('rejects malformed commands', () => {
    for (const bad of [null, {}, { type: 'rm' }, { type: 'lights.set' }, { type: 'speaker.set', speakerId: 'a', volume: 'loud' }]) {
      assert.throws(() => parseCommand(bad));
    }
  });

  it('keeps the edited dashboard: order, sizes and removed tiles', async () => {
    const { hub } = makeHub();
    await setupRoutes(hub).layout!({ order: ['office', 'living'], sizes: { office: { w: 1, h: 1 }, living: { w: 2, h: 6 } }, hidden: ['hall'] });
    const rooms = hub.state().rooms;
    assert.deepEqual(rooms.slice(0, 2).map((r) => [r.id, r.size]), [['office', { w: 1, h: 1 }], ['living', { w: 2, h: 6 }]]);
    assert.equal(rooms.find((r) => r.id === 'hall')!.hidden, true);
    // A removed room is still switched off by "All off".
    await setupRoutes(hub).layout!({ order: [], sizes: {}, hidden: ['living'] });
    assert.equal((await hub.execute({ type: 'all.off' })).state.lights.living!.on, false);
    await assert.rejects(setupRoutes(hub).layout!({ order: [], sizes: { living: { w: 5, h: 1 } }, hidden: [] }), /Invalid/);
    hub.config.update({ tileSizes: { office: 'wide' } }); // as saved by the first version
    assert.deepEqual(hub.state().rooms.find((r) => r.id === 'office')!.size, { w: 2, h: 3 });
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
  const server = createHttpServer({ hub, setup: setupRoutes(hub), screen: new MockScreen(), webDir: import.meta.dirname });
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
