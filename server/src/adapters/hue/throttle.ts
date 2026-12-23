import { setTimeout as sleep } from 'node:timers/promises';

/** Allows `burst` calls at once, then one per `everyMs`. */
export class Throttle {
  #burst: number;
  #everyMs: number;
  #next = 0; // when the bucket is full again

  constructor(burst: number, everyMs: number) {
    this.#burst = burst;
    this.#everyMs = everyMs;
  }

  async wait(): Promise<void> {
    const now = Date.now();
    const full = Math.max(this.#next, now);
    const delay = full - now - (this.#burst - 1) * this.#everyMs;
    this.#next = full + this.#everyMs;
    if (delay > 0) await sleep(delay);
  }
}
