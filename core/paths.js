// Where Rig Forge's code lives (ROOT, read-only once installed) and where a user's work goes (HOME, writable).
// A git checkout keeps everything in the checkout, as it always has. An installed copy (npx, npm i -g, a Claude
// Desktop bundle) lives in a cache that is read-only or wiped on update, so its work goes to ~/RigForge instead.
//   RF_HOME    the work folder (models/, out/, data/renders/)      default: the checkout, else ~/RigForge
//   RF_MODELS  just the models folder                              default: <RF_HOME>/models
//   RF_LOGS    the tool-call log (test tools set it, so their calls stay out of the real one)   default: <RF_HOME>/logs
//   RF_DEV=1|0 force checkout behaviour (hot reload, ROOT as HOME) on or off
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEV = process.env.RF_DEV != null ? process.env.RF_DEV === '1'
  : fs.existsSync(path.join(ROOT, '.git')) && !ROOT.split(path.sep).includes('node_modules');
export const HOME = path.resolve(process.env.RF_HOME || (DEV ? ROOT : path.join(os.homedir(), 'RigForge')));
export const MODELS = path.resolve(process.env.RF_MODELS || path.join(HOME, 'models'));
export const RENDERS = path.join(HOME, 'data', 'renders');
export const LOGS = path.resolve(process.env.RF_LOGS || path.join(HOME, 'logs'));
export const BROWSERS = path.join(HOME, 'browsers'); // `rig-forge install-browser` puts chrome-headless-shell here

// A brand-new models folder (first run of an installed copy, or a fresh git clone: models/ is not in the repo) gets
// the examples, so there is something to open. A folder that exists is left alone.
export function ensureModels() {
  if (fs.existsSync(MODELS)) return MODELS;
  fs.mkdirSync(MODELS, { recursive: true });
  const ex = path.join(ROOT, 'examples');
  try { for (const f of fs.readdirSync(ex)) if (f.endsWith('.rig.json')) fs.copyFileSync(path.join(ex, f), path.join(MODELS, f)); } catch {}
  return MODELS;
}

// A portable package (tools/make-portable.mjs: its own node beside app/) drops app/.portable. Its MCP config points
// at that node and cli.js, not npx; its launchers also set RF_PORTABLE=1.
export const PORTABLE = process.env.RF_PORTABLE === '1' || fs.existsSync(path.join(ROOT, '.portable'));
