# Node #1374: outfitting probe verification

On 2026-11-29, `probe-outfitting.mjs` passes at `ae3bc131`, the main revision
that merged PR #1373. Commit `465eb240` already added the BigInt replacer to
`browseState`. `QUARANTINED` in `scripts/lib/probe-quarantine.mjs` has no entry
for outfitting at this revision, so neither file needs another change.

The standalone command ran on this host with the hardware renderer
`ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro, Unspecified Version)`:

```sh
npm run probe:one -- outfitting --show-output --log /tmp/node-1374-outfitting-before.log
```

The command exited 0 with `47/47 checks passed`. All nine hardpoint families
rendered and rotated. The four concept families showed performance and price,
and browsing preserved the commander, stock, and fitting controls. Every later
check passed, including fuel capacity, purchase previews, removal, resale,
keyboard selection, stock refresh, and the flown energy bank.

This is one standalone probe run, not a full browser-suite pass. Its log remains
outside the repository at the path above. The initial sandboxed attempt stopped
at `spawnSync ps EPERM`; the successful host run used the same probe command.

The quarantine check also exited 0:

```sh
node --input-type=module -e 'import { QUARANTINED } from "./scripts/lib/probe-quarantine.mjs"; if (QUARANTINED.has("probe-outfitting.mjs")) process.exit(1); console.log("PASS outfitting is not quarantined");'
```

The required host `npm test` run exited 0: 8,636 tests passed, none failed,
across 530 files. Its log is `/tmp/node-1374-npm-test.log`. LFS assets were
materialized for the run with process-local filter settings, without changing
the shared Git configuration.
