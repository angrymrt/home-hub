// UI logic without React or the DOM, so it can be tested with node:test.
import { applyCommand, commandKey, type Command, type CommandResult } from '../../shared/commands.ts';
import type { Calendar, HubState, Room, Speaker } from '../../shared/model.ts';

/** What the screen shows: the backend's state plus everything still waiting for confirmation. */
export const viewOf = (state: HubState, pending: Command[]): HubState => pending.reduce(applyCommand, state);

/** Ids of the light groups and speakers a command touches, used to mark them when it fails. */
export function targetsOf(c: Command): string[] {
  switch (c.type) {
    case 'lights.set':
    case 'scene.activate':
      return [c.lightGroupId];
    case 'speaker.set':
    case 'speaker.playback':
    case 'speaker.favourite':
    case 'speaker.pick':
      return [c.speakerId];
    case 'speaker.group':
      return [c.masterId, ...c.memberIds];
    case 'timer.set':
      return ['timer'];
    case 'all.off':
      return [];
  }
}

/** The saved station before or after the one that is on, going round. */
export function stationBeside(stations: { num: number; name: string }[], current: string | undefined, step: 1 | -1): number | undefined {
  const at = stations.findIndex((s) => s.name === current);
  // Not on a saved station: forward starts at the first, back at the last.
  const next = at < 0 ? (step > 0 ? 0 : stations.length - 1) : (at + step + stations.length) % stations.length;
  return stations[next]?.num;
}

/** Seconds into the song now, or undefined when the speaker does not say. */
export function playedAt(transport: { playing: boolean; position?: number; duration?: number; at?: number }, now: number): number | undefined {
  const { playing, position, duration, at } = transport;
  if (position === undefined || duration === undefined || at === undefined) return undefined;
  const passed = playing ? Math.max(0, now - at) / 1000 : 0;
  return Math.min(duration, position + passed);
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

/** From midnight until 7:00 the resting panel is black, with the backlight at its lowest. */
export const isNight = (now: Date) => now.getHours() < 7;

/** How far a pull from the top edge has come: 1 or more refreshes on letting go. */
export function pullProgress(start: { x: number; y: number }, at: { x: number; y: number }): number {
  const down = at.y - start.y;
  // It has to begin at the very top and go mostly downwards, so swipes elsewhere do nothing.
  return start.y > 80 || down <= Math.abs(at.x - start.x) ? 0 : down / 160;
}

/** Time left as "4:05" or "1:02:00", rounded up so it only shows 0:00 when it is over. */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** What the clock screen says about a speaker: the radio station or Spotify song it is playing. */
export function onClock(speakers: Record<string, Speaker>, id: string | undefined): { title: string; detail?: string; art?: string } | undefined {
  const chosen = id ? speakers[id] : undefined;
  if (!chosen?.online || !chosen.power) return undefined;
  // Playing along: the speaker that leads knows what is on.
  const source = (chosen.linkedTo && speakers[chosen.linkedTo]) || chosen;
  const { input, station, nowPlaying, art } = source;
  if (input === 'net_radio') {
    const title = nowPlaying?.title ?? station;
    return title ? { title, detail: title === station ? undefined : station, art } : undefined;
  }
  if (input === 'spotify' && nowPlaying) return { title: nowPlaying.title, detail: nowPlaying.artist || undefined, art };
  return undefined;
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

/** Takes an id out of a list and puts it where another one is. */
export function moveTo(order: string[], id: string, target: string): string[] {
  const to = order.indexOf(target);
  if (to < 0 || id === target) return order;
  const rest = order.filter((o) => o !== id);
  return [...rest.slice(0, to), id, ...rest.slice(to)];
}

/** The tile size for a corner dragged this many columns and rows from the tile's top left. */
export function sizeFor(columns: number, rows: number): { w: number; h: number } {
  const clamp = (value: number, max: number) => Math.min(max, Math.max(1, Math.round(value)));
  return { w: clamp(columns, 4), h: clamp(rows, 6) };
}
