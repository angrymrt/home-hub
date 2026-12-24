// The panel's own backlight, through the Windows WMI brightness classes.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readJson, writeJson } from '../../core/files.ts';
import type { ScreenAdapter } from '../types.ts';

const run = promisify(execFile);

/** Runs one PowerShell line and gives back what it printed. */
export type Shell = (script: string) => Promise<string>;

const powershell: Shell = async (script) =>
  (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 10_000, windowsHide: true })).stdout;

const READ = '(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop).CurrentBrightness';
const write = (level: number) =>
  'Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | ' +
  `Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=[uint32]0; Brightness=[byte]${level}} | Out-Null`;

export class WindowsScreen implements ScreenAdapter {
  #file: string;
  #shell: Shell;
  #queue: Promise<unknown> = Promise.resolve();

  /** `file` remembers the brightness to go back to, also across a restart during the night. */
  constructor(file: string, shell: Shell = powershell) {
    this.#file = file;
    this.#shell = shell;
  }

  setDimmed(dimmed: boolean): Promise<void> {
    // One at a time, so a tap right after dimming cannot overtake it.
    const next = this.#queue.then(() => (dimmed ? this.#dim() : this.#restore()));
    this.#queue = next.catch(() => {});
    return next;
  }

  #saved(): number | undefined {
    const level = readJson<{ brightness?: unknown }>(this.#file, {}).brightness;
    return typeof level === 'number' && Number.isInteger(level) && level >= 0 && level <= 100 ? level : undefined;
  }

  async #dim(): Promise<void> {
    // Keep the first reading: dimming twice must not remember the dimmed level.
    if (this.#saved() === undefined) {
      const level = Number.parseInt(await this.#shell(READ), 10);
      if (Number.isNaN(level)) throw new Error('This screen has no adjustable brightness');
      writeJson(this.#file, { brightness: level });
    }
    await this.#shell(write(0));
  }

  async #restore(): Promise<void> {
    const level = this.#saved();
    if (level === undefined) return;
    await this.#shell(write(level));
    writeJson(this.#file, {});
  }
}
