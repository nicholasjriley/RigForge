// Open a URL in the default browser, on any OS. Set RF_NO_OPEN=1 to skip it (tests, headless boxes).
import { spawn } from 'node:child_process';

export function openUrl(url) {
  if (process.env.RF_NO_OPEN === '1') return false;
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    const c = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: process.platform === 'win32' });
    c.on('error', () => console.log(`open ${url} in your browser`));
    c.unref();
    return true;
  } catch { console.log(`open ${url} in your browser`); return false; }
}
