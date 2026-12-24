import type { ScreenAdapter } from '../types.ts';

export class MockScreen implements ScreenAdapter {
  dimmed = false;

  async setDimmed(dimmed: boolean): Promise<void> {
    this.dimmed = dimmed;
  }
}
