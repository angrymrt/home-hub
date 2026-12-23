import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { HueLights } from '../src/adapters/hue/adapter.ts';
import { Throttle } from '../src/adapters/hue/throttle.ts';
import { SecretStore } from '../src/core/secrets.ts';

const BRIDGE_ID = '001788fffe000001';
const pem = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

/** A stand-in bridge that speaks just enough CLIP v2. */
async function fakeBridge(certificate = 'bridge', bridgeId = BRIDGE_ID) {
  const state = { buttonPressed: false, requests: [] as { method: string; url: string; key?: string; body?: any }[] };
  const streams = new Set<ServerResponse>();
  const data: Record<string, unknown[]> = {
    room: [
      {
        id: 'room-1', type: 'room', metadata: { name: 'Study' },
        children: [{ rid: 'dev-1', rtype: 'device' }],
        services: [{ rid: 'gl-1', rtype: 'grouped_light' }],
      },
    ],
    zone: [
      {
        id: 'zone-1', type: 'zone', metadata: { name: 'Downstairs' },
        children: [{ rid: 'l-1', rtype: 'light' }],
        services: [{ rid: 'gl-zone', rtype: 'grouped_light' }],
      },
    ],
    light: [{ id: 'l-1', type: 'light', owner: { rid: 'dev-1', rtype: 'device' } }],
    grouped_light: [
      { id: 'gl-zone', type: 'grouped_light', on: { on: false } },
      { id: 'gl-1', type: 'grouped_light', on: { on: false }, dimming: { brightness: 0 } },
      { id: 'gl-all', type: 'grouped_light', on: { on: false } },
    ],
    scene: [{ id: 'scene-1', type: 'scene', metadata: { name: 'Relax' }, group: { rid: 'room-1' }, status: { active: 'inactive' } }],
    device: [{ id: 'dev-1', type: 'device', services: [{ rid: 'l-1', rtype: 'light' }, { rid: 'z-1', rtype: 'zigbee_connectivity' }] }],
    zigbee_connectivity: [{ id: 'z-1', type: 'zigbee_connectivity', status: 'connected' }],
    bridge_home: [{ id: 'home', type: 'bridge_home', services: [{ rid: 'gl-all', rtype: 'grouped_light' }] }],
  };
  const server = createServer({ cert: pem(`${certificate}-test-cert.pem`), key: pem(`${certificate}-test-key.pem`) }, async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const key = req.headers['hue-application-key'] as string | undefined;
    state.requests.push({ method: req.method!, url: req.url!, key, body: text ? JSON.parse(text) : undefined });
    const json = (body: unknown, status = 200) => res.writeHead(status).end(JSON.stringify(body));

    if (req.url === '/api/config') return json({ bridgeid: bridgeId.toUpperCase(), name: 'Test bridge' });
    if (req.url === '/api') {
      return json(state.buttonPressed ? [{ success: { username: 'secret-app-key' } }] : [{ error: { type: 101 } }]);
    }
    if (key !== 'secret-app-key') return json({}, 403);
    if (req.url === '/eventstream/clip/v2') {
      res.writeHead(200, { 'content-type': 'text/event-stream' }).write(': hi\n\n');
      streams.add(res);
      return;
    }
    if (req.method === 'PUT') return json({ errors: [], data: [{}] });
    json({ errors: [], data: data[req.url!.split('/').at(-1)!] ?? [] });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const close = () => {
    server.closeAllConnections();
    server.close();
  };
  after(close);
  return {
    state,
    close,
    port: (server.address() as { port: number }).port,
    event: (...changes: unknown[]) => {
      for (const res of streams) res.write(`id: 1:0\ndata: ${JSON.stringify([{ type: 'update', data: changes }])}\n\n`);
    },
  };
}

async function until(condition: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!condition()) {
    assert.ok(Date.now() < end, 'timed out');
    await sleep(10);
  }
}

function adapter(port: number, secrets = new SecretStore()) {
  const hue = new HueLights(secrets, { port, retryMs: 10, find: async () => [{ bridgeId: BRIDGE_ID, address: '127.0.0.1' }] });
  after(() => hue.stop());
  return { hue, secrets };
}

async function connected() {
  const bridge = await fakeBridge();
  bridge.state.buttonPressed = true;
  const { hue, secrets } = adapter(bridge.port);
  await hue.discover();
  await hue.pair(BRIDGE_ID);
  await until(() => hue.status().online);
  return { bridge, hue, secrets };
}

describe('hue', () => {
  it('asks for the link button, then pairs and pins the certificate', async () => {
    const bridge = await fakeBridge();
    const { hue, secrets } = adapter(bridge.port);
    assert.deepEqual(await hue.discover(), [{ id: BRIDGE_ID, name: 'Test bridge', address: '127.0.0.1' }]);
    assert.equal((await hue.pair(BRIDGE_ID)).paired, false);
    assert.equal(secrets.hue, undefined);
    bridge.state.buttonPressed = true;
    assert.equal((await hue.pair(BRIDGE_ID)).paired, true);
    assert.equal(secrets.hue!.appKey, 'secret-app-key');
    assert.match(secrets.hue!.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });

  it('refuses a certificate that does not name the bridge', async () => {
    const bridge = await fakeBridge('bridge', 'someoneelse');
    const { hue } = adapter(bridge.port);
    await assert.rejects(hue.probe('127.0.0.1'), /does not belong/);
  });

  it('refuses addresses outside the home network', async () => {
    const { hue } = adapter(1);
    for (const address of ['8.8.8.8', 'example.com', '192.168.1.1/x']) await assert.rejects(hue.probe(address), /home network/);
  });

  it('sends nothing, least of all the key, to a bridge with another certificate', async () => {
    const { secrets, hue } = await connected();
    await hue.stop();
    const impostor = await fakeBridge('impostor');
    const second = adapter(impostor.port, secrets).hue;
    await second.start();
    await until(() => second.status().detail?.includes('certificate changed') ?? false);
    assert.equal(impostor.state.requests.length, 0);
  });

  it('builds rooms with scenes and follows changes from the Hue app', async () => {
    const { bridge, hue } = await connected();
    assert.deepEqual(hue.groups().slice(0, 1), [
      {
        id: 'room-1', kind: 'room', parentId: undefined, name: 'Study', online: true, offlineLamps: undefined, on: false, brightness: 100,
        scenes: [{ id: 'scene-1', name: 'Relax' }], activeSceneId: undefined,
      },
    ]);
    bridge.event({ id: 'gl-1', type: 'grouped_light', on: { on: true }, dimming: { brightness: 42.3 } });
    await until(() => hue.groups()[0]!.on && hue.groups()[0]!.brightness === 42);
    bridge.event({ id: 'z-1', type: 'zigbee_connectivity', status: 'connectivity_issue' });
    await until(() => !hue.groups()[0]!.online);
  });

  it('shows zones after the rooms and can switch them', async () => {
    const { bridge, hue } = await connected();
    assert.deepEqual(hue.groups().map((g) => [g.kind, g.name]), [['room', 'Study'], ['zone', 'Downstairs']]);
    assert.equal(hue.groups()[1]!.parentId, 'room-1');
    await hue.setGroup('zone-1', { on: true });
    assert.equal(bridge.state.requests.at(-1)!.url, '/clip/v2/resource/grouped_light/gl-zone');
    bridge.event({ id: 'z-1', type: 'zigbee_connectivity', status: 'disconnected' });
    await until(() => !hue.groups()[1]!.online);
  });

  it('sends brightness, scene and all-off commands', async () => {
    const { bridge, hue } = await connected();
    await hue.setGroup('room-1', { brightness: 30 });
    await hue.activateScene('room-1', 'scene-1');
    assert.equal(hue.groups()[0]!.activeSceneId, 'scene-1');
    await hue.allOff();
    assert.equal(hue.groups()[0]!.on, false);
    assert.deepEqual(
      bridge.state.requests.filter((r) => r.method === 'PUT').map((r) => [r.url, r.body]),
      [
        ['/clip/v2/resource/grouped_light/gl-1', { on: { on: true }, dimming: { brightness: 30 } }],
        ['/clip/v2/resource/scene/scene-1', { recall: { action: 'active' } }],
        ['/clip/v2/resource/grouped_light/gl-all', { on: { on: false } }],
      ],
    );
  });

  it('goes offline when the bridge disappears and refuses commands', async () => {
    const { bridge, hue } = await connected();
    bridge.close();
    await until(() => !hue.status().online);
    assert.equal(hue.groups()[0]!.online, false);
    await assert.rejects(hue.setGroup('room-1', { on: true }), /offline/);
  });

  it('spaces commands out after a short burst', async () => {
    const throttle = new Throttle(2, 100);
    const start = Date.now();
    for (let i = 0; i < 4; i++) await throttle.wait();
    assert.ok(Date.now() - start >= 180);
  });
});
