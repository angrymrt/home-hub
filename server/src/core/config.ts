import { join } from 'node:path';
import type { Place, Settings, TileSize, WasteAddress } from '../../../shared/model.ts';
import { readJson, writeJson } from './files.ts';

export interface Config {
  settings: Settings;
  /** Rooms without Hue lights, added in setup. */
  extraRooms: { id: string; name: string }[];
  speakerRooms: Record<string, string>; // speaker id -> room id
  hiddenRooms: string[];
  smallRooms: string[]; // from before tiles had sizes; only read
  /** Saved by editing the dashboard. Names are from the first version, with five fixed sizes. */
  tileSizes?: Record<string, TileSize | string>;
  roomOrder: string[]; // rooms not listed follow in their natural order
  speakers: { id: string; address: string; name: string }[]; // added MusicCast devices
  place?: Place; // for the weather
  waste?: WasteAddress; // for the collection calendar
}

export const defaultConfig = (): Config => ({
  settings: { maxVolume: 60, language: 'en', calendarEvents: 5, wasteIn: 'both', sunInBar: false, timerChoices: [1, 5, 10, 15] },
  extraRooms: [],
  speakerRooms: {},
  hiddenRooms: [],
  smallRooms: [],
  roomOrder: [],
  speakers: [],
});

export class ConfigStore {
  #path: string | undefined;
  current: Config;

  /** Without a data folder the config lives in memory only (used by tests). */
  constructor(dataDir?: string, initial: Config = defaultConfig()) {
    this.#path = dataDir ? join(dataDir, 'config.json') : undefined;
    const saved = this.#path ? readJson<Partial<Config>>(this.#path, {}) : {};
    // Merged one level deeper for settings, so one added later still gets its default.
    this.current = { ...initial, ...saved, settings: { ...initial.settings, ...saved.settings } };
  }

  update(change: Partial<Config>): void {
    this.current = { ...this.current, ...change };
    if (this.#path) writeJson(this.#path, this.current);
  }
}
