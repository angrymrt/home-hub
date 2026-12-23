import { randomUUID } from 'node:crypto';
import type { Hub } from './core/hub.ts';

export type SetupRoutes = Record<string, (body: Record<string, unknown>) => Promise<unknown>>;

const text = (value: unknown, max = 40): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('Invalid value');
  return value.trim();
};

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
    'rooms/order': async (body) => {
      if (!Array.isArray(body.ids) || body.ids.length > 200) throw new Error('Invalid value');
      hub.config.update({ roomOrder: body.ids.map((id) => text(id, 100)) });
      return done();
    },
    'rooms/visibility': async (body) => {
      const id = text(body.roomId, 100);
      if (typeof body.hidden !== 'boolean') throw new Error('Invalid value');
      const others = hub.config.current.hiddenRooms.filter((r) => r !== id);
      hub.config.update({ hiddenRooms: body.hidden ? [...others, id] : others });
      return done();
    },
    'rooms/size': async (body) => {
      const id = text(body.roomId, 100);
      if (typeof body.small !== 'boolean') throw new Error('Invalid value');
      const others = hub.config.current.smallRooms.filter((r) => r !== id);
      hub.config.update({ smallRooms: body.small ? [...others, id] : others });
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
