// Calendars read from their private iCal address (Google: "Secret address in iCal format",
// https://support.google.com/calendar/answer/37648). Read-only; the address is a secret.
import { isIP } from 'node:net';
import type { Calendar, CalendarEvent, CalendarSource, EventDetails } from '../../../../shared/model.ts';
import { log } from '../../core/log.ts';
import { eventsBetween, type StoredEvent } from './ics.ts';

export interface Feed {
  id: string;
  name: string;
  colour: string;
  url: string;
}

const REFRESH_MS = 10 * 60_000;
const DAYS_AHEAD = 45;
const MAX_BYTES = 20_000_000;

/** Accepts only a public https address, so the backend cannot be pointed at things in the house. */
export function feedUrl(input: string): string {
  const url = URL.parse(input.trim().replace(/^webcal:/i, 'https:'));
  const host = url?.hostname ?? '';
  if (!url || url.protocol !== 'https:' || isIP(host.replace(/[[\]]/g, '')) || !host.includes('.') || host.endsWith('.local')) {
    throw new Error('Paste the full iCal address, starting with https://');
  }
  return url.href;
}

/**
 * Google shows several look-alike addresses. Says which unusable one was pasted. Public iCal
 * addresses are fine: holiday calendars have only those.
 */
export function wrongGoogleAddress(url: string): string | undefined {
  const { hostname, pathname } = new URL(url);
  if (hostname === 'apidata.googleusercontent.com') return 'That is the CalDAV address. Copy the "Secret address in iCal format" instead.';
  if (hostname !== 'calendar.google.com') return undefined;
  if (pathname.includes('/embed')) return 'That is the embed link. Copy the "Secret address in iCal format" instead.';
  if (!/\/(public|private-[^/]+)\/[^/]+\.ics$/.test(pathname)) {
    return 'That is a link to Google Calendar itself. The iCal address ends in ".ics".';
  }
  return undefined;
}

function demo(): Calendar {
  const at = (days: number, hour: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const day = (days: number) => at(days, 12).toLocaleDateString('sv-SE');
  const timed = (id: string, calendarId: string, title: string, days: number, hour: number): CalendarEvent => ({
    id, calendarId, title, allDay: false, start: at(days, hour).toISOString(), end: at(days, hour + 1).toISOString(),
  });
  return {
    sources: [
      { id: 'family', name: 'Family', colour: '#4f8cff', online: true },
      { id: 'kids', name: 'Kids', colour: '#ff7aa2', online: true },
    ],
    events: [
      timed('1', 'family', 'Dentist', 1, 9),
      { id: '2', calendarId: 'kids', title: 'School holiday', allDay: true, start: day(1), end: day(8) },
      timed('3', 'kids', 'Swimming lesson', 2, 16),
      timed('4', 'family', 'Dinner with grandma', 3, 18),
      timed('5', 'family', 'Car service', 6, 8),
      timed('6', 'kids', 'Football match', 9, 10),
      timed('7', 'family', 'Parents evening', 12, 19),
    ],
    mock: true,
  };
}

export class CalendarService {
  /** Shows made-up events when no calendar is added; only for demo mode. */
  demo = false;
  #feeds: () => Feed[];
  #fetch: typeof fetch;
  #listeners: (() => void)[] = [];
  #events = new Map<string, StoredEvent[]>();
  #offline = new Set<string>();
  #timer: NodeJS.Timeout | undefined;

  constructor(feeds: () => Feed[], fetchImpl: typeof fetch = fetch) {
    this.#feeds = feeds;
    this.#fetch = fetchImpl;
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  snapshot(): Calendar | undefined {
    const feeds = this.#feeds();
    if (!feeds.length) return this.demo ? demo() : undefined;
    const sources: CalendarSource[] = feeds.map(({ id, name, colour }) => ({ id, name, colour, online: !this.#offline.has(id) }));
    const events = feeds
      .flatMap((f) => this.#events.get(f.id) ?? [])
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 150)
      // The details stay here: the state is sent often, and they can be long.
      .map(({ details, ...event }) => event);
    return { sources, events, mock: false };
  }

  details(eventId: string): EventDetails | undefined {
    if (!this.#feeds().length) {
      return this.demo ? { description: 'Demo event. Bring your own towel.', organizer: 'Alex', attendees: ['Alex', 'Sam'] } : undefined;
    }
    for (const feed of this.#feeds()) {
      const found = this.#events.get(feed.id)?.find((e) => e.id === eventId);
      if (found) return found.details;
    }
    return undefined;
  }

  /** Downloads and reads one feed; throws when the address is not a calendar. */
  async read(feed: Feed): Promise<StoredEvent[]> {
    // No redirects: they could lead to an address inside the house.
    const response = await this.#fetch(feed.url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
    if (response.status === 401 || response.status === 403) {
      throw new Error('That address asks you to sign in, so it is not the secret iCal address.');
    }
    // The public address of a calendar that is not public also ends up here.
    if (response.status === 404 && feed.url.includes('/public/')) {
      throw new Error('That calendar is not public. For your own calendar, copy the "Secret address in iCal format".');
    }
    if (response.status === 404) throw new Error('No calendar at that address. Copy all of it, and check it was not reset.');
    if (!response.ok) throw new Error(`The calendar address answered ${response.status}`);
    const text = await response.text();
    if (text.length > MAX_BYTES || !text.includes('BEGIN:VCALENDAR')) throw new Error('That address is not an iCal calendar');
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    return eventsBetween(text, from, new Date(from.getTime() + DAYS_AHEAD * 86_400_000), feed.id);
  }

  async refresh(): Promise<void> {
    clearTimeout(this.#timer);
    await Promise.all(
      this.#feeds().map(async (feed) => {
        try {
          this.#events.set(feed.id, await this.read(feed));
          this.#offline.delete(feed.id);
        } catch (error) {
          // Keep what was read before. The address is redacted from logs.
          log(`calendar ${feed.name}: ${(error as Error).message}`);
          this.#offline.add(feed.id);
        }
      }),
    );
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.refresh(), REFRESH_MS);
    this.#timer.unref();
    for (const listener of this.#listeners) listener();
  }
}
