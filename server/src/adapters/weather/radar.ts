// Rain radar: KNMI's two-hour nowcast (CC BY 4.0), over EOX's Sentinel-2 cloudless imagery of 2016
// (CC BY 4.0) with the Kadaster's place names (CC BY 4.0).
// KNMI's anonymous access allows about one request a second: https://developer.dataplatform.knmi.nl/wms
import { setTimeout as sleep } from 'node:timers/promises';
import { radarArea, type RadarState, type TileLayer } from '../../../../shared/radar.ts';
import { log } from '../../core/log.ts';

const OPEN_HOST = 'https://anonymous.api.dataplatform.knmi.nl/';
const KEY_HOST = 'https://api.dataplatform.knmi.nl/'; // the same service, for one's own key
const WMS = `${OPEN_HOST}wms/adaguc-server?DATASET=radar_forecast_2.0&SERVICE=WMS&VERSION=1.3.0`;
const tileUrl: Record<TileLayer, (z: number, x: number, y: number) => string> = {
  satellite: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`,
  labels: (z, x, y) => `https://service.pdok.nl/kadaster/brt-achtergrondkaart/wmts/v2_0/labels/EPSG:3857/${z}/${x}/${y}.png`,
};
const FRESH_MS = 5 * 60_000; // KNMI publishes every 5 minutes
const STALE_MS = 30 * 60_000;
const RETRY_MS = 30_000;
const HUNG_MS = 3 * 60_000; // a full download takes about half a minute
const STEP_MS = 5 * 60_000;
const FRAMES = 25; // now up to two hours ahead

export interface Point {
  latitude: number;
  longitude: number;
}

const stamp = (time: number) => new Date(time).toISOString().replace('.000', '');

const mercator = (lon: number, lat: number) => [
  (lon * 20037508.342789244) / 180,
  Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 6378137,
];

export function imageType(body: Uint8Array): 'image/png' | 'image/jpeg' | undefined {
  if (body.length >= 5_000_000) return undefined;
  if (body[0] === 0x89 && body[1] === 0x50 && body[2] === 0x4e && body[3] === 0x47) return 'image/png';
  if (body[0] === 0xff && body[1] === 0xd8) return 'image/jpeg';
  return undefined;
}

export class RainRadar {
  #fetch: typeof fetch;
  #gapMs: number;
  #run = ''; // the nowcast the frames belong to
  #frames = new Map<number, Uint8Array>();
  #checked = 0;
  #loaded = 0;
  #loadingSince = 0; // 0 when idle
  #failed = false;
  #tiles = new Map<string, Uint8Array>();
  #rain: RadarState['rain'] = [];
  #rainFor = ''; // run and town the values belong to
  #point: Point | undefined;

  #key: () => string | undefined;

  constructor(fetchImpl: typeof fetch = fetch, gapMs = 1100, key: () => string | undefined = () => undefined) {
    this.#key = key;
    this.#fetch = fetchImpl;
    this.#gapMs = gapMs;
  }

  /** What is available now; starts a download in the background when that is getting old. */
  state(point: Point): RadarState {
    const moved = point.latitude !== this.#point?.latitude || point.longitude !== this.#point.longitude;
    this.#point = point;
    if (moved) [this.#rain, this.#rainFor, this.#checked] = [[], '', 0];
    if (Date.now() - this.#checked >= FRESH_MS) void this.refresh();
    const failed = this.#failed || undefined;
    if (Date.now() - this.#loaded >= STALE_MS) return { frames: [], rain: [], failed }; // old rain is misleading
    return {
      frames: [...this.#frames.keys()]
        .sort((a, b) => a - b)
        .map((time) => ({ time: new Date(time).toISOString(), url: `/api/radar/frame/${time}` })),
      rain: this.#rain,
      failed,
    };
  }

  /** Throws unless KNMI accepts this key. */
  async checkKey(key: string): Promise<void> {
    const response = await this.#fetch(`${WMS.replace(OPEN_HOST, KEY_HOST)}&REQUEST=GetCapabilities`, {
      headers: { authorization: key },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401 || response.status === 403) throw new Error('KNMI does not accept this key');
    if (!response.ok) throw new Error(`The map service answered ${response.status}`);
  }

  /** Try again straight away, after the key changed. */
  retry(): void {
    this.#checked = 0;
    this.#failed = false;
  }

  frame(time: number): Uint8Array | undefined {
    return this.#frames.get(time);
  }

  async refresh(): Promise<void> {
    // A download that never finished must not block all later ones.
    if (Date.now() - this.#loadingSince < HUNG_MS) return;
    this.#loadingSince = Date.now();
    this.#checked = Date.now();
    try {
      const capabilities = await (await this.#get(`${WMS}&REQUEST=GetCapabilities`)).text();
      const run = /name="reference_time"[^>]*default="([^"]+)"/.exec(capabilities)?.[1];
      const start = Date.parse(run ?? '');
      if (!run || Number.isNaN(start)) throw new Error('No forecast time in the answer');
      if (run === this.#run) {
        this.#loaded = Date.now();
        if (this.#frames.size === FRAMES && this.#rainFor) {
          this.#failed = false;
          return;
        }
      }
      // The graph is extra: without it the map must still load.
      await this.#readPoint(run, start).catch((error: Error) => log(`radar graph: ${error.message}`));
      const [west, south] = mercator(radarArea.west, radarArea.south);
      const [east, north] = mercator(radarArea.east, radarArea.north);
      const query =
        `${WMS}&REQUEST=GetMap&LAYERS=precipitation_nowcast&STYLES=radar%2Fnearest` +
        `&CRS=EPSG:3857&BBOX=${west},${south},${east},${north}&WIDTH=1200&HEIGHT=${Math.round((1200 * (north! - south!)) / (east! - west!))}` +
        `&FORMAT=image%2Fpng&TRANSPARENT=TRUE&DIM_REFERENCE_TIME=${run}`;
      const next = run === this.#run ? this.#frames : new Map<number, Uint8Array>();
      for (let i = 0; i < FRAMES; i++) {
        const time = start + i * STEP_MS;
        if (next.has(time)) continue;
        await sleep(this.#gapMs);
        const response = await this.#get(`${query}&TIME=${stamp(time)}`);
        const body = new Uint8Array(await response.arrayBuffer());
        if (imageType(body) !== 'image/png') continue;
        // Show the new run from its first frame on.
        next.set(time, body);
        this.#frames = next;
        this.#run = run;
        this.#loaded = Date.now();
      }
      this.#failed = false;
    } catch (error) {
      // Keep what there is, and try again soon rather than in five minutes. A 403 means the hourly
      // quota that all keyless users share is used up: asking again soon would not help.
      log(`radar: ${(error as Error).message}`);
      this.#failed = true;
      const full = (error as Error).message.endsWith(' 403');
      this.#checked = Date.now() - (full ? 0 : FRESH_MS - RETRY_MS);
    } finally {
      this.#loadingSince = 0;
    }
  }

  /** The forecast rain at one spot, for the graph: all times in a single request. */
  async #readPoint(run: string, start: number): Promise<void> {
    const point = this.#point;
    const key = `${run} ${point?.latitude} ${point?.longitude}`;
    if (!point || key === this.#rainFor) return;
    await sleep(this.#gapMs);
    const { latitude: lat, longitude: lon } = point;
    const response = await this.#get(
      `${WMS}&REQUEST=GetFeatureInfo&LAYERS=precipitation_nowcast&QUERY_LAYERS=precipitation_nowcast&CRS=EPSG:4326` +
        `&BBOX=${lat - 0.05},${lon - 0.05},${lat + 0.05},${lon + 0.05}&WIDTH=101&HEIGHT=101&I=50&J=50` +
        `&INFO_FORMAT=application%2Fjson&TIME=${stamp(start)}/${stamp(start + (FRAMES - 1) * STEP_MS)}&DIM_REFERENCE_TIME=${run}`,
    );
    const answer = (await response.json()) as { data: Record<string, Record<string, string>> }[];
    const values = Object.values(answer[0]?.data ?? {})[0] ?? {};
    this.#rain = Object.entries(values)
      // Outside the radar's reach the service answers "nodata".
      .flatMap(([time, value]) => (Number.isFinite(Number(value)) ? [{ time, mmPerHour: Math.max(0, Number(value)) }] : []))
      .sort((a, b) => a.time.localeCompare(b.time));
    this.#rainFor = key;
    this.#loaded = Date.now();
  }

  /** A background map tile, kept in memory so the same one is not asked for twice. */
  async tile(layer: string, z: number, x: number, y: number): Promise<Uint8Array | undefined> {
    const url = Object.hasOwn(tileUrl, layer) ? tileUrl[layer as TileLayer] : undefined;
    const valid = [z, x, y].every(Number.isInteger) && z >= 6 && z <= 13 && x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z;
    if (!url || !valid) return undefined;
    const key = `${layer}/${z}/${x}/${y}`;
    const cached = this.#tiles.get(key);
    if (cached) return cached;
    const body = new Uint8Array(await (await this.#get(url(z, x, y))).arrayBuffer());
    if (!imageType(body)) return undefined;
    if (this.#tiles.size >= 800) this.#tiles.delete(this.#tiles.keys().next().value!);
    this.#tiles.set(key, body);
    return body;
  }

  async #get(url: string): Promise<Response> {
    // The key goes to KNMI only, never to the map tile services.
    const key = url.startsWith(OPEN_HOST) ? this.#key() : undefined;
    const response = await this.#fetch(key ? url.replace(OPEN_HOST, KEY_HOST) : url, {
      headers: key ? { authorization: key } : {},
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`The map service answered ${response.status}`);
    return response;
  }
}
