import { spawn } from 'node:child_process';

const child = spawn(process.execPath, process.argv.slice(2), { stdio: 'inherit' });
const kill = signal => child.kill(signal);
process.once('SIGINT', () => kill('SIGINT'));
process.once('SIGTERM', () => kill('SIGTERM'));
const soft = setTimeout(() => kill('SIGTERM'), 120000);
const hard = setTimeout(() => kill('SIGKILL'), 125000);
child.once('close', (code, signal) => {
  clearTimeout(soft);
  clearTimeout(hard);
  process.exitCode = signal ? 128 + (signal === 'SIGKILL' ? 9 : 15) : code ?? 1;
});
