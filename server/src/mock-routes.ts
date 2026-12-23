// Demo controls, to try out failures and offline devices without hardware.
import type { MockAudio } from './adapters/mock/audio.ts';
import type { MockLights } from './adapters/mock/lights.ts';
import type { Hub } from './core/hub.ts';
import type { SetupRoutes } from './setup.ts';

export function mockRoutes(hub: Hub, lights: MockLights, audio: MockAudio): SetupRoutes {
  return {
    'mock/fail-next': async () => {
      lights.failNext();
      audio.failNext();
      return { ok: true };
    },
    'mock/toggle-offline': async () => {
      const kitchenLights = hub.state().lights.kitchen;
      const online = !kitchenLights?.online;
      lights.setOnline('kitchen', online);
      audio.setOnline('spk-kitchen', online);
      return { ok: true };
    },
  };
}
