// `rig-forge install-browser`: download chrome-headless-shell into <work folder>/browsers for renders. Uses the
// @puppeteer/browsers library, not `npx @puppeteer/browsers`: a Claude Desktop bundle or a portable package has no npx.
import fs from 'node:fs';
import { BROWSERS } from '../core/paths.js';

export async function installBrowser({ force = false } = {}) {
  const { findChrome, lddMissing, missingLibs } = await import('../core/render.js');
  const have = findChrome();
  if (have && !force) { console.log(`renders already have a browser: ${have}\n(rig-forge install-browser --force downloads chrome-headless-shell anyway)`); return true; }
  fs.mkdirSync(BROWSERS, { recursive: true });
  try {
    const B = await import('@puppeteer/browsers');
    const platform = B.detectBrowserPlatform();
    if (!platform) throw new Error(`no chrome-headless-shell build for ${process.platform}-${process.arch}`);
    const buildId = await B.resolveBuildId(B.Browser.CHROMEHEADLESSSHELL, platform, 'stable');
    console.log(`downloading chrome-headless-shell ${buildId} (about 100 MB) into ${BROWSERS} ...`);
    let last = -1;
    await B.install({ browser: B.Browser.CHROMEHEADLESSSHELL, buildId, platform, cacheDir: BROWSERS,
      downloadProgressCallback: (got, total) => { const p = Math.floor((got / total) * 10); if (p !== last) { last = p; process.stdout.write(`${p * 10}% `); } } });
    console.log('');
  } catch (e) { console.error(`download failed: ${e.message}\nOr install Chrome / Chromium / Edge, or set RF_CHROME.`); process.exitCode = 1; return false; }
  const now = findChrome(), libs = lddMissing(now);
  if (libs.length) { console.log(`downloaded, but it can't start yet: ${missingLibs(now, libs.map((l) => `error while loading shared libraries: ${l}:`).join(' ')).message}`); process.exitCode = 1; return false; }
  console.log(`ok: renders will use ${now}`);
  return true;
}
