import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HueLights } from './adapters/hue/adapter.ts';
import { MockAudio } from './adapters/mock/audio.ts';
import { MockLights } from './adapters/mock/lights.ts';
import { MockScreen } from './adapters/mock/screen.ts';
import { WindowsScreen } from './adapters/screen/windows.ts';
import { YamahaAudio } from './adapters/yamaha/adapter.ts';
import { ConfigStore } from './core/config.ts';
import { Hub } from './core/hub.ts';
import { log } from './core/log.ts';
import { SecretStore } from './core/secrets.ts';
import { createHttpServer } from './http.ts';
import { mockRoutes } from './mock-routes.ts';
import { setupRoutes, type SetupRoutes } from './setup.ts';

const root = resolve(import.meta.dirname, '../..');
const demo = process.argv.includes('--mock');
// Demo mode keeps its own folder, so trying things out never touches the real settings.
const dataDir = join(process.env.HOME_HUB_DATA ?? join(root, 'data'), demo ? 'demo' : '');
const port = Number(process.env.HOME_HUB_PORT ?? 8787);
const config = new ConfigStore(dataDir);

let hub: Hub;
let demoRoutes: SetupRoutes = {};
if (demo) {
  const lights = new MockLights();
  const audio = new MockAudio();
  hub = new Hub(lights, audio, config);
  demoRoutes = mockRoutes(hub, lights, audio);
  hub.waste.demo = true;
  hub.calendar.demo = true;
} else {
  const caFile = join(dataDir, 'hue-ca.pem');
  const ca = existsSync(caFile) ? readFileSync(caFile, 'utf8') : undefined;
  const secrets = new SecretStore(dataDir);
  hub = new Hub(new HueLights(secrets, { ca }), new YamahaAudio(config), config, undefined, secrets);
}
await hub.start();

const screen = !demo && process.platform === 'win32' ? new WindowsScreen(join(dataDir, 'screen.json')) : new MockScreen();

const server = createHttpServer({
  hub,
  screen,
  setup: { ...setupRoutes(hub), ...demoRoutes },
  webDir: join(root, 'web/dist'),
  devOrigins: process.env.HOME_HUB_DEV ? ['http://127.0.0.1:5173', 'http://localhost:5173'] : [],
});
server.listen(port, '127.0.0.1', () => log(`Home Hub ${demo ? '(demo) ' : ''}listening on http://127.0.0.1:${port}`));
