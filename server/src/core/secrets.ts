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
}

export class SecretStore {
  #path: string | undefined;
  #current: Secrets;

  /** Without a data folder the secrets live in memory only (used by tests). */
  constructor(dataDir?: string) {
    this.#path = dataDir ? join(dataDir, 'secrets.json') : undefined;
    this.#current = this.#path ? readJson<Secrets>(this.#path, {}) : {};
    if (this.#current.hue) registerSecret(this.#current.hue.appKey);
  }

  get hue(): HueCredentials | undefined {
    return this.#current.hue;
  }

  saveHue(hue: HueCredentials): void {
    registerSecret(hue.appKey);
    this.#current = { ...this.#current, hue };
    if (this.#path) writeJson(this.#path, this.#current);
  }
}
