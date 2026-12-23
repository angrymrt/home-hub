// UI logic without React or the DOM, so it can be tested with node:test.
import { applyCommand, commandKey, type Command, type CommandResult } from '../../shared/commands.ts';
import type { Calendar, HubState, Room } from '../../shared/model.ts';

/** What the screen shows: the backend's state plus everything still waiting for confirmation. */
export const viewOf = (state: HubState, pending: Command[]): HubState => pending.reduce(applyCommand, state);

/** Ids of the light groups and speakers a command touches, used to mark them when it fails. */
export function targetsOf(c: Command): string[] {
  switch (c.type) {
    case 'lights.set':
    case 'scene.activate':
      return [c.lightGroupId];
    case 'speaker.set':
      return [c.speakerId];
    case 'speaker.group':
      return [c.masterId, ...c.memberIds];
    case 'all.off':
      return [];
  }
}

/** Columns and rows that make this many tiles fill the screen without scrolling. */
export function gridFor(tiles: number): { columns: number; rows: number } {
  const columns = tiles <= 3 ? Math.max(1, tiles) : tiles === 4 ? 2 : tiles <= 6 ? 3 : tiles <= 8 ? 4 : Math.ceil(Math.sqrt(tiles * 1.5));
  return { columns, rows: Math.max(1, Math.ceil(tiles / columns)) };
}

/** Brightness for a touch at height y on a vertical bar: bottom is 1, top is 100. */
export function levelAt(y: number, top: number, height: number): number {
  return Math.min(100, Math.max(1, Math.round(((top + height - y) / height) * 100)));
}

/**
 * Sends commands one at a time per key. While one is on its way, only the newest
 * follow-up is kept, so dragging a slider does not flood a device.
 */
export class CommandQueue {
  #slots = new Map<string, { sending: Command; next?: Command }>();
  #post: (c: Command) => Promise<CommandResult | { ok: false; error: string }>;
  #onChange: () => void;
  #onResult: (c: Command, result: CommandResult | { ok: false; error: string }) => void;

  constructor(
    post: (c: Command) => Promise<CommandResult | { ok: false; error: string }>,
    onChange: () => void,
    onResult: (c: Command, result: CommandResult | { ok: false; error: string }) => void,
  ) {
    this.#post = post;
    this.#onChange = onChange;
    this.#onResult = onResult;
  }

  pending(): Command[] {
    return [...this.#slots.values()].flatMap((s) => (s.next ? [s.sending, s.next] : [s.sending]));
  }

  send(command: Command): void {
    const key = commandKey(command);
    const slot = this.#slots.get(key);
    if (slot) slot.next = command;
    else {
      this.#slots.set(key, { sending: command });
      void this.#drain(key);
    }
    this.#onChange();
  }

  async #drain(key: string): Promise<void> {
    const slot = this.#slots.get(key)!;
    for (;;) {
      const command = slot.sending;
      const result = await this.#post(command).catch(() => ({ ok: false as const, error: 'No connection to the panel service' }));
      // A failure also drops the queued follow-up: the screen rolls back to what is real.
      const next = result.ok ? slot.next : undefined;
      slot.next = undefined;
      if (next) slot.sending = next;
      else this.#slots.delete(key);
      this.#onResult(command, result);
      this.#onChange();
      if (!next) return;
    }
  }
}

/**
 * Which zones sit as buttons inside a room's tile, and which rooms and zones get a tile.
 * A zone keeps its own tile if it spans rooms, has a speaker, or its room is hidden.
 */
export function dashboardOf(rooms: Room[]): { room: Room; zones: Room[] }[] {
  const shown = rooms.filter((r) => !r.hidden);
  const holds = (parent: Room, zone: Room) => zone.parentId === parent.id && zone.speakerIds.length === 0;
  return shown
    .filter((r) => !shown.some((parent) => holds(parent, r)))
    .map((room) => ({ room, zones: shown.filter((zone) => holds(room, zone)) }));
}

/** Swaps a tile with the tile before (-1) or after (+1) it, returning the new order of all rooms. */
export function moveTile(all: string[], tiles: string[], id: string, step: -1 | 1): string[] {
  const other = tiles[tiles.indexOf(id) + step];
  if (!tiles.includes(id) || other === undefined) return all;
  return all.map((current) => (current === id ? other : current === other ? id : current));
}

/** Volume for a touch at position x on a horizontal bar: left is silent, right is the loudest allowed. */
export function volumeAt(x: number, left: number, width: number, max: number): number {
  return Math.min(max, Math.max(0, Math.round(((x - left) / width) * max)));
}

/** A position on the web map, from 0 to 1 in both directions (web mercator). */
export function project(longitude: number, latitude: number): { x: number; y: number } {
  const phi = (latitude * Math.PI) / 180;
  return {
    x: (longitude + 180) / 360,
    y: (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2,
  };
}

/** The 256-pixel map tiles that cover a view, with where each one goes inside it. */
export function tilesFor(center: { x: number; y: number }, zoom: number, width: number, height: number) {
  const size = 256 * 2 ** zoom;
  const left = center.x * size - width / 2;
  const top = center.y * size - height / 2;
  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  for (let x = Math.floor(left / 256); x * 256 < left + width; x++) {
    for (let y = Math.floor(top / 256); y * 256 < top + height; y++) {
      tiles.push({ x, y, left: x * 256 - left, top: y * 256 - top });
    }
  }
  return tiles;
}

/** Wind force on the Beaufort scale, from a speed in km/h. */
export function beaufort(speed: number): number {
  return [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118].filter((from) => speed >= from).length;
}

/** "Today", "Tomorrow" or a weekday for a "YYYY-MM-DD" date; nothing once it has passed. */
export function dayLabel(date: string, now: Date, locale = 'en-GB'): string | undefined {
  const [y, m, d] = date.split('-').map(Number);
  const days = Math.round((Date.UTC(y!, m! - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  if (days < 0) return undefined;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  // A weekday name is only clear within a week.
  const format: Intl.DateTimeFormatOptions = days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short' };
  return new Date(Date.UTC(y!, m! - 1, d, 12)).toLocaleDateString(locale, { ...format, timeZone: 'UTC' });
}

export interface AgendaItem {
  id: string;
  /** Absent for waste collection days. */
  calendarId?: string;
  title: string;
  colour: string;
  location?: string;
  allDay: boolean;
  start: Date;
  end: Date;
}

/** "YYYY-MM-DD" as midnight here, not in UTC. */
const localDay = (date: string) => new Date(`${date}T00:00:00`);

/** Calendar events and waste collections in one list, without what is over, soonest first. */
export function agendaOf(
  calendar: Calendar | undefined,
  waste: { date: string; title: string; colour: string }[],
  now: Date,
): AgendaItem[] {
  const colours = new Map(calendar?.sources.map((s) => [s.id, s.colour]));
  const events = (calendar?.events ?? []).map((e) => ({
    id: e.id,
    calendarId: e.calendarId,
    title: e.title,
    location: e.location,
    allDay: e.allDay,
    colour: colours.get(e.calendarId) ?? '#8a94a6',
    start: e.allDay ? localDay(e.start) : new Date(e.start),
    end: e.allDay ? localDay(e.end) : new Date(e.end),
  }));
  const bins = waste.map((w) => {
    const start = localDay(w.date);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { id: `waste:${w.date}`, title: w.title, colour: w.colour, allDay: true, start, end };
  });
  return [...events, ...bins]
    .filter((item) => item.end > now)
    .sort((a, b) => a.start.getTime() - b.start.getTime() || Number(b.allDay) - Number(a.allDay));
}

/**
 * Day or night, how far along it is (0 to 1), when it began and when it ends.
 * `tomorrow` says that the end is tomorrow. Days carry local "HH:MM" sun times.
 */
export function sunState(days: { date: string; sunrise?: string; sunset?: string }[], now: Date) {
  const today = now.toLocaleDateString('sv-SE');
  const index = days.findIndex((d) => d.date === today);
  const day = days[index];
  if (!day?.sunrise || !day.sunset) return undefined;
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const current = now.getHours() * 60 + now.getMinutes();
  const rise = minutes(day.sunrise);
  const set = minutes(day.sunset);
  if (current >= rise && current < set) {
    return { isDay: true, progress: (current - rise) / (set - rise), from: day.sunrise, to: day.sunset, tomorrow: false };
  }
  // The night runs from sunset to the next sunrise; neighbouring days differ by about a minute.
  const tomorrow = current >= set;
  const to = (tomorrow ? (days[index + 1] ?? day) : day).sunrise!;
  const sinceSet = (current - set + 1440) % 1440;
  const length = (rise - set + 1440) % 1440;
  return { isDay: false, progress: Math.min(1, sinceSet / length), from: day.sunset, to, tomorrow };
}
