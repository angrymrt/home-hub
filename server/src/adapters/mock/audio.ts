import type { PlaybackAction } from '../../../../shared/commands.ts';
import type { RadioMenu, RadioStep, Speaker } from '../../../../shared/model.ts';
import type { AudioAdapter } from '../types.ts';
import { MockBase } from './base.ts';

const inputs = [
  { id: 'net_radio', name: 'Net Radio' },
  { id: 'spotify', name: 'Spotify' },
  { id: 'bluetooth', name: 'Bluetooth' },
  { id: 'tv', name: 'TV' },
];

const songs = ['Morning Light', 'Paper Boats', 'Slow River'];

const demoStations = ['Radio One', 'Radio Two', 'Jazz FM', 'Classic', 'News 24', 'Rock City', 'Soul', 'Kids FM', 'Folk', 'Dance'];

const speaker = (id: string, name: string, power: boolean, volume: number): Speaker => ({
  id,
  name,
  online: true,
  power,
  volume,
  muted: false,
  input: 'spotify',
  art: `/api/art/${id}:demo`,
  transport: { playing: true, previous: true, next: true, position: 42, duration: 214, at: Date.now() },
  nowPlaying: { title: 'Morning Light', artist: 'The Demo Band' },
  inputs,
  stations: [
    { num: 1, name: 'Radio One' },
    { num: 2, name: 'Jazz FM' },
    { num: 3, name: 'Classic' },
  ],
});

export class MockAudio extends MockBase implements AudioAdapter {
  #speakers = new Map(
    [
      speaker('spk-living', 'Living Room', true, 30),
      speaker('spk-kitchen', 'Kitchen', false, 25),
      speaker('spk-bedroom', 'Bedroom', false, 15),
    ].map((s) => [s.id, s]),
  );

  status() {
    return { online: true, mock: true };
  }

  speakers(): Speaker[] {
    return [...this.#speakers.values()].map((s) => ({ ...s }));
  }

  #require(id: string): Speaker {
    const found = this.#speakers.get(id);
    if (!found) throw new Error('Unknown speaker');
    if (!found.online) throw new Error(`${found.name} is offline`);
    return found;
  }

  async setSpeaker(id: string, patch: { power?: boolean; volume?: number; mute?: boolean; input?: string; station?: number }): Promise<void> {
    const target = this.#require(id);
    if (patch.input !== undefined && !target.inputs.some((i) => i.id === patch.input)) {
      throw new Error('Unknown input');
    }
    const station = target.stations.find((p) => p.num === patch.station);
    if (patch.station !== undefined && !station) throw new Error('Unknown station');
    await this.roundTrip();
    const { station: _, mute, ...rest } = patch;
    Object.assign(target, rest);
    if (mute !== undefined) target.muted = mute;
    else if (patch.volume !== undefined) target.muted = false;
    if (patch.input !== undefined) delete target.station;
    if (patch.input !== undefined || station) {
      delete target.nowPlaying;
      delete target.art;
      delete target.transport;
    }
    if (patch.power === false) delete target.transport;
    if (station) Object.assign(target, { input: 'net_radio', station: station.name });
    if (patch.power === false || patch.input !== undefined || station) delete target.linkedTo;
    if (patch.power === false) this.#unlinkFollowers(id);
    this.emit();
  }

  #unlinkFollowers(masterId: string): void {
    for (const s of this.#speakers.values()) if (s.linkedTo === masterId) delete s.linkedTo;
  }

  async setPlayback(id: string, action: PlaybackAction): Promise<void> {
    const target = this.#require(id);
    if (!target.transport) throw new Error('Nothing to control');
    await this.roundTrip();
    const { position = 0, at = Date.now(), playing } = target.transport;
    if (action === 'play' || action === 'pause') {
      const passed = playing ? (Date.now() - at) / 1000 : 0;
      target.transport = { ...target.transport, playing: action === 'play', position: position + passed, at: Date.now() };
    } else {
      const at = songs.indexOf(target.nowPlaying?.title ?? '');
      const title = songs[(at + (action === 'next' ? 1 : songs.length - 1)) % songs.length]!;
      target.nowPlaying = { title, artist: 'The Demo Band' };
      target.transport = { ...target.transport, playing: true, position: 0, at: Date.now() };
    }
    this.emit();
  }

  async setFavourite(id: string, remove?: number): Promise<void> {
    const target = this.#require(id);
    if (remove === undefined && (target.input !== 'net_radio' || !target.station)) throw new Error('No station to save');
    await this.roundTrip();
    if (remove !== undefined) target.stations = target.stations.filter((s) => s.num !== remove);
    else if (!target.stations.some((s) => s.name === target.station)) {
      const num = Math.max(0, ...target.stations.map((s) => s.num)) + 1;
      target.stations = [...target.stations, { num, name: target.station! }];
    }
    this.emit();
  }

  #path: number[] = [];

  async browseRadio(id: string, step: RadioStep): Promise<RadioMenu> {
    this.#require(id);
    await this.roundTrip();
    if (step.top) this.#path = [];
    else if (step.back) this.#path.pop();
    else if (step.open !== undefined) this.#path.push(step.open);
    const depth = this.#path.length;
    const names = depth === 0 ? ['Countries', 'Genres'] : depth === 1 ? ['Netherlands', 'Belgium', 'France'] : demoStations;
    const offset = Math.floor((step.offset ?? 0) / 8) * 8;
    return {
      title: depth === 0 ? 'Net Radio' : depth === 1 ? 'Countries' : 'Netherlands',
      depth,
      offset,
      total: names.length,
      items: names.slice(offset, offset + 8).map((name, i) => ({ index: offset + i, name, folder: depth < 2, playable: depth === 2 })),
    };
  }

  async playRadio(id: string, index: number): Promise<void> {
    const target = this.#require(id);
    const station = demoStations[index];
    if (this.#path.length < 2 || !station) throw new Error('Unknown station');
    await this.roundTrip();
    Object.assign(target, { power: true, input: 'net_radio', station });
    delete target.nowPlaying;
    delete target.art;
    delete target.transport;
    delete target.linkedTo;
    this.emit();
  }

  async setGroup(masterId: string, memberIds: string[]): Promise<void> {
    const master = this.#require(masterId);
    const members = memberIds.map((id) => this.#require(id));
    await this.roundTrip();
    this.#unlinkFollowers(masterId);
    if (members.length) {
      master.power = true;
      delete master.linkedTo;
    }
    for (const member of members) Object.assign(member, { power: true, linkedTo: masterId });
    this.emit();
  }

  async artwork() {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#d9577a"/>
      <circle cx="62" cy="38" r="26" fill="#f6c453"/><path d="M0 100V70L35 45l30 30 15-10 20 15v20z" fill="#2c3e73"/></svg>`;
    return { type: 'image/svg+xml', body: Buffer.from(svg) };
  }

  async probe(address: string) {
    return { id: 'spk-demo', name: 'Demo speaker', address };
  }

  async add(): Promise<void> {}

  async remove(): Promise<void> {
    throw new Error('Demo speakers cannot be removed');
  }

  async discover() {
    await this.roundTrip();
    return this.speakers().map((s, i) => ({ id: s.id, name: s.name, address: `192.0.2.${21 + i}` }));
  }

  setOnline(id: string, online: boolean): void {
    const target = this.#speakers.get(id);
    if (!target) return;
    target.online = online;
    this.emit();
  }
}
