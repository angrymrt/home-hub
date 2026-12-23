import type { Speaker } from '../../../../shared/model.ts';
import type { AudioAdapter } from '../types.ts';
import { MockBase } from './base.ts';

const inputs = [
  { id: 'net_radio', name: 'Net Radio' },
  { id: 'spotify', name: 'Spotify' },
  { id: 'bluetooth', name: 'Bluetooth' },
  { id: 'tv', name: 'TV' },
];

const speaker = (id: string, name: string, power: boolean, volume: number): Speaker => ({
  id,
  name,
  online: true,
  power,
  volume,
  input: 'net_radio',
  inputs,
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

  async setSpeaker(id: string, patch: { power?: boolean; volume?: number; input?: string }): Promise<void> {
    const target = this.#require(id);
    if (patch.input !== undefined && !target.inputs.some((i) => i.id === patch.input)) {
      throw new Error('Unknown input');
    }
    await this.roundTrip();
    Object.assign(target, patch);
    if (patch.power === false || patch.input !== undefined) delete target.linkedTo;
    if (patch.power === false) this.#unlinkFollowers(id);
    this.emit();
  }

  #unlinkFollowers(masterId: string): void {
    for (const s of this.#speakers.values()) if (s.linkedTo === masterId) delete s.linkedTo;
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
