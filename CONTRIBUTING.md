# Contributing to Rig Forge

Bug reports, ideas and pull requests are welcome.

## Report a problem
Open an [issue](https://github.com/nicholasjriley/RigForge/issues). It helps most to include:
- what you asked for and what came out (a picture is great);
- the output of `node cli.js doctor --render`;
- the model's `.rig.json` (in `models/`). It is a plain list of ops, so it replays the problem exactly.

## Change the code
1. Fork and clone the repo, then run `npm ci`. You need Node.js 20.9 or newer, and Chrome, Edge, Chromium or Brave for
   the render tests (or run `node cli.js install-browser` once).
2. Make the change, with a test in `tools/test.mjs`.
3. Run the suites, one at a time (they are heavy, and running them together makes renders time out):
   - `npm test`: the full suite. It is long; `npm test -- --only=<section>` runs one part.
   - `npm run test:mcp` and `npm run test:lite`: the MCP server, full and lite profiles.
   - `npm run test:pack`: packs, installs and drives the package like a user would.

## Two rules
- **Saved models must not change.** A `.rig.json` from an older version has to build the same GLB. Put new behaviour
  behind a field that only new ops get (`core/defaults.js`).
- **A feature is done when an AI can find it unasked**: in the MCP `guide`, or in a `check` message.

By contributing you agree that your work is licensed under the [Apache License 2.0](LICENSE).
