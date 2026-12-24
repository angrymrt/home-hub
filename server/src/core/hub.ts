// The one place commands go through. UI buttons use it now; the assistant will use it later.
import type { Command, CommandResult } from '../../../shared/commands.ts';
import type { HubState, Room, Speaker, LightGroup, TileSize, Timer } from '../../../shared/model.ts';
import type { AudioAdapter, LightsAdapter } from '../adapters/types.ts';
import { RainRadar } from '../adapters/weather/radar.ts';
import { CalendarService } from '../adapters/calendar/service.ts';
import { WasteService } from '../adapters/waste/ximmio.ts';
import { WeatherService } from '../adapters/weather/openMeteo.ts';
import type { ConfigStore } from './config.ts';
import { SecretStore } from './secrets.ts';
import { log } from './log.ts';

const byId = <T extends { id: string }>(items: T[]): Record<string, T> =>
  Object.fromEntries(items.map((item) => [item.id, item]));

/** Turns untrusted JSON into a command, or throws. */
export function parseCommand(input: unknown): Command {
  const c = input as Record<string, unknown> | null;
  const fail = (): never => {
    throw new Error('Invalid command');
  };
  if (!c || typeof c !== 'object') return fail();
  const text = (v: unknown): string => (typeof v === 'string' && v ? v : fail());
  const flag = (v: unknown): boolean | undefined => (v === undefined || typeof v === 'boolean' ? v : fail());
  const num = (v: unknown): number | undefined =>
    v === undefined || (typeof v === 'number' && Number.isFinite(v)) ? v : fail();

  switch (c.type) {
    case 'lights.set':
      return { type: c.type, lightGroupId: text(c.lightGroupId), on: flag(c.on), brightness: num(c.brightness) };
    case 'scene.activate':
      return { type: c.type, lightGroupId: text(c.lightGroupId), sceneId: text(c.sceneId) };
    case 'speaker.set':
      return {
        type: c.type,
        speakerId: text(c.speakerId),
        power: flag(c.power),
        volume: num(c.volume),
        mute: flag(c.mute),
        input: c.input === undefined ? undefined : text(c.input),
        station: num(c.station),
      };
    case 'speaker.playback': {
      const action = c.action;
      if (action !== 'play' && action !== 'pause' && action !== 'previous' && action !== 'next') return fail();
      return { type: c.type, speakerId: text(c.speakerId), action };
    }
    case 'speaker.favourite':
      return { type: c.type, speakerId: text(c.speakerId), remove: num(c.remove) };
    case 'speaker.pick': {
      const index = num(c.index);
      if (index === undefined || !Number.isInteger(index) || index < 0) return fail();
      return { type: c.type, speakerId: text(c.speakerId), index };
    }
    case 'speaker.group':
      return {
        type: c.type,
        masterId: text(c.masterId),
        memberIds: Array.isArray(c.memberIds) ? c.memberIds.map(text) : fail(),
      };
    case 'timer.set':
      return { type: c.type, seconds: num(c.seconds) ?? fail() };
    case 'all.off':
      return { type: c.type };
    default:
      return fail();
  }
}

const defined = <T extends object>(patch: T): T =>
  Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as T;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

const namedSizes: Record<string, TileSize> = {
  small: { w: 1, h: 1 },
  normal: { w: 1, h: 3 },
  wide: { w: 2, h: 3 },
  tall: { w: 1, h: 6 },
  large: { w: 2, h: 6 },
};

export class Hub {
  lights: LightsAdapter;
  audio: AudioAdapter;
  config: ConfigStore;
  weather: WeatherService;
  waste: WasteService;
  calendar: CalendarService;
  secrets: SecretStore;
  radar = new RainRadar(fetch, 1100, () => this.secrets.knmiKey);
  /** Kept in memory: a kitchen timer does not have to outlive the service. */
  #timer?: Timer;
  timeoutMs: number;
  #rev = 0;
  #listeners = new Set<(state: HubState) => void>();

  constructor(lights: LightsAdapter, audio: AudioAdapter, config: ConfigStore, timeoutMs = 5000, secrets = new SecretStore()) {
    this.lights = lights;
    this.audio = audio;
    this.config = config;
    this.timeoutMs = timeoutMs;
    this.weather = new WeatherService(() => config.current.place);
    this.weather.onChange(() => this.changed());
    this.waste = new WasteService(() => config.current.waste);
    this.waste.onChange(() => this.changed());
    this.secrets = secrets;
    this.calendar = new CalendarService(() => secrets.calendars);
    this.calendar.onChange(() => this.changed());
    lights.onChange(() => this.changed());
    audio.onChange(() => this.changed());
  }

  async start(): Promise<void> {
    void this.weather.refresh(); // never delays startup
    void this.waste.refresh();
    void this.calendar.refresh();
    // One integration failing to start must not take the other one down.
    for (const [name, adapter] of [['lights', this.lights], ['audio', this.audio]] as const) {
      await adapter.start().catch((error: Error) => log(`${name} failed to start: ${error.message}`));
    }
  }

  subscribe(listener: (state: HubState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  changed(): void {
    this.#rev += 1;
    const state = this.state();
    for (const listener of this.#listeners) listener(state);
  }

  state(): HubState {
    const groups: LightGroup[] = this.lights.groups();
    const speakers: Speaker[] = this.audio.speakers();
    const { extraRooms, speakerRooms, hiddenRooms, smallRooms, tileSizes, roomOrder, settings } = this.config.current;
    const rooms: Omit<Room, 'hidden' | 'size'>[] = [
      ...groups.map((g) => ({
        id: g.id,
        name: g.name,
        lightGroupId: g.id,
        zone: g.kind === 'zone' || undefined,
        parentId: g.parentId,
        speakerIds: [] as string[],
      })),
      ...extraRooms.map((r) => ({ id: r.id, name: r.name, speakerIds: [] as string[] })),
    ];
    for (const speaker of speakers) {
      const assigned = rooms.find((r) => r.id === speakerRooms[speaker.id]);
      const sameName = rooms.find((r) => r.name.toLowerCase() === speaker.name.toLowerCase());
      // "own" keeps a speaker out of the rooms, even one with the same name.
      const room = speakerRooms[speaker.id] === 'own' ? undefined : (assigned ?? sameName);
      if (room) room.speakerIds.push(speaker.id);
      // A speaker that fits no room gets its own tile, so it can never silently disappear.
      else rooms.push({ id: `room-${speaker.id}`, name: speaker.name, speakerIds: [speaker.id] });
    }
    const calendar = this.calendar.snapshot();
    if (calendar) rooms.push({ id: 'calendar', name: 'Calendar', calendar: true, speakerIds: [] });
    const weather = this.weather.snapshot();
    if (weather?.days.some((day) => day.sunrise)) rooms.push({ id: 'sun', name: 'Sun', sun: true, speakerIds: [] });
    rooms.push({ id: 'timer', name: 'Timer', timer: true, speakerIds: [] });
    // A dashboard that was arranged before the timer existed is full: it waits under "Add tile".
    const unplaced = (id: string) => id === 'timer' && roomOrder.length > 0 && !roomOrder.includes(id);
    const hidden = (id: string) => hiddenRooms.includes(id) || unplaced(id);
    const position = (id: string) => (roomOrder.indexOf(id) + 1 || Infinity);
    rooms.sort((a, b) => position(a.id) - position(b.id) || 0); // Infinity - Infinity is NaN
    // Until the dashboard is edited, a few tiles share the screen as half-width ones.
    const nested = (r: (typeof rooms)[number]) => !!r.parentId && !r.speakerIds.length && !hiddenRooms.includes(r.parentId);
    const big = rooms.filter((r) => !hidden(r.id) && !smallRooms.includes(r.id) && !nested(r));
    const fallback = { w: big.length <= 4 ? 2 : 1, h: 3 };
    const sizeOf = (id: string): TileSize => {
      const saved = tileSizes?.[id];
      if (typeof saved === 'string') return namedSizes[saved] ?? fallback;
      return saved ?? (smallRooms.includes(id) ? { w: 1, h: 1 } : fallback);
    };
    return {
      rev: this.#rev,
      rooms: rooms.map((r) => ({
        ...r,
        hidden: hidden(r.id),
        size: sizeOf(r.id),
      })),
      lights: byId(groups),
      speakers: byId(speakers),
      integrations: { lights: this.lights.status(), audio: this.audio.status() },
      settings,
      weather,
      waste: this.waste.snapshot(),
      calendar,
      timer: this.#timer,
      radarKey: !!this.secrets.knmiKey || undefined,
    };
  }

  async execute(command: Command): Promise<CommandResult> {
    try {
      await this.#withTimeout(this.#run(command));
      return { ok: true, state: this.state() };
    } catch (error) {
      const message = (error as Error).message;
      log(`${command.type} failed: ${message}`);
      return { ok: false, error: message, state: this.state() };
    }
  }

  #withTimeout(work: Promise<void>): Promise<void> {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const timer = setTimeout(() => reject(new Error('The device took too long to respond')), this.timeoutMs);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
    return promise;
  }

  async #run(c: Command): Promise<void> {
    const { maxVolume } = this.config.current.settings;
    switch (c.type) {
      case 'lights.set': {
        const brightness = c.brightness === undefined ? undefined : clamp(c.brightness, 1, 100);
        return this.lights.setGroup(c.lightGroupId, defined({ on: c.on, brightness }));
      }
      case 'scene.activate':
        return this.lights.activateScene(c.lightGroupId, c.sceneId);
      case 'speaker.set': {
        const volume = c.volume === undefined ? undefined : clamp(c.volume, 0, maxVolume);
        return this.audio.setSpeaker(c.speakerId, defined({ power: c.power, volume, mute: c.mute, input: c.input, station: c.station }));
      }
      case 'speaker.playback':
        return this.audio.setPlayback(c.speakerId, c.action);
      case 'speaker.favourite':
        return this.audio.setFavourite(c.speakerId, c.remove);
      case 'speaker.pick':
        return this.audio.playRadio(c.speakerId, c.index);
      case 'speaker.group': {
        const members = [...new Set(c.memberIds)].filter((id) => id !== c.masterId);
        return this.audio.setGroup(c.masterId, members);
      }
      case 'timer.set': {
        const seconds = clamp(c.seconds, 0, 24 * 3600);
        this.#timer = seconds ? { endsAt: Date.now() + seconds * 1000 } : undefined;
        return this.changed();
      }
      case 'all.off': {
        // Offline devices are skipped; one failure must not stop the rest.
        const results = await Promise.allSettled([
          // An unreachable bridge must show as a failure, not as "everything is off".
          this.lights.status().online ? this.lights.allOff() : Promise.reject(new Error('Lights are offline')),
          ...this.audio.speakers().filter((s) => s.online && s.power).map((s) => this.audio.setSpeaker(s.id, { power: false })),
        ]);
        const failed = results.filter((r) => r.status === 'rejected').length;
        if (failed) throw new Error(`${failed} device(s) did not turn off`);
      }
    }
  }
}
