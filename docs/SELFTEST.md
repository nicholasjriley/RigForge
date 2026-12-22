# Self-test runs

A run answers one question: **what does Rig Forge make hard for an AI, and did the change fix it?** A fresh AI builds a
brief, the result is judged, Rig Forge is fixed, and the same brief is built again. In Claude Code this is
`/rig-brief test <idea>`; `tools/selftest.mjs` does the measuring and keeps the record.

## Rules

- **The builder is a fresh agent** (not a fork). It gets the brief and the rig-forge MCP tools. It does not get this
  file, hints, or the list of earlier issues, and it does not edit code. Otherwise the test measures the hints.
- **Judge from renders, `check` and the call log**, never from the builder's own report.
- **Never make a problem go away by loosening the check** that reports it. If a check is wrong, fix it and say so.
- **The checkout may hold other sessions' uncommitted work.** No `git stash`, `checkout`, `reset`, `clean`, `commit` or
  `push`. Back a file up (`selftest.mjs backup`) before editing it. Leave `gearfall/` and other models alone.
- **One heavy job at a time**: suites and builds from the shell go through `node tools/lock-run.mjs`.
- **Bounded**: one fix round and at most 3 fixes per round unless the person asked for more. No scheduling or looping
  of further runs on your own.

## Steps

0. `node tools/selftest.mjs preflight`. A WAIT because Rig Forge is busy is a note, not a stop: see "Sharing Rig
   Forge".
1. **Brief.** Write it as `/rig-brief` does, without questions unless the idea cannot be read; save it to
   `briefs/<doc>.md`. Then `node tools/selftest.mjs new <doc> --brief briefs/<doc>.md --idea "<their words>"`. The run
   keeps a frozen copy, so both rounds build the same words.
2. **Build.** `node tools/selftest.mjs begin <run>`, start one builder with the prompt below, wait for it, then
   `node tools/selftest.mjs end <run>`.
3. **Evaluate.** Render the model yourself: four views, a contact sheet of every clip (`render {clips, frames:4}`), and
   a close-up of each "Must have". Go through the brief's "Done when" and "Must have / must not" line by line. Then read
   what `end` printed: warnings, contract fails, repeated errors, builder notes. Write `issues.json` in the run folder,
   one entry per problem that you saw in a render or can quote from the log:

   ```json
   [{ "title": "Lid opens onto a solid face", "cause": "lid-no-cavity", "kind": "silent", "status": "open",
      "evidence": "render clip pour t=0.5; check score 100" }]
   ```

   | kind | meaning | what to do |
   |---|---|---|
   | `tool-bug` | wrong output or a crash | fix the code |
   | `silent` | a visible fault that `check` passed | make `check` or the op report it, with ready fix ops |
   | `missing` | the builder had to hand-build or work around | add the op, param or kit function |
   | `guidance` | the tool can do it, but the builder never heard | move the words to where it looks |
   | `brief` | the brief was vague or wrong | add the trap to the rig-brief skill, not to Rig Forge |
   | `builder` | the AI's own slip that no tool could catch | record it, leave it |

   `cause` is a short stable slug: use the same one if the problem is seen again (`history` lists them). Rank by cost:
   shipped wrong with no warning, then blocked or worked around, then wasted calls, then cosmetic.
4. **Fix** the top ones. First `node tools/selftest.mjs backup <run> <files>` and
   `node tools/lock-run.mjs node tools/regress.mjs snapshot examples selftest/runs/<run>/before.json`. Prefer, in this
   order: a `check` that detects it and offers ops > a better error where it fails > an op, param or kit function >
   guide text. For each behaviour change add a `section(name, [tag])` to `tools/test.mjs` and **see it fail before the fix**.
   `--only=` picks by **tag**, not name (a run that selects nothing also prints "all ok": check its section list is not
   empty), and names have no spaces (`lock-run.mjs` splits them on Windows). A new behaviour that would change saved
   models goes on new ops only (`core/defaults.js`).
5. **Tell the next AI.** A fix is not done until a builder meets it without asking: the `check` message and fix ops, the
   error text, the op's summary and params in `core/ops.js`, the GUIDE in `mcp/host.js` (and `mcp/lite.js` for the lite
   profile), and one line in `mcp/learned.json`:

   ```json
   { "date": "2026-01-31", "run": "<run id>", "title": "Openings need a cavity", "ops": ["add_solid", "boolean"],
     "text": "A lid or door that opens needs a hollow behind it: subtract one with boolean before keying it open." }
   ```

   `title` up to 60 characters, `text` up to 220, `profile` `full` (default), `lite` or `both`. The newest titles are in
   the MCP server's startup instructions (read once per session), `guide {}` lists the newest 12, and `guide {ops}`
   repeats those about the ops asked for. Call `guide` and look.
6. **Rewrite what the change made wrong.** Search `README.md`, `mcp/host.js`, `mcp/lite.js`, `docs/`, `kit/`,
   `tools/bases/`, `bases/` and the rig-brief skill for the old behaviour, op names and error text; rewrite it. Put what
   you did in the issue's `swept` (or what you searched and why nothing changed). Then, one at a time through
   `lock-run.mjs`: `npm test`, `npm run test:mcp`, `npm run test:lite`, and `regress.mjs snapshot` again plus
   `regress.mjs compare`. Any change to an existing model must be one you meant.
7. **Build it again.** `begin <run>` (the doc becomes `<doc>_r2`), a new builder with the same `brief.md`, `end`,
   `node tools/selftest.mjs compare <run>`, and render both side by side. If the fix did not help, set it back to `open`.
   One build each side is weak evidence: say so.
8. Mark each issue `fixed` (with `fix`, `test`, `surfaced`, `swept`), `open` or `wontfix`, then
   `node tools/selftest.mjs close <run>`. It refuses until the record is complete. Report the comparison table, each fix
   and its test, what is still open, and which files are now uncommitted. Faults fixed after closing:
   update `issues.json` and `close <run> --amend`, which replaces the run's ledger entry instead of adding one.

## Sharing Rig Forge

Other sessions may be building, testing or editing Rig Forge at the same time. That is not a reason to wait.

- "The build lock is held" and "rig-forge was called N s ago" from `preflight` are notes. Building through the MCP tools
  needs no lock, and shell jobs queue for it by themselves.
- Stop, and tell the person, only when the code does not load (`info` shows `lastLoadError`) or less than 500 MB of
  memory is free.
- Use doc names nobody else has: end them with your batch or run tag, and check `models/<doc>.rig.json` does not exist.
  Never build into a doc, brief or run another session made.
- Calls that name no doc (`guide`, `info`) are counted in every open round, so call counts are rough when builds
  overlap. Compare the problems, not the counts.
- Another session may change the code while you build: note `info`'s `reloads` before and after. If it rose, say in the
  report that the builds did not all run the same code.
- Editing in a test run: change files by exact replacement, never by writing a whole file over, and when a suite fails
  look at `git diff` first: it may be the other session's half-done work.

## Batches

`/rig-brief batch [N] <theme or list>` builds N things (default 5) at once, compares what went wrong and ranks what to
fix. It changes no Rig Forge code. The person leaves it alone: ask nothing, decide, and list the choices you made.

1. **Set up.** `preflight` (see Sharing). Keep the machine awake if there is a tool for it. Tag = `b<MMDD>`, with a
   letter if that tag is taken. Note `info`'s `reloads`.
2. **Pick N things** in the theme that will fail in different ways. Spread them over: hard surfaces with moving parts;
   openings or many repeated parts; a soft character or creature; thin parts, sheets or linkages; effects. A list the
   person gave is used as it is. Leave out what another open run is building (`preflight` lists them).
3. **Brief** each, without questions, as `<thing>_<tag>`. Then `new <doc> --brief briefs/<doc>.md --idea "batch <tag>:
   <their words>"` and `begin <run>` for each.
4. **Build.** Start all N builders in one message: fresh agents, the builder prompt below plus this paragraph. With less
   than 1 GB of memory free, go in waves of 3.

   > Other builds share this machine. Give your doc name to every call that takes one, `feedback` included. Ask for one
   > render at a time, at most 1200 px wide. If a call fails because the server reloaded or memory ran out, retry it once.

5. **As each builder ends**, `end` its run. Do not render a model before its builder has ended. A builder that dies gets
   one more, told to continue the same doc; a second death is an issue.
6. **Judge** each as in step 3 of a test run and write its `issues.json`: one cause, one slug, across all the runs. Fix
   nothing: every issue is `open`. `close` each run.
7. **Compare and rank.** Write `selftest/batches/<tag>/report.md`: a row per build (score, calls, errors, minutes,
   triangles, warnings), then every fix worth making, with no maximum, best first. Order by how many builds it hit, then
   by cost (shipped wrong with no warning, then blocked or worked around, then wasted calls, then cosmetic), then by
   effort (small, medium, large). Each entry: what goes wrong, which builds, the evidence, the proposed fix. Count in
   the causes `history` shows as still open. Show the person a picture of every model.

## Builder prompt

Fill in the two paths and names; add nothing else. Start the builder only when your own rig-forge calls are done, and
make none until it ends: they would be counted as its own.

> Build a 3D model with the Rig Forge MCP tools (load them with ToolSearch). Read the brief at `<run dir>/brief.md` and
> build what it asks, using the doc name `<doc>` wherever the brief names a doc. Work only through the rig-forge MCP
> tools: write no scripts, do not read or edit Rig Forge's source, do not open other models of the same subject, and do
> not `save_base`. When a tool gets in your way, note it with the `feedback` tool (one note per issue) and carry on.
> Export when done. Report what you built, what is still weak, and what got in your way.

## More rounds, and benchmarks

- `test rounds 3`: repeat steps 4 to 7 while the newest build shows a new problem of a kind other than `builder`, up to
  3 fix rounds.
- `test again <run>`: start a new run from an old run's `brief.md` (new doc name) to see that an old gain still holds.
  `history` flags any cause that came back after its fix.
