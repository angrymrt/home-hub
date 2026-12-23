// Stands in for audio until the Yamaha adapter exists (phase 3): shows nothing, rather than demo speakers.
import type { AudioAdapter } from './types.ts';

export class NoAudio implements AudioAdapter {
  async start(): Promise<void> {}
  async stop(): Promise<void> {}
  onChange(): void {}
  status() {
    return { online: false, mock: false, detail: 'Speakers are not supported yet' };
  }
  speakers() {
    return [];
  }
  async discover() {
    return [];
  }
  async setSpeaker(): Promise<void> {
    throw new Error('Speakers are not supported yet');
  }
  async setGroup(): Promise<void> {
    throw new Error('Speakers are not supported yet');
  }
}
