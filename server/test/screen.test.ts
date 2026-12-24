import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { WindowsScreen } from '../src/adapters/screen/windows.ts';

function fake() {
  let brightness = 80;
  const shell = async (script: string) => {
    const set = /Brightness=\[byte\](\d+)/.exec(script);
    if (set) brightness = Number(set[1]);
    return `${brightness}\r\n`;
  };
  return { shell, level: () => brightness };
}

test('dims to the lowest level and goes back to what it was, also after a restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'screen-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'screen.json');
  const { shell, level } = fake();

  const screen = new WindowsScreen(file, shell);
  await screen.setDimmed(false);
  assert.equal(level(), 80, 'nothing to restore yet');
  await screen.setDimmed(true);
  await screen.setDimmed(true);
  assert.equal(level(), 0);

  await new WindowsScreen(file, shell).setDimmed(false);
  assert.equal(level(), 80);
});
