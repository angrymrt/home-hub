// Runs the backend and the Vite dev server together. Demo devices unless started with --real.
import { spawn } from 'node:child_process';

const env = { ...process.env, HOME_HUB_PORT: '8788', HOME_HUB_DEV: '1' };
const children = [
  spawn(process.execPath, ['--watch', 'server/src/main.ts', ...(process.argv.includes('--real') ? [] : ['--mock'])], { stdio: 'inherit', env }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit', env }),
];
const stop = (code: number) => {
  for (const child of children) child.kill();
  process.exit(code);
};
for (const child of children) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
