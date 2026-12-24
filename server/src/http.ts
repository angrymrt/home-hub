import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { HubState } from '../../shared/model.ts';
import type { ScreenAdapter } from './adapters/types.ts';
import { imageType } from './adapters/weather/radar.ts';
import { parseCommand, type Hub } from './core/hub.ts';
import { log } from './core/log.ts';
import type { SetupRoutes } from './setup.ts';

export interface HttpOptions {
  hub: Hub;
  setup: SetupRoutes;
  screen: ScreenAdapter;
  webDir: string;
  /** Extra origins allowed during development (the Vite server). */
  devOrigins?: string[];
}

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function readBody(req: IncomingMessage): Promise<unknown> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 16_384) throw new Error('Request too large');
  }
  return JSON.parse(body || '{}');
}

/** Rejects requests that other websites or DNS rebinding could make the browser send. */
export function isAllowed(req: IncomingMessage, port: number, devOrigins: string[] = []): boolean {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.host ?? '')) return false;
  const { origin } = req.headers;
  if (origin && !devOrigins.includes(origin) && !hosts.some((h) => origin === `http://${h}`)) return false;
  return req.method !== 'POST' || req.headers['content-type'] === 'application/json';
}

export function createHttpServer({ hub, setup, screen, webDir, devOrigins }: HttpOptions): Server {
  const root = resolve(webDir);
  const server = createServer(async (req, res) => {
    try {
      const port = (server.address() as { port: number }).port;
      if (!isAllowed(req, port, devOrigins)) return send(res, 403, { error: 'Forbidden' });
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');

      if (req.method === 'GET' && pathname === '/api/health') return send(res, 200, { ok: true });
      if (req.method === 'GET' && pathname === '/api/state') return send(res, 200, hub.state());
      if (req.method === 'GET' && pathname === '/api/events') return stream(req, res, hub);
      if (req.method === 'GET' && pathname.startsWith('/api/calendar/event/')) {
        const details = hub.calendar.details(decodeURIComponent(pathname.slice('/api/calendar/event/'.length)));
        return details ? send(res, 200, details) : send(res, 404, { error: 'Not found' });
      }
      if (req.method === 'GET' && pathname.startsWith('/api/radar')) {
        // Nothing is requested from outside until a real town is chosen.
        const weather = hub.weather.snapshot();
        const town = weather?.mock === false ? weather : undefined;
        if (pathname === '/api/radar') return send(res, 200, town ? hub.radar.state(town) : { frames: [], rain: [] });
        const [kind, ...rest] = pathname.slice('/api/radar/'.length).split('/');
        const number = (text: string | undefined) => (text && /^\d+$/.test(text) ? Number(text) : NaN);
        const image = !town
          ? undefined
          : kind === 'tile'
            ? await hub.radar.tile(rest[0]!, number(rest[1]), number(rest[2]), number(rest[3])).catch(() => undefined)
            : hub.radar.frame(number(rest[0]));
        if (!image) return send(res, 404, { error: 'No picture' });
        // Map tiles rarely change; a frame's time can be refreshed by a newer forecast.
        const cache = kind === 'tile' ? 'private, max-age=604800' : 'private, max-age=240';
        res.writeHead(200, { 'content-type': imageType(image)!, 'cache-control': cache, 'x-content-type-options': 'nosniff' });
        return res.end(image);
      }
      if (req.method === 'GET' && pathname.startsWith('/api/art/')) {
        const art = await hub.audio.artwork(decodeURIComponent(pathname.slice('/api/art/'.length))).catch(() => undefined);
        if (!art) return send(res, 404, { error: 'No cover' });
        res.writeHead(200, {
          'content-type': art.type,
          'cache-control': 'private, max-age=86400',
          'x-content-type-options': 'nosniff',
        });
        return res.end(art.body);
      }
      if (req.method === 'POST' && pathname === '/api/command') {
        const command = parseCommand(await readBody(req));
        return send(res, 200, await hub.execute(command));
      }
      if (req.method === 'POST' && pathname === '/api/screen') {
        const body = (await readBody(req)) as Record<string, unknown>;
        if (typeof body?.dimmed !== 'boolean') return send(res, 400, { error: 'Expected dimmed' });
        await screen.setDimmed(body.dimmed);
        return send(res, 200, { ok: true });
      }
      if (req.method === 'POST' && pathname === '/api/radio/menu') {
        const body = (await readBody(req)) as Record<string, unknown>;
        const place = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 65_000 ? v : undefined);
        if (typeof body?.speakerId !== 'string') return send(res, 400, { error: 'Unknown speaker' });
        const step = { offset: place(body.offset), open: place(body.open), back: body.back === true, top: body.top === true };
        return send(res, 200, await hub.audio.browseRadio(body.speakerId, step));
      }
      if (req.method === 'POST' && pathname.startsWith('/api/setup/')) {
        const handler = setup[pathname.slice('/api/setup/'.length)];
        if (!handler) return send(res, 404, { error: 'Not found' });
        return send(res, 200, await handler((await readBody(req)) as Record<string, unknown>));
      }
      if (req.method !== 'GET' || pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });

      let file = join(root, pathname === '/' ? 'index.html' : pathname);
      if (!file.startsWith(root + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
        return send(res, 404, { error: 'Not found. Run "npm run build" first.' });
      }
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
      createReadStream(file).pipe(res);
    } catch (error) {
      log(`${req.method} ${req.url} failed: ${(error as Error).message}`);
      if (!res.headersSent) send(res, 400, { error: (error as Error).message });
    }
  });
  return server;
}

function stream(req: IncomingMessage, res: ServerResponse, hub: Hub): void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  const push = (state: HubState) => res.write(`data: ${JSON.stringify(state)}\n\n`);
  push(hub.state());
  const unsubscribe = hub.subscribe(push);
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 20_000);
  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}
