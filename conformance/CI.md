# Real validators in contribution CI

The 2026-12-14 runtime proof found green CIs hiding rejected manifests:
four modules the real server validator rejects, all ten plugin manifests
failing import, a declared `dist/index.js` almost no build produces,
Newsroom record types the host refuses to save, and reachable
`function.invoke` buttons that error in the iOS runtime. Each repo's own
hand-rolled manifest check passed all of it. This gate replaces that
placebo with the real code, once, as a reusable workflow.

## What runs

`conformance/ci-validate.mjs`, against pinned checkouts CI supplies:

1. **Server manifest validator** — `validateGreenfieldModuleManifest`
   from modula-latest `packages/greenfield-module-manifest`, executed
   from the pinned TypeScript source (Node type stripping; only import
   specifiers are rewritten in a temp copy, and an unreviewed import is a
   refusal), over `module.manifest.json`, `release/module.manifest.json`
   and `plugin.manifest.json`. No such manifest is a failure;
   panel/extension/draft manifests have no real host validator and do not
   count.
2. **Server frontend validator** — `validateMpsFrontendArtifact` from
   `packages/greenfield-product-standard`, over every frontend a
   `modula.product.json` declares, with that product's own identity,
   mode, hash and entry metadata. A frontend file no product declares is
   named as undeclared, never validated with invented metadata.
3. **PR #5's conformance harness** (`./harness.mjs`), reused verbatim
   when `release/modula.product.json` exists. It owns the
   ProductUIDocument contract, components, utilities, package shape and
   archive hashes. This gate does not duplicate any of it; a repo with no
   release package is judged on the artifacts it declares and the absence
   is stated in the output.
4. **Entry points** — every `main`/`module`/`types`/`bin`/`exports`
   target in `package.json` must be a regular file inside the repo
   (symlink escapes and directories fail). Repos whose build products are
   not tracked pass a `build-command` so the declared entries are checked
   against what the build actually produces.
5. **Native runtime facts** — required capabilities must be in the
   broker's supported set; a reachable action whose family the runtime
   stubs (`function.invoke`, `service.invoke`, `extension.invoke`,
   `module.invoke`) or does not know (`record.read`), a reachable
   `capability.invoke` nothing executes, and a record type outside the
   host collection pattern all fail. Unreferenced dead declarations and
   unsupported optional capabilities warn.

Native facts are hand-reviewed, hash-pinned snapshots
(`host-contract.json` from PR #5, `host-runtime.json` here), following
PR #5's doctrine: no Swift parser, and any hash or pin mismatch refuses
to run until a human re-reviews the snapshot.

Contribution files are data only: JSON parsed, paths stat'ed, nothing in
the contribution imported or executed by the validator. The optional
caller `build-command` is the caller's own command and the only step that
runs contribution code.

## Pins and bumping them

Server `efd1d5f0216698e7fb9b2956200157940b425c9c`, native
`0cb5b7f71248bd72a98e9cc108217238b84e1d7e` (PR #5's native pin). The
literals live in `ci-validate.mjs` and the two workflows; the validator
refuses a checkout at any other commit, so drift fails loudly. To bump:
re-review the validator imports and both native snapshots against the new
sources, update hashes and all three pin sites in one PR, and let the
known-broken fixtures prove the gate still bites.

## Adopting it in a contribution repo

```yaml
name: real-validators
on: [push, pull_request]
permissions: {contents: read}
jobs:
  real-validators:
    uses: modula-mod/modula-module-standard/.github/workflows/contribution-validate.yml@<pinned-sha>
    with:
      standard-ref: <pinned-sha>
      # only when dist/ is not tracked:
      # build-command: npm ci --no-audit --no-fund && npm run build
```

Keep the repo's own tests; delete or demote its hand-rolled manifest
check only once this gate is green, and never weaken this gate to make a
repo pass — a red gate on a broken repo is the truth the old CI hid.
Rollout order that keeps signal honest: repos that already pass or need
only an entry-point correction first; plugin, startup, RN-only and
stub-button repos will go red for named product reasons and should adopt
it with the fix, not before it is understood.

## What a pass is not

Static admissibility against pinned sources only. It does not prove the
host renders or persists anything, a server grant, catalogue, review,
channel, distribution-trust, install, update, device behaviour, or that
anything is downloadable. A downloadable React Native host, a function
executor and plugin executors are still missing substrates; this gate
stops CI from claiming otherwise, it does not build them.

Tests: `tests/ci-validate.test.mjs` (in `pnpm verify`, with the pinned
sparse checkouts from `.github/workflows/verify.yml`) — a passing
baseline plus a synthetic fixture for every known-broken class above. It
fails rather than skips when the pinned checkouts are absent.
