// Yamaha MusicCast through the Extended Control API (Basic and Advanced specifications).
import { createHash, randomBytes } from 'node:crypto';
import { createSocket, type Socket } from 'node:dgram';
import { setTimeout as sleep } from 'node:timers/promises';
import type { PlaybackAction } from '../../../../shared/commands.ts';
import type { FoundDevice, IntegrationStatus, RadioMenu, RadioStep, Speaker, SpeakerInput, Station } from '../../../../shared/model.ts';
import type { ConfigStore } from '../../core/config.ts';
import { log } from '../../core/log.ts';
import type { Artwork, AudioAdapter } from '../types.ts';
import { Refused, YamahaClient } from './client.ts';
import { findSpeakers } from './discovery.ts';

export interface YamahaOptions {
  port?: number;
  eventPort?: number;
  find?: () => Promise<string[]>;
  pollMs?: number;
  /** When to look, after switching a speaker on, whether Spotify needs a push. */
  resumeMs?: number[];
}

interface Zone {
  id: string;
  isZoneB: boolean;
  min: number;
  max: number;
  step: number;
  inputs: string[];
  power: boolean;
  volume: number; // the device's own scale
  muted: boolean;
  input: string;
}

interface Group {
  id: string;
  role: 'server' | 'client' | 'none';
  serverZone: string;
  clients: string[]; // addresses
  building: boolean;
}

const noGroup: Group = { id: '', role: 'none', serverZone: 'main', clients: [], building: false };

interface Playing {
  input: string;
  artist: string;
  track: string;
  running: boolean;
  /** What the player accepts right now. */
  can: { pause: boolean; previous: boolean; next: boolean };
  /** Seconds into a Spotify song at the moment `at`, and its length. */
  time?: { position: number; duration: number; at: number };
  /** Cover image on the device itself. */
  artPath: string;
}

interface Device {
  id: string;
  name: string;
  address: string;
  client: YamahaClient;
  online: boolean;
  failures: number;
  zones: Zone[];
  serverZones: string[];
  group: Group;
  stations: Station[];
  /** What the device's streaming player is doing; Spotify Connect shows up here too. */
  playing: Playing | undefined;
  /** The last cover seen: a speaker that resumes a song does not report its cover again. */
  cover?: { song: string; artPath: string; image?: Artwork };
}

const inputNames: Record<string, string> = {
  net_radio: 'Net Radio', spotify: 'Spotify', airplay: 'AirPlay', bluetooth: 'Bluetooth', server: 'Music server',
  usb: 'USB', tuner: 'Radio', tv: 'TV', cd: 'CD', phono: 'Record player', optical: 'Optical', optical1: 'Optical 1',
  optical2: 'Optical 2', coaxial: 'Coaxial', deezer: 'Deezer', tidal: 'Tidal', qobuz: 'Qobuz', analog: 'Analog',
  aux: 'AUX', bd_dvd: 'Blu-ray', multi_ch: 'Multi channel', amazon_music: 'Amazon Music', radiko: 'Radiko',
};
const inputName = (id: string): string => inputNames[id] ?? id.replace(/_/g, ' ').replace(/^(hdmi|av|line|audio)/, (p) => p.toUpperCase());
const hidden = new Set(['mc_link', 'main_sync', 'none']);

/** Judged by content; Yamaha also has an encrypted format that a browser cannot show. */
function imageType(body: Uint8Array): string | undefined {
  if (body[0] === 0xff && body[1] === 0xd8) return 'image/jpeg';
  if (body[0] === 0x89 && body[1] === 0x50) return 'image/png';
  if (body[0] === 0x42 && body[1] === 0x4d) return 'image/bmp';
  return undefined;
}

const privateAddress = /^(10|127|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\./;

export class YamahaAudio implements AudioAdapter {
  #config: ConfigStore;
  #options: Required<YamahaOptions>;
  #devices = new Map<string, Device>();
  #found = new Map<string, string>(); // device id -> address
  #listeners: (() => void)[] = [];
  #socket: Socket | undefined;
  #eventPort: number | undefined;
  #timer: NodeJS.Timeout | undefined;
  #pending = new Map<string, NodeJS.Timeout>();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(config: ConfigStore, options: YamahaOptions = {}) {
    this.#config = config;
    this.#options = { port: 80, eventPort: 41100, find: findSpeakers, pollMs: 30_000, resumeMs: [1500, 3000, 4000], ...options };
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }

  status(): IntegrationStatus {
    if (!this.#devices.size) return { online: false, mock: false, detail: 'No speakers added yet' };
    const online = [...this.#devices.values()].some((d) => d.online);
    return { online, mock: false, detail: online ? undefined : 'Cannot reach the speakers' };
  }

  #newDevice(id: string, address: string, name: string): Device {
    const client = new YamahaClient(address, this.#options.port, () => this.#eventPort);
    return { id, name, address, client, online: false, failures: 0, zones: [], serverZones: [], group: noGroup, stations: [], playing: undefined };
  }

  async start(): Promise<void> {
    await this.#listen();
    for (const saved of this.#config.current.speakers) {
      this.#devices.set(saved.id, this.#newDevice(saved.id, saved.address, saved.name));
    }
    // In the background: an unreachable speaker must not delay startup.
    void this.#poll();
  }

  async stop(): Promise<void> {
    clearTimeout(this.#timer);
    for (const timer of this.#pending.values()) clearTimeout(timer);
    this.#socket?.close();
    this.#socket = undefined;
    this.#devices.clear();
  }

  /** Binds the preferred event port, or any free one. Without events, polling still works. */
  async #listen(): Promise<void> {
    for (const port of [this.#options.eventPort, 0]) {
      const socket = createSocket('udp4');
      const bound = await new Promise<boolean>((resolve) => {
        socket.once('error', () => resolve(false));
        socket.bind(port, () => resolve(true));
      });
      if (!bound) {
        socket.close();
        continue;
      }
      socket.on('error', (error) => log(`yamaha: ${error.message}`));
      socket.on('message', (message, sender) => this.#event(message, sender.address));
      this.#socket = socket;
      this.#eventPort = socket.address().port;
      return;
    }
  }

  #event(message: Buffer, from: string): void {
    const device = [...this.#devices.values()].find((d) => d.address === from);
    if (!device) return;
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(message.toString());
    } catch {
      return;
    }
    // Playback progress arrives every second; only zone and grouping changes matter here.
    const netusb = event.netusb as { play_info_updated?: boolean; preset_info_updated?: boolean } | undefined;
    const radio = netusb?.play_info_updated || netusb?.preset_info_updated;
    if (!radio && !['main', 'zone2', 'zone3', 'zone4', 'dist'].some((key) => key in event)) return;
    if (this.#pending.has(device.id)) return;
    this.#pending.set(
      device.id,
      setTimeout(async () => {
        this.#pending.delete(device.id);
        await this.#refresh(device);
      }, 100),
    );
  }

  async #poll(): Promise<void> {
    clearTimeout(this.#timer);
    await Promise.all([...this.#devices.values()].map((d) => this.#refresh(d)));
    const all = [...this.#devices.values()];
    if (all.some((d) => d.failures >= 3)) await this.#followAddresses();
    // Look again sooner while something is offline or a group is forming.
    // Songs change on their own, so look more often while something plays, in case events are blocked.
    const hurry = all.some((d) => d.group.building)
      ? 2000
      : all.some((d) => d.playing?.running)
        ? 5000
        : all.some((d) => !d.online)
          ? 10_000
          : this.#options.pollMs;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#poll(), Math.min(hurry, this.#options.pollMs));
    this.#timer.unref();
  }

  /** The router may have handed out new addresses; the device id stays the same. */
  async #followAddresses(): Promise<void> {
    for (const address of await this.#options.find().catch(() => [])) {
      const info = await new YamahaClient(address, this.#options.port).get('system/getDeviceInfo').catch(() => undefined);
      const device = this.#devices.get(String(info?.device_id));
      if (device && device.address !== address) {
        device.address = address;
        device.client = new YamahaClient(address, this.#options.port, () => this.#eventPort);
        device.failures = 0;
        this.#save();
      }
    }
  }

  async #refresh(device: Device): Promise<void> {
    const snapshot = () => JSON.stringify([device.online, device.zones, device.group, device.stations, device.playing]);
    const before = snapshot();
    try {
      if (!device.zones.length || !device.online) await this.#load(device);
      for (const zone of device.zones) {
        const status = await device.client.get(`${zone.id}/getStatus`);
        Object.assign(zone, { power: status.power === 'on', volume: status.volume ?? zone.min, muted: Boolean(status.mute), input: status.input });
      }
      const info = await device.client.get('dist/getDistributionInfo').catch((error) => {
        if (error instanceof Refused) return undefined;
        throw error;
      });
      device.group = info
        ? {
            id: String(info.group_id ?? ''),
            role: info.role ?? 'none',
            serverZone: info.server_zone ?? 'main',
            clients: (info.client_list ?? []).map((c: { ip_address: string }) => c.ip_address),
            building: info.status === 'building',
          }
        : noGroup;
      await this.#readPlayer(device);
      device.online = true;
      device.failures = 0;
    } catch (error) {
      if (device.online) log(`yamaha: lost ${device.name}: ${(error as Error).message}`);
      device.online = false;
      device.failures += 1;
    }
    if (snapshot() !== before) this.#emit();
  }

  /** The saved Net Radio presets, and what is playing. */
  async #readPlayer(device: Device): Promise<void> {
    // A model without a streaming player says no; that is not a fault.
    const optional = (path: string) =>
      device.client.get(path).catch((error) => {
        if (error instanceof Refused) return undefined;
        throw error;
      });
    if (device.zones.some((z) => z.inputs.includes('net_radio'))) {
      const presets = await optional('netusb/getPresetInfo');
      device.stations = (presets?.preset_info ?? []).flatMap((p: { input?: string; text?: string }, index: number) =>
        p.input === 'net_radio' && p.text ? [{ num: index + 1, name: p.text }] : [],
      );
    }
    const info = device.zones.some((z) => z.power) ? await optional('netusb/getPlayInfo') : undefined;
    const before = device.playing;
    device.playing =
      info && (info.playback === 'play' || info.playback === 'pause')
        ? {
            input: String(info.input),
            artist: String(info.artist ?? ''),
            track: String(info.track ?? ''),
            running: info.playback === 'play',
            // Bit field from the specification: 4 pause, 8 previous, 16 next.
            can: { pause: Boolean(info.attribute & 4), previous: Boolean(info.attribute & 8), next: Boolean(info.attribute & 16) },
            artPath: String(info.albumart_url ?? ''),
          }
        : undefined;
    // The specification marks an unknown time with a negative position or a length of 0.
    if (device.playing?.input === 'spotify' && info.total_time > 0 && info.play_time >= 0) {
      const time = { position: Number(info.play_time), duration: Number(info.total_time), at: Date.now() };
      // A paused song that has not moved is not news.
      const still = !device.playing.running && before?.time?.position === time.position && before.time.duration === time.duration;
      device.playing.time = still ? before.time : time;
    }
    this.#keepCover(device);
  }

  #keepCover(device: Device): void {
    const playing = device.playing;
    if (!playing?.track) return;
    const song = JSON.stringify([playing.input, playing.artist, playing.track]);
    if (!playing.artPath) {
      if (device.cover?.song === song && device.cover.image) playing.artPath = device.cover.artPath;
      return;
    }
    if (device.cover?.artPath === playing.artPath && device.cover.song === song) return;
    const cover: NonNullable<Device['cover']> = { song, artPath: playing.artPath };
    device.cover = cover;
    // Fetched now: the speaker may no longer serve it after it has been off.
    void this.#fetchCover(device, cover.artPath).then((image) => (cover.image = image), () => {});
  }

  /** Name, zones and their inputs and volume range. */
  async #load(device: Device): Promise<void> {
    const info = await device.client.get('system/getDeviceInfo');
    if (String(info.device_id) !== device.id) throw new Error('A different device answers at this address');
    const network = await device.client.get('system/getNetworkStatus');
    const features = await device.client.get('system/getFeatures');
    const name = String(network.network_name || info.model_name);
    device.serverZones = features.distribution?.server_zone_list ?? ['main'];
    device.zones = (features.zone ?? []).map((z: any): Zone => {
      const range = (z.range_step ?? []).find((r: any) => r.id === 'volume') ?? { min: 0, max: 100, step: 1 };
      return {
        id: z.id,
        isZoneB: Boolean(z.zone_b),
        min: range.min,
        max: range.max,
        step: range.step || 1,
        inputs: (z.input_list ?? []).filter((i: string) => !hidden.has(i)),
        power: false,
        volume: range.min,
        muted: false,
        input: '',
      };
    });
    if (name !== device.name) {
      device.name = name;
      this.#save();
    }
  }

  #save(): void {
    this.#config.update({ speakers: [...this.#devices.values()].map(({ id, address, name }) => ({ id, address, name })) });
  }

  speakers(): Speaker[] {
    const servers = [...this.#devices.values()].filter((d) => d.online && d.group.role === 'server');
    return [...this.#devices.values()].flatMap((device): Speaker[] => {
      // Never reached since startup: show one offline speaker under its saved name.
      if (!device.zones.length) {
        return [{ id: `${device.id}:main`, name: device.name, online: false, power: false, volume: 0, muted: false, input: '', inputs: [], stations: [] }];
      }
      return device.zones.map((zone) => {
        const master =
          device.group.role === 'client' && zone.input === 'mc_link' && zone.power
            ? servers.find((s) => s.group.id === device.group.id)
            : undefined;
        const suffix = zone.id === 'main' ? '' : zone.isZoneB ? ' (Zone B)' : ` (Zone ${zone.id.slice(4)})`;
        const playing = zone.power && device.playing?.input === zone.input ? device.playing : undefined;
        const inputs: SpeakerInput[] = zone.inputs.map((id) => ({ id, name: inputName(id) }));
        return {
          id: `${device.id}:${zone.id}`,
          name: device.name + suffix,
          online: device.online,
          power: zone.power,
          volume: Math.round(((zone.volume - zone.min) / (zone.max - zone.min || 1)) * 100),
          muted: zone.muted,
          input: zone.input,
          inputs,
          stations: zone.inputs.includes('net_radio') ? device.stations : [],
          // For Net Radio the "artist" field holds the station name.
          station: playing?.input === 'net_radio' ? playing.artist || undefined : undefined,
          // The version in the path changes with the cover, so the browser can cache it.
          art: playing?.artPath
            ? `/api/art/${device.id}:${zone.id}?v=${createHash('sha1').update(playing.artPath).digest('hex').slice(0, 10)}`
            : undefined,
          // Only Spotify for now; other sources have their own rules.
          transport:
            playing?.input === 'spotify' && playing.can.pause
              ? { playing: playing.running, previous: playing.can.previous, next: playing.can.next, ...playing.time }
              : undefined,
          nowPlaying: playing?.track ? { title: playing.track, artist: playing.artist } : undefined,
          linkedTo: master && `${master.id}:${master.group.serverZone}`,
          grouping: device.group.building || undefined,
        };
      });
    });
  }

  #target(speakerId: string): { device: Device; zone: Zone } {
    const [deviceId, zoneId] = speakerId.split(':');
    const device = this.#devices.get(deviceId!);
    const zone = device?.zones.find((z) => z.id === zoneId);
    if (!device || !zone) throw new Error('Unknown speaker');
    if (!device.online) throw new Error(`${device.name} is offline`);
    return { device, zone };
  }

  /** Grouping takes several calls on several devices, so these changes run one after another. */
  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(work);
    this.#queue = result.catch(() => {});
    return result;
  }

  async setSpeaker(id: string, patch: { power?: boolean; volume?: number; mute?: boolean; input?: string; station?: number }): Promise<void> {
    const { device, zone } = this.#target(id);
    if (patch.input !== undefined && !zone.inputs.includes(patch.input)) throw new Error('Unknown input');
    // Per the specification, a device leaving on its own must also be taken out of its group.
    const station = device.stations.find((p) => p.num === patch.station);
    if (patch.station !== undefined && !station) throw new Error('Unknown station');
    if (patch.power === false || patch.input !== undefined || station) {
      await this.#inTurn(async () => {
        if (device.group.role === 'client' && zone.input === 'mc_link') await this.#leave(device);
        else if (patch.power === false && device.group.role === 'server' && device.group.serverZone === zone.id) {
          await this.#dissolve(device);
        }
      });
    }
    const wakes = patch.power === true && !zone.power;
    if (patch.power !== undefined) {
      await device.client.get(`${zone.id}/setPower?power=${patch.power ? 'on' : 'standby'}`);
      zone.power = patch.power;
    }
    if (patch.input !== undefined) {
      await device.client.get(`${zone.id}/setInput?input=${encodeURIComponent(patch.input)}`);
      zone.input = patch.input;
    }
    if (station) {
      await device.client.get(`netusb/recallPreset?zone=${zone.id}&num=${station.num}`);
      zone.input = 'net_radio';
      device.playing = { input: 'net_radio', artist: station.name, track: '', running: true, can: { pause: false, previous: false, next: false }, artPath: '' };
    }
    if (patch.volume !== undefined) {
      const raw = zone.min + Math.round(((patch.volume / 100) * (zone.max - zone.min)) / zone.step) * zone.step;
      await device.client.get(`${zone.id}/setVolume?volume=${raw}`);
      zone.volume = raw;
    }
    // As on a phone: choosing a volume also unmutes.
    const mute = patch.mute ?? (patch.volume !== undefined && zone.muted ? false : undefined);
    if (mute !== undefined) {
      await device.client.get(`${zone.id}/setMute?enable=${mute}`);
      zone.muted = mute;
    }
    this.#emit();
    // Not awaited: the speaker needs a few seconds after waking up.
    if (wakes && zone.input === 'spotify') void this.#resume(device, zone);
  }

  /** A speaker that was off does not pick Spotify up by itself. */
  async #resume(device: Device, zone: Zone): Promise<void> {
    for (const wait of this.#options.resumeMs) {
      await sleep(wait, undefined, { ref: false });
      // Switched off or over to something else in the meantime, or the adapter stopped.
      if (this.#devices.get(device.id) !== device || !zone.power || zone.input !== 'spotify') return;
      try {
        const info = await device.client.get('netusb/getPlayInfo');
        // Only a stopped player: a pause was someone's choice.
        if (info.input !== 'spotify' || info.playback !== 'stop') {
          await this.#refresh(device);
          return;
        }
        await device.client.get('netusb/setPlayback?playback=play');
      } catch (error) {
        log(`yamaha: could not resume ${device.name}: ${(error as Error).message}`);
      }
    }
  }

  async setPlayback(speakerId: string, action: PlaybackAction): Promise<void> {
    const { device, zone } = this.#target(speakerId);
    // The player belongs to the whole device, so make sure this zone is the one listening to it.
    if (!zone.power || zone.input !== 'spotify' || device.playing?.input !== 'spotify') throw new Error('Nothing to control');
    await device.client.get(`netusb/setPlayback?playback=${action}`);
    if (action === 'play' || action === 'pause') {
      const { time, running } = device.playing;
      // The clock stops or starts here, so count what has passed until now.
      if (time) {
        const position = time.position + (running ? (Date.now() - time.at) / 1000 : 0);
        device.playing.time = { ...time, position: Math.min(time.duration, position), at: Date.now() };
      }
      device.playing.running = action === 'play';
      this.#emit();
      return;
    }
    // The new song takes a moment. Events report it too, but they can be blocked.
    setTimeout(() => void this.#refresh(device), 800).unref();
  }

  async setFavourite(speakerId: string, remove?: number): Promise<void> {
    const { device, zone } = this.#target(speakerId);
    if (remove !== undefined) {
      // Only radio stations: the other presets belong to whoever made them in the MusicCast app.
      if (!device.stations.some((s) => s.num === remove)) throw new Error('Unknown station');
      await device.client.get(`netusb/clearPreset?num=${remove}`);
    } else {
      const name = device.playing?.input === 'net_radio' ? device.playing.artist : '';
      if (!zone.power || zone.input !== 'net_radio' || !name) throw new Error('No station to save');
      if (device.stations.some((s) => s.name === name)) return;
      // Presets are shared with other sources, so look for a slot that is really empty.
      const presets = await device.client.get('netusb/getPresetInfo');
      const free = (presets.preset_info ?? []).findIndex((p: { input?: string }) => p.input === 'unknown');
      if (free < 0) throw new Error('All favourite places are full');
      await device.client.get(`netusb/storePreset?num=${free + 1}`);
    }
    await this.#refresh(device);
  }

  async browseRadio(speakerId: string, step: RadioStep): Promise<RadioMenu> {
    const { device, zone } = this.#target(speakerId);
    if (!zone.inputs.includes('net_radio')) throw new Error('This speaker has no radio');
    const move = (query: string) => device.client.get(`netusb/setListControl?list_id=main&${query}`);
    const page = async (offset: number) => {
      // A menu is fetched from the internet and may take a moment to be there.
      for (let attempt = 0; ; attempt += 1) {
        try {
          const list = await device.client.get(`netusb/getListInfo?input=net_radio&index=${offset}&size=8&lang=en`);
          if (list.list_info?.length || attempt >= 5) return list;
        } catch (error) {
          if (!(error instanceof Refused) || attempt >= 5) throw error;
        }
        await sleep(400);
      }
    };
    if (step.open !== undefined) await move(`type=select&index=${step.open}`);
    else if (step.back) await move('type=return');
    else if (step.top) {
      for (let depth = (await page(0)).menu_layer; depth > 0; depth -= 1) await move('type=return');
    }
    // The specification only accepts offsets in steps of 8.
    const list = await page(Math.floor((step.offset ?? 0) / 8) * 8);
    return {
      title: String(list.menu_name ?? ''),
      depth: Number(list.menu_layer ?? 0),
      offset: Number(list.index ?? 0),
      total: Number(list.max_line ?? 0),
      // Attribute bits: 2 can be opened, 4 can be played.
      items: (list.list_info ?? []).map((item: { text?: string; attribute?: number }, i: number) => ({
        index: Number(list.index ?? 0) + i,
        name: String(item.text ?? ''),
        folder: Boolean((item.attribute ?? 0) & 2),
        playable: Boolean((item.attribute ?? 0) & 4),
      })),
    };
  }

  async playRadio(speakerId: string, index: number): Promise<void> {
    const { device, zone } = this.#target(speakerId);
    if (!zone.inputs.includes('net_radio')) throw new Error('This speaker has no radio');
    // A speaker that plays along with another one leaves it first.
    if (!zone.power || zone.input === 'mc_link') await this.setSpeaker(speakerId, { power: true, input: 'net_radio' });
    await device.client.get(`netusb/setListControl?list_id=main&type=play&index=${index}&zone=${zone.id}`);
    zone.power = true;
    zone.input = 'net_radio';
    device.playing = undefined;
    this.#emit();
    setTimeout(() => void this.#refresh(device), 1000).unref();
  }

  #serverOf(client: Device): Device | undefined {
    return [...this.#devices.values()].find((d) => d.group.role === 'server' && d.group.id === client.group.id);
  }

  async #clearClient(device: Device): Promise<void> {
    await device.client.post('dist/setClientInfo', { group_id: '', zone: device.zones.map((z) => z.id) });
    device.group = noGroup;
  }

  /** Takes one client out of its group. */
  async #leave(device: Device): Promise<void> {
    const server = this.#serverOf(device);
    await this.#clearClient(device);
    if (!server) return;
    const remaining = server.group.clients.filter((a) => a !== device.address);
    if (!remaining.length) return this.#dissolve(server);
    await server.client.post('dist/setServerInfo', {
      group_id: server.group.id,
      zone: server.group.serverZone,
      type: 'remove',
      client_list: [device.address],
    });
    await server.client.get(`dist/startDistribution?num=${this.#otherGroups(server)}`);
    server.group = { ...server.group, clients: remaining };
  }

  async #dissolve(server: Device): Promise<void> {
    const clients = [...this.#devices.values()].filter((d) => server.group.clients.includes(d.address));
    // An unreachable client must not keep the rest of the group together.
    await Promise.allSettled(clients.map((c) => this.#clearClient(c)));
    await server.client.get('dist/stopDistribution');
    await server.client.post('dist/setServerInfo', { group_id: '' });
    server.group = noGroup;
  }

  #otherGroups(server: Device): number {
    return [...this.#devices.values()].filter((d) => d !== server && d.group.role === 'server').length;
  }

  setGroup(masterId: string, memberIds: string[]): Promise<void> {
    return this.#inTurn(async () => {
      const { device: master, zone } = this.#target(masterId);
      const members = memberIds.map((id) => this.#target(id));
      if (members.some((m) => m.device === master)) throw new Error('Zones of one device cannot be grouped here');

      if (!members.length) {
        if (master.group.role === 'server') await this.#dissolve(master);
        this.#emit();
        void this.#poll(); // not awaited: an offline device elsewhere must not slow this down
        return;
      }
      if (!master.serverZones.includes(zone.id)) throw new Error('This zone cannot lead a group');
      if (master.group.role === 'client') await this.#leave(master);

      const wanted = new Map<Device, string[]>();
      for (const m of members) wanted.set(m.device, [...(wanted.get(m.device) ?? []), m.zone.id]);
      const existing = master.group.role === 'server' && master.group.serverZone === zone.id ? master.group : undefined;
      if (master.group.role === 'server' && !existing) await this.#dissolve(master);
      const groupId = existing?.id ?? randomBytes(16).toString('hex').toUpperCase();
      const addresses = [...wanted.keys()].map((d) => d.address);
      const removed = (existing?.clients ?? []).filter((a) => !addresses.includes(a));
      const added = addresses.filter((a) => !existing?.clients.includes(a));

      if (!zone.power) await master.client.get(`${zone.id}/setPower?power=on`);
      for (const [device, zones] of wanted) {
        if (device.group.role === 'server') await this.#dissolve(device);
        else if (device.group.role === 'client' && device.group.id !== groupId) await this.#leave(device);
        for (const z of zones) await device.client.get(`${z}/setPower?power=on`);
        await device.client.post('dist/setClientInfo', { group_id: groupId, zone: zones, server_ip_address: master.address });
      }
      for (const device of this.#devices.values()) {
        if (removed.includes(device.address)) await this.#clearClient(device).catch(() => {});
      }
      const server = { group_id: groupId, zone: zone.id };
      if (removed.length) await master.client.post('dist/setServerInfo', { ...server, type: 'remove', client_list: removed });
      if (added.length) await master.client.post('dist/setServerInfo', { ...server, type: 'add', client_list: added });
      await master.client.get(`dist/startDistribution?num=${this.#otherGroups(master)}`);
      await Promise.all([master, ...wanted.keys()].map((d) => this.#refresh(d)));
      void this.#poll(); // looks again soon while the group is still forming
    });
  }

  async artwork(speakerId: string): Promise<Artwork | undefined> {
    const device = this.#devices.get(speakerId.split(':')[0]!);
    const artPath = device?.playing?.artPath;
    if (!device || !artPath) return undefined;
    if (device.cover?.artPath === artPath && device.cover.image) return device.cover.image;
    return this.#fetchCover(device, artPath);
  }

  async #fetchCover(device: Device, artPath: string): Promise<Artwork | undefined> {
    const base = `http://${device.address}:${this.#options.port}`;
    const url = URL.parse(artPath, base);
    // Only ever fetch from the speaker itself, whatever it reports.
    if (!url || url.origin !== new URL(base).origin) return undefined;
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) });
    if (!response.ok || Number(response.headers.get('content-length')) > 5_000_000) return undefined;
    const body = new Uint8Array(await response.arrayBuffer());
    const type = imageType(body);
    return type && body.length <= 5_000_000 ? { type, body } : undefined;
  }

  /** Reads who is at an address, without changing anything. */
  async probe(address: string): Promise<FoundDevice> {
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(address) || !privateAddress.test(address)) {
      throw new Error('Enter the address of the speaker on your home network, such as 192.168.1.30');
    }
    const client = new YamahaClient(address, this.#options.port);
    const info = await client.get('system/getDeviceInfo').catch(() => {
      throw new Error('No MusicCast device answers at that address');
    });
    const network = await client.get('system/getNetworkStatus');
    const id = String(info.device_id);
    this.#found.set(id, address);
    return { id, name: String(network.network_name || info.model_name), address, added: this.#devices.has(id) };
  }

  async discover(): Promise<FoundDevice[]> {
    const results = await Promise.allSettled((await this.#options.find()).map((a) => this.probe(a)));
    return results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  }

  async add(deviceId: string): Promise<void> {
    const address = this.#found.get(deviceId);
    if (!address) throw new Error('Search for the speaker first');
    const device = this.#newDevice(deviceId, address, 'Speaker');
    this.#devices.set(deviceId, device);
    await this.#refresh(device);
    this.#save();
    this.#emit();
  }

  async remove(deviceId: string): Promise<void> {
    if (!this.#devices.delete(deviceId)) throw new Error('Unknown speaker');
    this.#save();
    this.#emit();
  }
}
