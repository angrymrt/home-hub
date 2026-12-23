// Philips Hue through the bridge's local CLIP v2 API.
import { setTimeout as sleep } from 'node:timers/promises';
import type { FoundDevice, IntegrationStatus, LightGroup } from '../../../../shared/model.ts';
import { log } from '../../core/log.ts';
import type { SecretStore } from '../../core/secrets.ts';
import type { LightsAdapter } from '../types.ts';
import { BridgeClient, CertificateMismatch, readCertificate } from './client.ts';
import { findBridges, type Announcement } from './discovery.ts';
import { Throttle } from './throttle.ts';

type Ref = { rid: string; rtype: string };
type Resource = { id: string; type: string } & Record<string, any>;

export interface HueOptions {
  port?: number;
  find?: () => Promise<Announcement[]>;
  /** Signify's root certificate (PEM). When present, pairing also requires the chain to match. */
  ca?: string;
  retryMs?: number;
  checkMs?: number;
}

const privateAddress = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const resourceTypes = ['room', 'zone', 'grouped_light', 'scene', 'device', 'light', 'zigbee_connectivity', 'bridge_home'];

export class HueLights implements LightsAdapter {
  #secrets: SecretStore;
  #options: Required<Omit<HueOptions, 'ca'>> & { ca?: string };
  #listeners: (() => void)[] = [];
  #resources = new Map<string, Resource>();
  #lastBrightness = new Map<string, number>();
  #found = new Map<string, string>(); // bridge id -> address
  #client: BridgeClient | undefined;
  #stop: AbortController | undefined;
  #online = false;
  #detail: string | undefined;
  // The bridge asks for at most about one grouped_light command per second; small bursts are fine.
  #throttle = new Throttle(3, 1000);

  constructor(secrets: SecretStore, options: HueOptions = {}) {
    this.#secrets = secrets;
    this.#options = { port: 443, find: findBridges, retryMs: 1000, checkMs: 30_000, ...options };
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }

  status(): IntegrationStatus {
    if (!this.#secrets.hue) return { online: false, mock: false, detail: 'Hue Bridge not connected yet' };
    return { online: this.#online, mock: false, detail: this.#detail };
  }

  /** Returns at once; connecting happens in the background and keeps retrying. */
  async start(): Promise<void> {
    await this.stop();
    if (!this.#secrets.hue) return;
    this.#stop = new AbortController();
    void this.#run(this.#stop.signal);
  }

  async stop(): Promise<void> {
    this.#stop?.abort();
    this.#client?.close();
    this.#client = undefined;
    this.#online = false;
  }

  async #run(signal: AbortSignal): Promise<void> {
    let failures = 0;
    while (!signal.aborted) {
      try {
        await this.#listen(signal, () => (failures = 0));
      } catch (error) {
        if (signal.aborted) return;
        const changed = error instanceof CertificateMismatch;
        this.#detail = changed ? (error as Error).message : 'Cannot reach the Hue Bridge';
        log(`hue: ${(error as Error).message}`);
      }
      if (signal.aborted) return;
      this.#online = false;
      this.#emit();
      failures += 1;
      if (failures % 3 === 0) await this.#followAddress();
      await sleep(Math.min(30_000, this.#options.retryMs * 2 ** Math.min(failures, 5)), undefined, { signal }).catch(() => {});
    }
  }

  /** The router may have given the bridge a new address; its id and certificate stay the same. */
  async #followAddress(): Promise<void> {
    const saved = this.#secrets.hue!;
    const match = (await this.#options.find().catch(() => [])).find((b) => b.bridgeId === saved.bridgeId);
    if (match && match.address !== saved.address) this.#secrets.saveHue({ ...saved, address: match.address });
  }

  /** One connection: stream events, load everything, then apply changes until it drops. */
  async #listen(signal: AbortSignal, connected: () => void): Promise<void> {
    const { address, fingerprint, appKey } = this.#secrets.hue!;
    this.#client?.close();
    const client = new BridgeClient(address, this.#options.port, fingerprint, appKey);
    this.#client = client;

    const drop = new AbortController();
    const stream = await client.stream('/eventstream/clip/v2', AbortSignal.any([signal, drop.signal]));
    // Events that arrive while loading are held back, so none are lost or overwritten.
    let buffered: any[] | undefined = [];
    let text = '';
    const ended = new Promise<void>((resolve, reject) => {
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        text += chunk;
        const lines = text.split('\n');
        text = lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          try {
            const events = JSON.parse(line.slice(5));
            if (buffered) buffered.push(...events);
            else this.#apply(events);
          } catch {
            log('hue: ignored an unreadable event');
          }
        }
      });
      stream.once('end', resolve);
      stream.once('error', reject);
      stream.once('close', resolve);
    });
    ended.catch(() => {}); // awaited below; this only covers a drop during loading

    // A silently dead connection would otherwise look fine forever.
    const check = setInterval(() => {
      client.send('GET', '/clip/v2/resource/bridge').catch(() => drop.abort());
    }, this.#options.checkMs);
    try {
      await this.#load(client);
      this.#apply(buffered);
      buffered = undefined;
      this.#online = true;
      this.#detail = undefined;
      connected();
      this.#emit();
      await ended;
      throw new Error('The event stream ended');
    } finally {
      clearInterval(check);
      drop.abort();
    }
  }

  async #load(client: BridgeClient): Promise<void> {
    const next = new Map<string, Resource>();
    for (const type of resourceTypes) {
      const reply = await client.send('GET', `/clip/v2/resource/${type}`);
      if (reply.status !== 200) throw new Error(`The Hue Bridge answered ${reply.status}`);
      for (const resource of reply.body.data as Resource[]) next.set(resource.id, resource);
    }
    this.#resources = next;
  }

  #apply(events: { type: string; data: Resource[] }[]): void {
    for (const event of events) {
      for (const change of event.data ?? []) {
        if (event.type === 'delete') this.#resources.delete(change.id);
        else if (event.type === 'add') this.#resources.set(change.id, change);
        else if (event.type === 'update') {
          // Updates carry only the properties that changed.
          const current = this.#resources.get(change.id);
          if (current) this.#resources.set(change.id, { ...current, ...change });
        }
      }
    }
    this.#emit();
  }

  #ofType(type: string): Resource[] {
    return [...this.#resources.values()].filter((r) => r.type === type);
  }

  #groupedLightOf(owner: Resource | undefined): Resource | undefined {
    const ref = (owner?.services as Ref[] | undefined)?.find((s) => s.rtype === 'grouped_light');
    return ref && this.#resources.get(ref.rid);
  }

  /** Rooms list devices; zones list individual lights, which belong to a device. */
  #devicesOf(area: Resource): string[] {
    const ids = (area.children as Ref[]).map((child) =>
      child.rtype === 'light' ? String(this.#resources.get(child.rid)?.owner?.rid) : child.rid,
    );
    return [...new Set(ids)];
  }

  /** The bridge does not nest zones in rooms, so this follows from where the zone's lamps are. */
  #roomHolding(zone: Resource): string | undefined {
    const devices = this.#devicesOf(zone);
    if (!devices.length) return undefined;
    return this.#ofType('room').find((room) => {
      const inRoom = new Set(this.#devicesOf(room));
      return devices.every((d) => inRoom.has(d));
    })?.id;
  }

  /** How many of a room's or zone's lamps the bridge cannot reach. */
  #lamps(area: Resource): { total: number; offline: number } {
    let total = 0;
    let offline = 0;
    for (const deviceId of this.#devicesOf(area)) {
      const services = (this.#resources.get(deviceId)?.services ?? []) as Ref[];
      if (!services.some((s) => s.rtype === 'light')) continue;
      total += 1;
      const link = services.find((s) => s.rtype === 'zigbee_connectivity');
      const status = link && this.#resources.get(link.rid)?.status;
      if (status && status !== 'connected') offline += 1;
    }
    return { total, offline };
  }

  groups(): LightGroup[] {
    const scenes = this.#ofType('scene');
    const byName = (a: Resource, b: Resource) => String(a.metadata?.name).localeCompare(String(b.metadata?.name));
    return [...this.#ofType('room').sort(byName), ...this.#ofType('zone').sort(byName)]
      .flatMap((room) => {
        const grouped = this.#groupedLightOf(room);
        if (!grouped) return [];
        const level = grouped.dimming?.brightness;
        // An off group reports 0; keep showing the level it will come back at.
        if (level > 0) this.#lastBrightness.set(room.id, Math.max(1, Math.round(level)));
        const { total, offline } = this.#lamps(room);
        const own = scenes.filter((s) => s.group?.rid === room.id);
        return [
          {
            id: room.id,
            kind: room.type as 'room' | 'zone',
            parentId: room.type === 'zone' ? this.#roomHolding(room) : undefined,
            name: String(room.metadata?.name ?? 'Room'),
            online: this.#online && !(total > 0 && offline === total),
            offlineLamps: offline || undefined,
            on: Boolean(grouped.on?.on),
            brightness: this.#lastBrightness.get(room.id) ?? 100,
            scenes: own.map((s) => ({ id: s.id, name: String(s.metadata?.name ?? 'Scene') })),
            activeSceneId: own.find((s) => s.status?.active && s.status.active !== 'inactive')?.id,
          },
        ];
      });
  }

  async #put(type: string, id: string, body: unknown): Promise<void> {
    const client = this.#client;
    if (!client || !this.#online) throw new Error('The Hue Bridge is offline');
    const reply = await client.send('PUT', `/clip/v2/resource/${type}/${encodeURIComponent(id)}`, body);
    const problem = reply.body?.errors?.[0]?.description;
    if (reply.status >= 300 || (problem && !reply.body?.data?.length)) {
      throw new Error(`Hue: ${problem ?? `error ${reply.status}`}`);
    }
  }

  #target(id: string) {
    const room = this.#resources.get(id);
    const grouped = this.#groupedLightOf(room);
    if ((room?.type !== 'room' && room?.type !== 'zone') || !grouped) throw new Error('Unknown room');
    return { room, grouped };
  }

  async setGroup(id: string, patch: { on?: boolean; brightness?: number }): Promise<void> {
    const { grouped } = this.#target(id);
    const body: Record<string, unknown> = {};
    const on = patch.on ?? (patch.brightness === undefined ? undefined : true);
    if (on !== undefined) body.on = { on };
    if (patch.brightness !== undefined) body.dimming = { brightness: patch.brightness };
    await this.#throttle.wait();
    await this.#put('grouped_light', grouped.id, body);
    // Show the accepted values now; the event stream confirms them.
    this.#apply([{ type: 'update', data: [{ ...body, id: grouped.id } as Resource] }]);
  }

  /** One command for the whole home, which also reaches lamps that are in no room. */
  async allOff(): Promise<void> {
    const everything = this.#groupedLightOf(this.#ofType('bridge_home')[0]);
    if (!everything) throw new Error('The Hue Bridge is offline');
    await this.#put('grouped_light', everything.id, { on: { on: false } });
    const off = this.#ofType('grouped_light').map((g) => ({ id: g.id, type: g.type, on: { on: false } }));
    this.#apply([{ type: 'update', data: off }]);
  }

  async activateScene(groupId: string, sceneId: string): Promise<void> {
    const { grouped } = this.#target(groupId);
    if (this.#resources.get(sceneId)?.group?.rid !== groupId) throw new Error('Unknown scene');
    await this.#put('scene', sceneId, { recall: { action: 'active' } });
    const others = this.#ofType('scene')
      .filter((s) => s.group?.rid === groupId)
      .map((s) => ({ id: s.id, type: s.type, status: { active: s.id === sceneId ? 'static' : 'inactive' } }));
    this.#apply([{ type: 'update', data: [...others, { id: grouped.id, type: grouped.type, on: { on: true } }] }]);
  }

  /** Reads who is at an address, without any key and without changing anything. */
  async #identify(address: string) {
    const cert = await readCertificate(address, this.#options.port, this.#options.ca);
    const client = new BridgeClient(address, this.#options.port, cert.fingerprint);
    try {
      const { body } = await client.send('GET', '/api/config');
      const bridgeId = String(body?.bridgeid ?? '').toLowerCase();
      if (!bridgeId) throw new Error('That address is not a Hue Bridge');
      if (cert.commonName !== bridgeId) throw new Error('The certificate does not belong to this bridge');
      if (cert.trusted === false) throw new Error('The certificate is not signed by Signify');
      return { bridgeId, fingerprint: cert.fingerprint, name: String(body.name ?? 'Hue Bridge') };
    } finally {
      client.close();
    }
  }

  async probe(address: string): Promise<FoundDevice> {
    if (!privateAddress.test(address) || !/^(\d{1,3}\.){3}\d{1,3}$/.test(address)) {
      throw new Error('Enter the address of the bridge on your home network, such as 192.168.1.20');
    }
    const bridge = await this.#identify(address);
    this.#found.set(bridge.bridgeId, address);
    return { id: bridge.bridgeId, name: bridge.name, address };
  }

  async discover(): Promise<FoundDevice[]> {
    const announced = await this.#options.find();
    const results = await Promise.allSettled(announced.map((b) => this.probe(b.address)));
    return results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  }

  async pair(deviceId: string): Promise<{ paired: boolean; message: string }> {
    const address = this.#found.get(deviceId);
    if (!address) throw new Error('Search for the bridge first');
    const bridge = await this.#identify(address);
    if (bridge.bridgeId !== deviceId) throw new Error('A different bridge answered');
    const client = new BridgeClient(address, this.#options.port, bridge.fingerprint);
    try {
      const { body } = await client.send('POST', '/api', { devicetype: 'home_hub#panel' });
      const appKey = body?.[0]?.success?.username;
      if (typeof appKey !== 'string') {
        // Error type 101: the link button has not been pressed.
        if (body?.[0]?.error?.type === 101) {
          return { paired: false, message: 'Press the round button on the bridge, then tap Pair again.' };
        }
        throw new Error(`Pairing failed: ${body?.[0]?.error?.description ?? 'unexpected answer'}`);
      }
      this.#secrets.saveHue({ bridgeId: bridge.bridgeId, address, appKey, fingerprint: bridge.fingerprint });
    } finally {
      client.close();
    }
    await this.start();
    this.#emit();
    return { paired: true, message: 'Paired. Your Hue rooms appear in a few seconds.' };
  }
}
