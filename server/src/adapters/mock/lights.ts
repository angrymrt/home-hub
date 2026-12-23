import type { LightGroup, Scene } from '../../../../shared/model.ts';
import type { LightsAdapter } from '../types.ts';
import { MockBase } from './base.ts';

const scenes = (room: string): Scene[] =>
  ['Bright', 'Relax', 'Read', 'Nightlight'].map((name) => ({ id: `${room}-${name.toLowerCase()}`, name }));

const group = (id: string, name: string, on: boolean, brightness: number, kind: LightGroup['kind'] = 'room'): LightGroup => ({
  id,
  kind,
  name,
  online: true,
  on,
  brightness,
  scenes: scenes(id),
});

export class MockLights extends MockBase implements LightsAdapter {
  #linkAttempts = 0;
  #groups = new Map(
    [
      group('living', 'Living Room', true, 70),
      group('kitchen', 'Kitchen', true, 100),
      group('bedroom', 'Bedroom', false, 40),
      group('kids', 'Kids Room', false, 60),
      group('office', 'Office', false, 80),
      group('hall', 'Hallway', false, 50),
      group('downstairs', 'Downstairs', false, 80, 'zone'),
      { ...group('table', 'Dining Table', true, 60, 'zone'), parentId: 'living' },
      { ...group('reading', 'Reading Corner', false, 40, 'zone'), parentId: 'living' },
    ].map((g) => [g.id, g]),
  );

  status() {
    return { online: true, mock: true };
  }

  groups(): LightGroup[] {
    return [...this.#groups.values()].map((g) => ({ ...g }));
  }

  #require(id: string): LightGroup {
    const found = this.#groups.get(id);
    if (!found) throw new Error('Unknown room');
    if (!found.online) throw new Error(`${found.name} is offline`);
    return found;
  }

  async setGroup(id: string, patch: { on?: boolean; brightness?: number }): Promise<void> {
    const target = this.#require(id);
    await this.roundTrip();
    if (patch.brightness !== undefined) Object.assign(target, { brightness: patch.brightness, on: true });
    if (patch.on !== undefined) target.on = patch.on;
    delete target.activeSceneId;
    this.emit();
  }

  async activateScene(groupId: string, sceneId: string): Promise<void> {
    const target = this.#require(groupId);
    if (!target.scenes.some((s) => s.id === sceneId)) throw new Error('Unknown scene');
    await this.roundTrip();
    Object.assign(target, { on: true, activeSceneId: sceneId });
    this.emit();
  }

  async allOff(): Promise<void> {
    await this.roundTrip();
    for (const g of this.#groups.values()) if (g.online) Object.assign(g, { on: false, activeSceneId: undefined });
    this.emit();
  }

  async probe(address: string) {
    return { id: 'mock-bridge', name: 'Demo Hue Bridge', address };
  }

  async discover() {
    await this.roundTrip();
    return [{ id: 'mock-bridge', name: 'Demo Hue Bridge', address: '192.0.2.10' }];
  }

  /** The first attempt behaves as if the link button was not pressed yet. */
  async pair(deviceId: string) {
    if (deviceId !== 'mock-bridge') throw new Error('Unknown bridge');
    await this.roundTrip();
    this.#linkAttempts += 1;
    return this.#linkAttempts % 2 === 1
      ? { paired: false, message: 'Press the round button on the bridge, then tap Pair again.' }
      : { paired: true, message: 'Paired with the demo bridge.' };
  }

  setOnline(id: string, online: boolean): void {
    const target = this.#groups.get(id);
    if (!target) return;
    target.online = online;
    this.emit();
  }
}
