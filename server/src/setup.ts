import { randomUUID } from 'node:crypto';
import { feedUrl, wrongGoogleAddress } from './adapters/calendar/service.ts';
import type { TileSize } from '../../shared/model.ts';
import type { Hub } from './core/hub.ts';

export type SetupRoutes = Record<string, (body: Record<string, unknown>) => Promise<unknown>>;

const text = (value: unknown, max = 40): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('Invalid value');
  return value.trim();
};

const hexColour = (value: unknown): string => {
  const colour = text(value, 7);
  if (!/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('Invalid value');
  return colour;
};

/** An address that was pasted: it has to be the right kind, and work. */
async function checkedFeed(hub: Hub, feed: { id: string; name: string; colour: string; url: string }) {
  const url = feedUrl(feed.url);
  const wrong = wrongGoogleAddress(url);
  if (wrong) throw new Error(wrong);
  await hub.calendar.read({ ...feed, url });
  return { ...feed, url };
}

export function setupRoutes(hub: Hub): SetupRoutes {
  const done = () => {
    hub.changed();
    return { ok: true };
  };
  return {
    'lights/discover': () => hub.lights.discover(),
    'lights/probe': (body) => hub.lights.probe(text(body.address, 15)),
    'lights/pair': (body) => hub.lights.pair(text(body.deviceId, 100)),
    'audio/discover': () => hub.audio.discover(),
    'audio/probe': (body) => hub.audio.probe(text(body.address, 15)),
    'audio/add': async (body) => {
      await hub.audio.add(text(body.deviceId, 100));
      return done();
    },
    'audio/remove': async (body) => {
      await hub.audio.remove(text(body.deviceId, 100));
      return done();
    },
    'rooms/add': async (body) => {
      const { extraRooms } = hub.config.current;
      hub.config.update({ extraRooms: [...extraRooms, { id: `extra-${randomUUID()}`, name: text(body.name) }] });
      return done();
    },
    'rooms/remove': async (body) => {
      const id = text(body.roomId, 100);
      hub.config.update({ extraRooms: hub.config.current.extraRooms.filter((r) => r.id !== id) });
      return done();
    },
    layout: async (body) => {
      const ids = (value: unknown) => {
        if (!Array.isArray(value) || value.length > 200) throw new Error('Invalid value');
        return value.map((id) => text(id, 100));
      };
      const entries = Object.entries((body.sizes ?? {}) as Record<string, Partial<TileSize>>);
      if (entries.length > 200) throw new Error('Invalid value');
      const within = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= max;
      const sizes = entries.map(([id, size]) => {
        if (!within(size?.w, 4) || !within(size.h, 6)) throw new Error('Invalid value');
        return [id, { w: size.w, h: size.h }] as const;
      });
      hub.config.update({
        roomOrder: ids(body.order),
        hiddenRooms: ids(body.hidden),
        tileSizes: Object.fromEntries(sizes),
      });
      return done();
    },
    'speakers/assign': async (body) => {
      const speakerRooms = { ...hub.config.current.speakerRooms };
      const speakerId = text(body.speakerId, 100);
      if (body.roomId) speakerRooms[speakerId] = text(body.roomId, 100);
      else delete speakerRooms[speakerId];
      hub.config.update({ speakerRooms });
      return done();
    },
    'weather/search': (body) => hub.weather.search(text(body.name, 60)),
    'weather/choose': async (body) => {
      const { latitude, longitude } = body;
      if (typeof latitude !== 'number' || typeof longitude !== 'number' || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        throw new Error('Invalid place');
      }
      hub.config.update({ place: { name: text(body.name, 100), latitude, longitude } });
      void hub.weather.refresh();
      return done();
    },
    'radar/key': async (body) => {
      // An empty value removes the key.
      const key = typeof body.key === 'string' ? body.key.trim() : undefined;
      if (key === undefined || (key && !/^[\w+/=.-]{20,2000}$/.test(key))) throw new Error('Invalid value');
      if (key) await hub.radar.checkKey(key);
      hub.secrets.saveKnmiKey(key || undefined);
      hub.radar.retry();
      return done();
    },
    'calendar/add': async (body) => {
      const colour = hexColour(body.colour);
      if (hub.secrets.calendars.length >= 8) throw new Error('Invalid value');
      const feed = await checkedFeed(hub, { id: `cal-${randomUUID()}`, name: text(body.name, 30), colour, url: text(body.url, 600) });
      hub.secrets.saveCalendars([...hub.secrets.calendars, feed]);
      await hub.calendar.refresh();
      return done();
    },
    'calendar/update': async (body) => {
      const id = text(body.calendarId, 100);
      const current = hub.secrets.calendars.find((c) => c.id === id);
      if (!current) throw new Error('Invalid value');
      const changed = { ...current, name: text(body.name, 30), colour: hexColour(body.colour) };
      // An empty address keeps the current one, which the browser never gets to see.
      const next = body.url ? await checkedFeed(hub, { ...changed, url: text(body.url, 600) }) : changed;
      hub.secrets.saveCalendars(hub.secrets.calendars.map((c) => (c.id === id ? next : c)));
      await hub.calendar.refresh();
      return done();
    },
    'calendar/remove': async (body) => {
      const id = text(body.calendarId, 100);
      hub.secrets.saveCalendars(hub.secrets.calendars.filter((c) => c.id !== id));
      await hub.calendar.refresh();
      return done();
    },
    'calendar/count': async (body) => {
      const calendarEvents = Number(body.count);
      if (!Number.isInteger(calendarEvents) || calendarEvents < 1 || calendarEvents > 15) throw new Error('Invalid value');
      hub.config.update({ settings: { ...hub.config.current.settings, calendarEvents } });
      return done();
    },
    'sun/bar': async (body) => {
      if (typeof body.shown !== 'boolean') throw new Error('Invalid value');
      hub.config.update({ settings: { ...hub.config.current.settings, sunInBar: body.shown } });
      return done();
    },
    'waste/show': async (body) => {
      const wasteIn = body.wasteIn;
      if (wasteIn !== 'bar' && wasteIn !== 'calendar' && wasteIn !== 'both') throw new Error('Invalid value');
      hub.config.update({ settings: { ...hub.config.current.settings, wasteIn } });
      return done();
    },
    'waste/find': (body) => {
      const postcode = text(body.postcode, 8).replace(/\s/g, '').toUpperCase();
      const houseNumber = Number(body.houseNumber);
      if (!/^\d{4}[A-Z]{2}$/.test(postcode)) throw new Error('Use a postcode like 1234 AB');
      if (!Number.isInteger(houseNumber) || houseNumber < 1 || houseNumber > 99_999) throw new Error('Enter the house number');
      return hub.waste.find(postcode, houseNumber);
    },
    'waste/choose': async (body) => {
      const community = typeof body.community === 'string' ? body.community.slice(0, 100) : '';
      hub.config.update({ waste: { id: text(body.id, 100), community, label: text(body.label, 100) } });
      void hub.waste.refresh();
      return done();
    },
    'waste/remove': async () => {
      hub.config.update({ waste: undefined });
      void hub.waste.refresh();
      return done();
    },
    'timer/choices': async (body) => {
      const { minutes } = body;
      const fine = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 180;
      if (!Array.isArray(minutes) || minutes.length !== 4 || !minutes.every(fine)) throw new Error('Invalid value');
      hub.config.update({ settings: { ...hub.config.current.settings, timerChoices: minutes as number[] } });
      return done();
    },
    'clock/speaker': async (body) => {
      // An empty value shows nothing.
      const speakerId = body.speakerId === '' ? undefined : text(body.speakerId, 100);
      if (speakerId && !hub.state().speakers[speakerId]) throw new Error('Invalid value');
      hub.config.update({ settings: { ...hub.config.current.settings, clockSpeaker: speakerId } });
      return done();
    },
    language: async (body) => {
      if (body.language !== 'en' && body.language !== 'nl') throw new Error('Invalid value');
      hub.config.update({ settings: { ...hub.config.current.settings, language: body.language } });
      return done();
    },
    settings: async (body) => {
      const maxVolume = Number(body.maxVolume);
      if (!Number.isInteger(maxVolume) || maxVolume < 10 || maxVolume > 100) {
        throw new Error('Maximum volume must be between 10 and 100');
      }
      hub.config.update({ settings: { ...hub.config.current.settings, maxVolume } });
      return done();
    },
  };
}
