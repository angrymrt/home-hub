// Device keys, kept in data/secrets.json. Never sent to the browser; redacted from logs.
import { join } from 'node:path';
import { readJson, writeJson } from './files.ts';
import { registerSecret } from './log.ts';

export interface HueCredentials {
  bridgeId: string;
  address: string;
  appKey: string;
  /** SHA-256 fingerprint of the bridge's certificate, recorded at pairing. */
  fingerprint: string;
}

export interface Secrets {
  hue?: HueCredentials;
  /** Private iCal addresses. */
  calendars?: { id: string; name: string; colour: string; url: string }[];
  /** API key for KNMI's rain radar; without one the shared, keyless service is used. */
  knmiKey?: string;
}

export class SecretStore {
  #path: string | undefined;
  #current: Secrets;

  /** Without a data folder the secrets live in memory only (used by tests). */
  constructor(dataDir?: string) {
    this.#path = dataDir ? join(dataDir, 'secrets.json') : undefined;
    this.#current = this.#path ? readJson<Secrets>(this.#path, {}) : {};
    if (this.#current.hue) registerSecret(this.#current.hue.appKey);
    for (const calendar of this.calendars) registerSecret(calendar.url);
    if (this.#current.knmiKey) registerSecret(this.#current.knmiKey);
  }

  get knmiKey(): string | undefined {
    return this.#current.knmiKey;
  }

  /** Without a key the saved one is removed. */
  saveKnmiKey(knmiKey: string | undefined): void {
    if (knmiKey) registerSecret(knmiKey);
    this.#current = { ...this.#current, knmiKey };
    if (this.#path) writeJson(this.#path, this.#current);
  }

  get hue(): HueCredentials | undefined {
    return this.#current.hue;
  }

  get calendars() {
    return this.#current.calendars ?? [];
  }

  saveCalendars(calendars: NonNullable<Secrets['calendars']>): void {
    for (const calendar of calendars) registerSecret(calendar.url);
    this.#current = { ...this.#current, calendars };
    if (this.#path) writeJson(this.#path, this.#current);
  }

  saveHue(hue: HueCredentials): void {
    registerSecret(hue.appKey);
    this.#current = { ...this.#current, hue };
    if (this.#path) writeJson(this.#path, this.#current);
  }
}
