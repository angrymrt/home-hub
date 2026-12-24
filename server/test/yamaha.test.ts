import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { createServer, type Server } from 'node:http';
import { after, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { YamahaAudio } from '../src/adapters/yamaha/adapter.ts';
import { isMusicCast } from '../src/adapters/yamaha/discovery.ts';
import { ConfigStore } from '../src/core/config.ts';

/** A stand-in MusicCast device on its own loopback address. */
async function fakeSpeaker(address: string, port: number, id: string, name: string, log: string[]) {
  const device = { artUrl: '/art/cover.jpg', power: 'standby', mute: false, station: 'Jazz FM', playback: 'play', volume: 20, input: 'net_radio', group: '', role: 'none', clients: [] as string[] };
  let eventPort = 0;
  const presets = [{ input: 'net_radio', text: 'Jazz FM' }, { input: 'unknown', text: '' }, { input: 'net_radio', text: 'News' }];
  const server: Server = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    if (req.headers['x-appport']) eventPort = Number(req.headers['x-appport']);
    if (req.url!.startsWith('/art/')) return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    const url = new URL(req.url!.replace('/YamahaExtendedControl/v1/', '/'), 'http://x');
    const body = text ? JSON.parse(text) : undefined;
    const query = url.searchParams;
    if (/\/(set|start|stop)/.test(url.pathname)) log.push(`${name} ${url.pathname.slice(1)}${url.search}`);
    let answer: object = {};
    switch (url.pathname) {
      case '/system/getDeviceInfo': answer = { device_id: id, model_name: 'WXC-50' }; break;
      case '/system/getNetworkStatus': answer = { network_name: name }; break;
      case '/system/getFeatures':
        answer = {
          zone: [{ id: 'main', input_list: ['net_radio', 'spotify', 'mc_link'], range_step: [{ id: 'volume', min: 0, max: 60, step: 1 }] }],
          distribution: { server_zone_list: ['main'] },
        };
        break;
      case '/main/getStatus': answer = { power: device.power, volume: device.volume, mute: device.mute, input: device.input }; break;
      case '/main/setMute': device.mute = query.get('enable') === 'true'; break;
      case '/main/setPower': device.power = query.get('power')!; if (device.power === 'standby') device.playback = 'stop'; break;
      case '/main/setVolume': device.volume = Number(query.get('volume')); break;
      case '/main/setInput': device.input = query.get('input')!; break;
      case '/netusb/setPlayback': device.playback = query.get('playback') === 'pause' ? 'pause' : 'play'; break;
      case '/netusb/storePreset': log.push(`${name} netusb/storePreset${url.search}`); presets[Number(query.get('num')) - 1] = { input: 'net_radio', text: 'Jazz FM Extra' }; break;
      case '/netusb/clearPreset': log.push(`${name} netusb/clearPreset${url.search}`); presets[Number(query.get('num')) - 1] = { input: 'unknown', text: '' }; break;
      case '/netusb/getListInfo':
        answer = { menu_name: 'NET RADIO', menu_layer: 0, index: Number(query.get('index')), max_line: 2, list_info: [{ text: 'Radio', attribute: 2 }, { text: 'Jazz FM', attribute: 4 }] };
        break;
      case '/netusb/setListControl': log.push(`${name} netusb/setListControl${url.search}`); break;
      case '/netusb/getPresetInfo':
        answer = { preset_info: presets };
        break;
      case '/netusb/getPlayInfo': answer = { input: device.input, playback: device.playback, attribute: 31, play_time: 42, total_time: 200, artist: device.input === 'spotify' ? 'Some Band' : device.station, track: 'A Song', albumart_url: device.artUrl }; break;
      case '/netusb/recallPreset': device.input = 'net_radio'; log.push(`${name} netusb/recallPreset${url.search}`); break;
      case '/dist/getDistributionInfo':
        answer = { group_id: device.group, role: device.role, server_zone: 'main', client_list: device.clients.map((ip_address) => ({ ip_address })) };
        break;
      case '/dist/setClientInfo':
        Object.assign(device, { group: body.group_id, role: body.group_id ? 'client' : 'none', input: body.group_id ? 'mc_link' : 'net_radio' });
        break;
      case '/dist/setServerInfo':
        device.group = body.group_id;
        device.role = body.group_id ? 'server' : 'none';
        if (body.type === 'add') device.clients.push(...body.client_list);
        else if (body.type === 'remove') device.clients = device.clients.filter((c) => !body.client_list.includes(c));
        else device.clients = [];
        break;
    }
    res.end(JSON.stringify({ response_code: 0, ...answer }));
  });
  await new Promise<void>((done) => server.listen(port, address, done));
  const close = () => {
    server.closeAllConnections();
    server.close();
  };
  after(close);
  return {
    device,
    close,
    port: (server.address() as { port: number }).port,
    event(payload: object) {
      const socket = createSocket('udp4');
      socket.bind(0, address, () => socket.send(JSON.stringify(payload), eventPort, '127.0.0.1', () => socket.close()));
    },
  };
}

async function until(condition: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!condition()) {
    assert.ok(Date.now() < end, 'timed out');
    await sleep(10);
  }
}

async function setup(pollMs = 60_000, resumeMs = [20, 20]) {
  const log: string[] = [];
  const living = await fakeSpeaker('127.0.0.2', 0, 'AAA', 'Living Room', log);
  const kitchen = await fakeSpeaker('127.0.0.3', living.port, 'BBB', 'Kitchen', log);
  const config = new ConfigStore();
  const audio = new YamahaAudio(config, { port: living.port, eventPort: 0, pollMs, resumeMs, find: async () => ['127.0.0.2', '127.0.0.3'] });
  after(() => audio.stop());
  await audio.start();
  for (const found of await audio.discover()) await audio.add(found.id);
  const speaker = (id: 'AAA' | 'BBB') => audio.speakers().find((s) => s.id === `${id}:main`)!;
  return { log, living, kitchen, config, audio, speaker };
}

describe('yamaha', () => {
  it('recognises a MusicCast device description', () => {
    assert.equal(isMusicCast('<manufacturer>Yamaha Corporation</manufacturer><yamaha:X_yxcControlURL>/x/</yamaha:X_yxcControlURL>'), true);
    assert.equal(isMusicCast('<manufacturer>Other</manufacturer>'), false);
  });

  it('finds, adds and remembers speakers, with volume as a percentage', async () => {
    const { config, speaker } = await setup();
    assert.equal(speaker('AAA').name, 'Living Room');
    assert.equal(speaker('AAA').volume, 33);
    assert.deepEqual(speaker('AAA').inputs.map((i) => i.name), ['Net Radio', 'Spotify']);
    assert.deepEqual(config.current.speakers.map((s) => s.id), ['AAA', 'BBB']);
  });

  it('controls power, volume and input', async () => {
    const { audio, living, log } = await setup();
    await audio.setSpeaker('AAA:main', { power: true, volume: 50, input: 'spotify' });
    assert.deepEqual(log, ['Living Room main/setPower?power=on', 'Living Room main/setInput?input=spotify', 'Living Room main/setVolume?volume=30']);
    assert.equal(living.device.volume, 30);
  });

  it('lists the saved radio stations and plays one', async () => {
    const { audio, speaker, log } = await setup();
    assert.deepEqual(speaker('AAA').stations, [{ num: 1, name: 'Jazz FM' }, { num: 3, name: 'News' }]);
    await audio.setSpeaker('AAA:main', { power: true, station: 3 });
    assert.equal(log.at(-1), 'Living Room netusb/recallPreset?zone=main&num=3');
    assert.equal(speaker('AAA').station, 'News');
    await assert.rejects(audio.setSpeaker('AAA:main', { station: 2 }), /Unknown station/);
  });

  it('shows the song that Spotify is playing on the speaker', async () => {
    const { living, speaker } = await setup();
    Object.assign(living.device, { power: 'on', input: 'spotify' });
    living.event({ main: { status_updated: true } });
    await until(() => speaker('AAA').nowPlaying !== undefined);
    assert.deepEqual(speaker('AAA').nowPlaying, { title: 'A Song', artist: 'Some Band' });
  });

  it('pauses and skips Spotify, and only Spotify', async () => {
    const { audio, living, speaker, log } = await setup();
    Object.assign(living.device, { power: 'on', input: 'spotify' });
    living.event({ main: { status_updated: true } });
    await until(() => speaker('AAA').transport !== undefined);
    const { at, ...transport } = speaker('AAA').transport!;
    assert.deepEqual(transport, { playing: true, previous: true, next: true, position: 42, duration: 200 });
    assert.ok(at! <= Date.now());
    await audio.setPlayback('AAA:main', 'pause');
    assert.equal(speaker('AAA').transport?.playing, false);
    await audio.setPlayback('AAA:main', 'next');
    assert.deepEqual(log, ['Living Room netusb/setPlayback?playback=pause', 'Living Room netusb/setPlayback?playback=next']);
    await assert.rejects(audio.setPlayback('BBB:main', 'play'), /Nothing to control/);
  });

  it('resumes Spotify after switching a speaker on again', async () => {
    const { audio, living, log } = await setup();
    Object.assign(living.device, { input: 'spotify', playback: 'stop' });
    living.event({ main: { status_updated: true } });
    await sleep(200);
    await audio.setSpeaker('AAA:main', { power: true });
    await until(() => living.device.playback === 'play');
    assert.equal(log.filter((l) => l.includes('setPlayback?playback=play')).length, 1);
  });

  it('keeps the cover of a song the speaker resumes without one', async () => {
    const { audio, living, speaker } = await setup();
    Object.assign(living.device, { power: 'on', input: 'spotify' });
    living.event({ main: { status_updated: true } });
    await until(() => speaker('AAA').art !== undefined);
    const art = speaker('AAA').art;
    await sleep(100); // the copy is fetched in the background
    await audio.setSpeaker('AAA:main', { power: false });
    living.device.artUrl = '';
    await audio.setSpeaker('AAA:main', { power: true });
    await until(() => speaker('AAA').art === art);
    assert.equal((await audio.artwork('AAA:main'))?.type, 'image/jpeg');
  });

  it('saves the station that is on in an empty place, and removes it', async () => {
    const { audio, living, speaker, log } = await setup();
    Object.assign(living.device, { power: 'on', input: 'net_radio', station: 'Jazz FM Extra' });
    living.event({ main: { status_updated: true } });
    await until(() => speaker('AAA').station === 'Jazz FM Extra');
    await audio.setFavourite('AAA:main');
    assert.equal(log.at(-1), 'Living Room netusb/storePreset?num=2');
    assert.deepEqual(speaker('AAA').stations.map((s) => s.num), [1, 2, 3]);
    await audio.setFavourite('AAA:main', 2);
    assert.equal(log.at(-1), 'Living Room netusb/clearPreset?num=2');
    await assert.rejects(audio.setFavourite('AAA:main', 2), /Unknown station/);
    await assert.rejects(audio.setFavourite('BBB:main'), /No station/);
  });

  it('browses the radio menu and plays a station from it', async () => {
    const { audio, log } = await setup();
    const menu = await audio.browseRadio('AAA:main', { open: 0 });
    assert.equal(log.at(-1), 'Living Room netusb/setListControl?list_id=main&type=select&index=0');
    assert.deepEqual(menu.items.map((i) => [i.name, i.folder, i.playable]), [['Radio', true, false], ['Jazz FM', false, true]]);
    await audio.playRadio('AAA:main', 1);
    assert.equal(log.at(-1), 'Living Room netusb/setListControl?list_id=main&type=play&index=1&zone=main');
    assert.ok(log.includes('Living Room main/setPower?power=on'));
  });

  it('mutes, and unmutes when a volume is chosen', async () => {
    const { audio, living, speaker } = await setup();
    await audio.setSpeaker('AAA:main', { mute: true });
    assert.deepEqual([living.device.mute, speaker('AAA').muted], [true, true]);
    await audio.setSpeaker('AAA:main', { volume: 50 });
    assert.deepEqual([living.device.mute, speaker('AAA').muted], [false, false]);
  });

  it('passes on the cover, but only from the speaker itself', async () => {
    const { audio, living, speaker } = await setup();
    Object.assign(living.device, { power: 'on', input: 'spotify' });
    living.event({ main: { status_updated: true } });
    await until(() => speaker('AAA').art !== undefined);
    assert.match(speaker('AAA').art!, /^\/api\/art\/AAA:main\?v=/);
    assert.equal((await audio.artwork('AAA:main'))!.type, 'image/jpeg');
    living.device.artUrl = 'http://example.com/cover.jpg';
    const before = speaker('AAA').art;
    living.event({ main: { status_updated: true } });
    await until(() => speaker('AAA').art !== before);
    assert.equal(await audio.artwork('AAA:main'), undefined);
  });

  it('follows changes made elsewhere, through UDP events', async () => {
    const { living, speaker } = await setup();
    living.device.power = 'on';
    living.event({ main: { power: 'on' } });
    await until(() => speaker('AAA').power);
  });

  it('builds and dissolves a group in the order the specification gives', async () => {
    const { audio, speaker, log, kitchen } = await setup();
    await audio.setGroup('AAA:main', ['BBB:main']);
    assert.deepEqual(log.map((l) => l.replace(/\?.*/, '')), [
      'Living Room main/setPower',
      'Kitchen main/setPower',
      'Kitchen dist/setClientInfo',
      'Living Room dist/setServerInfo',
      'Living Room dist/startDistribution',
    ]);
    assert.equal(speaker('BBB').linkedTo, 'AAA:main');
    log.length = 0;
    await audio.setGroup('AAA:main', []);
    assert.deepEqual(log, ['Kitchen dist/setClientInfo', 'Living Room dist/stopDistribution', 'Living Room dist/setServerInfo']);
    assert.equal(speaker('BBB').linkedTo, undefined);
    assert.equal(kitchen.device.role, 'none');
  });

  it('takes a grouped speaker out of the group when it is turned off', async () => {
    const { audio, living, kitchen } = await setup();
    await audio.setGroup('AAA:main', ['BBB:main']);
    await audio.setSpeaker('BBB:main', { power: false });
    assert.deepEqual([kitchen.device.role, kitchen.device.power, living.device.role], ['none', 'standby', 'none']);
  });

  it('shows one unreachable speaker as offline and keeps the other working', async () => {
    const { audio, kitchen, speaker } = await setup(50);
    kitchen.close();
    await until(() => !speaker('BBB').online);
    await assert.rejects(audio.setSpeaker('BBB:main', { power: true }), /offline/);
    await audio.setSpeaker('AAA:main', { power: true });
    assert.equal(speaker('AAA').power, true);
  });

  it('refuses addresses outside the home network', async () => {
    const audio = new YamahaAudio(new ConfigStore());
    await assert.rejects(audio.probe('8.8.8.8'), /home network/);
  });
});
