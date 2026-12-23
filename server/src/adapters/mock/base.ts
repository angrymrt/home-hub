import { setTimeout as sleep } from 'node:timers/promises';

export class MockBase {
  #listeners: (() => void)[] = [];
  #failNext = false;
  delayMs: number;

  constructor(delayMs = 150) {
    this.delayMs = delayMs;
  }

  async start(): Promise<void> {}
  async stop(): Promise<void> {}

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  emit(): void {
    for (const listener of this.#listeners) listener();
  }

  failNext(): void {
    this.#failNext = true;
  }

  /** Simulates the round trip to a device. */
  async roundTrip(): Promise<void> {
    await sleep(this.delayMs);
    if (this.#failNext) {
      this.#failNext = false;
      throw new Error('The device did not respond');
    }
  }
}
