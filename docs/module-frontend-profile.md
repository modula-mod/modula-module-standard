# Module frontend profile

Module Standard defines module-specific requirements on top of the Modula
Product Standard (MPS). MPS is authoritative for the generic frontend schema,
compiler, artifact, validation, compatibility, resources and provenance. This
document deliberately does not duplicate that contract.

## Ownership invariant

An application module owns its product-specific frontend definition and
assets. The Modula host owns rendering primitives, navigation integration,
platform adaptation, security boundaries, accessibility baseline and lifecycle
presentation.

A normal new module must not require product-specific frontend source in the
Modula Shell repository. The module repository contains the experience and
publishes it as an immutable, validated MPS frontend artifact.

## Authoring and runtime boundary

Module developers may author their experience in controlled TypeScript/TSX
using `@modula/product-ui`, including local pure components. The MPS compiler
evaluates no product code at runtime: it statically lowers that source into the
versioned declarative frontend artifact included in the product release.

The host only receives and renders the validated artifact. A device never
downloads or evaluates product TSX, arbitrary JavaScript, arbitrary native
libraries, or an untrusted frontend bundle.

## Module profile rules

For `identity.kind: module`:

- a normal user-facing application uses `frontend.mode: declarative`;
- it declares a usable entry view and logical product routes;
- it uses Greenfield/product data bindings and host-mediated actions;
- module-specific settings are product-owned and rendered within the generic
  Shell management surface;
- product assets are release artifacts, while typography, semantic colour,
  surfaces, system appearance and native chrome remain host-owned;
- required native UI functionality is requested as a versioned host
  capability, not downloaded as executable code.

`frontend.mode: none` is valid only when the MPS product explicitly declares a
headless module and the selected publication profile permits it. It must not be
the silent default for an application module.

Plugins, add-ons, tools and widgets normally use MPS `host-contribution`, with
optional declarative settings/detail views where their product profile allows
them. Services and engines normally use `none`.

## Release and lifecycle

The frontend artifact is part of one coherent product release with its
manifest, assets, schemas, contracts and backend bindings. Its SHA-256 is bound
to provenance. Any meaningful frontend change creates a new immutable product
release.

The host resolves only the installed exact release. Disabled and uninstalled
products cannot render their frontend or contributions. Update activation is
atomic; a failed update keeps the previous verified release according to the
platform rollback policy.

## Security

Installed module frontend artifacts must not include arbitrary executable
JavaScript/JSX, raw HTML, arbitrary CSS/style objects, remote bundles, dynamic
native implementations, undeclared network access, secrets, direct
cross-product storage access, or generic WebView product UI. Controlled TSX is
an authoring input only and is statically compiled before publication.

All record, settings, function, service and capability actions pass through the
host/Greenfield policy boundary and remain account/product scoped.

## Generic primitive admission

If a product cannot express a reusable behavior with existing MPS primitives:

1. prove the gap using a product-neutral case;
2. define generic semantics in MPS;
3. add MPS schema, validator and testkit coverage;
4. add host renderer/native-adapter support;
5. add a neutral fixture;
6. then consume the new versioned primitive from the product.

Product-specific escape hatches are not permitted.

## Governed Record Media v1 — pending, not host support

As of 2026-12-15 the declarative Governed Record Media v1 contract exists
only in unmerged pull requests: server `modula-mod/modula-latest` #516 at
`acbd89b20020cb3de2ef8f60164ed186be41ed29` (draft, dirty against a moved
base, no check runs on that head, so it must be restacked and re-reviewed,
not assumed) and native `modula-mod/modula-native` #795 at
`4dbba8c9388942883221bc83028fa86e0233ac92` (draft; code review done,
exact-head Mac compile still owed). Nothing below claims a merged, compiled,
deployed, downloadable or phone-proven capability, and a module must not
ship relying on it until those gates land. MPS remains authoritative for the
exhaustive node, query and action shape; this profile records only the
module-facing boundaries, deliberately without duplicating that schema.

- A governed image node declares `media.recordImage@1`, a governed media
  node `media.playback@1`, each required or optional in the MPS frontend
  artifact, with a `recordMedia` binding and role at `contractVersion: "1"`.
  The coarse module capability stays `records`; the media ids are rejected
  in the module manifest (see `module-capabilities.md`). Media is named by
  record and role, never by URL: in an artifact declaring either capability
  the stricter server rule allows an ungoverned `image`/`media` node only as
  an image carrying exactly `type` plus a declared `resource` — no `url`, no
  record URL field, no resource `media`. Non-governed artifacts are unchanged.
- An optional capability requires an artifact-declared `fallback`; a required
  one forbids it. That is not the host's runtime unavailable state: a missing,
  unready, wrong-kind or missing-derivative binding renders an honest
  unavailable state (poster or preview frame when present), never a
  placeholder video and never another asset.
- At most one playback node per view, states and fallback included, and never
  inside a repeating record template. Grid and query-bound players are
  unresolved in the pending reviews and must not be presented as proven safe.
- Attach is a `media.attach` action carrying `mediaAttach` (role, accept,
  cardinality, source), with the host owning picking, upload and binding. No
  new attach capability is checked; see `module-capabilities.md`. There is no
  transcoding, HLS or chunked upload, and codec playability is not guaranteed.
- `continueWatching` is accepted as shape only and refused at runtime: the
  pending server answers any such list request with
  `CAPABILITY_UNAVAILABLE` rather than an unscoped list. `progress: "account"`
  is likewise shape only — the pending server has no progress table, endpoint
  or DTO field — so account progress and a continue shelf must not be claimed
  or templated on. `device` (real code in the pending native PR) and `none`
  are the only honest progress modes.
- React Native is the planned destination, not an available one. The
  implemented RN bridge has no governed media, no `records.query@1` and no
  `function.invoke`; the planned host component reuses this same server
  contract, with JavaScript naming record, role and bounded presentation and
  never receiving a URL, asset path or token. Until it exists, declarative
  Governed Record Media v1 is the fallback contract, pending its gates above,
  and the media capabilities must never be registered as RN-bridge-supported.

Conformance is deliberately unchanged by this section.
`conformance/host-contract.json` and `host-runtime.json` are hand-reviewed,
hash-pinned snapshots of one landed native commit, the CI gate refuses any
other server or native pin, and `supportedCapabilities` is the gate itself —
there is no pending slot. Adding the media capabilities there would claim
host support the pinned sources do not have. They enter conformance only by
the existing bump rule in `conformance/CI.md`: after the server and native
work lands, re-review both snapshots against the new sources and update
hashes and every pin site in one pull request.
