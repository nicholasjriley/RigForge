// Which portable packages a release carries, for .github/workflows/release.yml (it appends the output to GITHUB_OUTPUT).
// Apple silicon only when asked for: .github/apple-silicon-version names the version being tagged, or the workflow was
// started by hand with the box ticked (APPLE_SILICON=true). Otherwise the docs keep linking to the version in that file.
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const { version } = JSON.parse(read('package.json'));
const last = read('.github/apple-silicon-version').trim();
const tagged = process.env.GITHUB_REF_TYPE === 'tag';
const asked = process.env.APPLE_SILICON === 'true' || (tagged && last === version);

const link = `releases/download/v${last}/rig-forge-${last}-macos-arm64.zip`;
for (const f of ['.github/release-notes.md', 'INSTALL.md'])
  if (!read(f).includes(link)) throw new Error(`${f} should link to the Apple silicon package of ${last}: ${link}`);

const targets = ['linux-x64', 'linux-arm64', 'windows-x64', 'macos-x64', ...(asked ? ['macos-arm64'] : [])];
console.error(asked ? `Apple silicon: building ${version}` : `Apple silicon: not built, the docs link to ${last}`);
console.log(`targets=${JSON.stringify(targets)}`);
console.log(`files=${targets.length + 4}`); // + the .mcpb, Gemini, Antigravity and the viewer
