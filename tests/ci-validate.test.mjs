// Known-broken-fixture tests for conformance/ci-validate.mjs.
//
// Every broken fixture below is the synthetic shape of a real 2026-12-14
// runtime-proof finding that a repo's own green CI missed: an invalid
// permission the server rejects, a plugin's string manifestVersion, a
// declared dist/index.js the build never produces, Newsroom's dotted
// record type, a reachable function.invoke stub, an unsupported required
// capability, and a capability.invoke nothing executes. The validators
// are the real pinned server code, so these tests need the pinned
// checkouts and fail (never skip) without them:
//
//   MODULA_CI_SERVER=<modula-latest at the pin> \
//   MODULA_CI_NATIVE=<modula-native at the pin> node tests/ci-validate.test.mjs
//
// No private repo content is embedded; the baseline manifest is the shape
// of the server's own public manifest test fixture.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { NATIVE_PIN, SERVER_PIN, loadHostRuntime, validateContribution } from "../conformance/ci-validate.mjs";
import { sha256 } from "../conformance/harness.mjs";

const server = process.env.MODULA_CI_SERVER;
const native = process.env.MODULA_CI_NATIVE;
assert.ok(server && native, "MODULA_CI_SERVER and MODULA_CI_NATIVE must name the pinned checkouts; this test never skips the real validators");
assert.equal(SERVER_PIN, "efd1d5f0216698e7fb9b2956200157940b425c9c");
assert.equal(NATIVE_PIN, "0cb5b7f71248bd72a98e9cc108217238b84e1d7e");

const standardRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = mkdtempSync(join(tmpdir(), "modula-ci-validate-"));
let counter = 0;
const write = (path, content) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content); };
const json = (path, value) => write(path, JSON.stringify(value, null, 2));

function validManifest() {
  return {
    manifestVersion: 1,
    moduleId: "digital.modula.fixture",
    name: "Fixture",
    description: "Synthetic fixture module.",
    version: "1.0.0",
    publisher: { publisherId: "modula", displayName: "Modula" },
    source: { provider: "github", repository: "modula-mod/modula-fixture", commit: "0123456789abcdef0123456789abcdef01234567", manifestPath: "module.manifest.json" },
    license: { status: "firstParty", evidenceIds: ["first-party-policy"] },
    trust: { requestedLevel: "firstParty" },
    compatibility: { minimumGreenfieldVersion: "0.1.0", minimumModulaHostVersion: "0.1.0", protocolVersions: ["greenfield.v1"], platforms: ["server", "ios"] },
    permissions: [{ permission: "schemas:register", reason: "Register fixture record schemas" }],
    contributions: { routes: [{ id: "digital.modula.fixture.route.home", title: "Fixture", path: "/module/digital.modula.fixture", routeKind: "module" }] },
    integrity: { manifestSha256: "a".repeat(64), releaseSha256: "b".repeat(64) },
  };
}

function validFrontend() {
  return {
    schema: "modula.frontend.1.0", frontendSchemaVersion: "1.0.0", mpsVersion: "1.0",
    productId: "digital.modula.fixture", releaseVersion: "1.0.0", mode: "declarative", entry: "home",
    hostRuntime: { versionRange: ">=1.1.0 <2.0.0" },
    accessibility: { declaration: "host-baseline-with-product-semantics", screenReader: true, scalableText: true, keyboardNavigation: true, reduceMotion: true },
    capabilities: { required: [], optional: [] }, resources: [],
    routes: [{ path: "/", viewId: "home" }],
    views: [{ id: "home", kind: "collection", title: "Fixture",
      bindings: [{ id: "notes", source: "record.query", recordType: "note" }],
      root: { type: "section", children: [{ type: "text", text: "Fixture" }, { type: "button", text: "Create", action: "create" }] } }],
    actions: [{ id: "create", family: "record.create", recordType: "note", label: "Create" }],
  };
}

// A repo that should pass, then one mutation per known-broken case.
function makeRepo(mutate = () => {}) {
  const root = join(base, `repo-${counter++}`);
  const state = {
    manifest: validManifest(),
    frontend: validFrontend(),
    pkg: { name: "fixture", main: "./dist/src/index.js", types: "./dist/src/index.d.ts" },
    product: {
      schema: "modula.product.1.0",
      identity: { id: "digital.modula.fixture", version: "1.0.0", kind: "module" },
      frontend: { mode: "declarative", artifact: { path: "frontend/frontend.manifest.json", mediaType: "application/vnd.modula.frontend+json", schemaVersion: "1.0.0", entryView: "home" } },
    },
    manifestName: "module.manifest.json",
    skipManifest: false, skipProduct: false, skipEntryFiles: false, after: null, frontendHash: null,
  };
  mutate(state);
  if (!state.skipManifest) json(join(root, state.manifestName), state.manifest);
  const bytes = Buffer.from(JSON.stringify(state.frontend));
  write(join(root, "frontend/frontend.manifest.json"), bytes);
  if (state.product.frontend?.artifact) state.product.frontend.artifact.sha256 = state.frontendHash ?? sha256(bytes);
  if (!state.skipProduct) json(join(root, "modula.product.json"), state.product);
  if (state.pkg) json(join(root, "package.json"), state.pkg);
  if (!state.skipEntryFiles) {
    write(join(root, "dist/src/index.js"), "export {};\n");
    write(join(root, "dist/src/index.d.ts"), "export {};\n");
  }
  state.after?.(root);
  return root;
}

const run = (repo) => validateContribution({ repo, server, native, standardRoot, name: "fixture" });
async function expectFail(label, repo, code, detailPattern) {
  const result = await run(repo);
  assert.equal(result.ok, false, `${label}: expected failure, got pass (${result.observations.join("; ")})`);
  const hit = result.findings.find((f) => f.code === code && (!detailPattern || detailPattern.test(f.detail)));
  assert.ok(hit, `${label}: expected ${code} ${detailPattern ?? ""}, got ${result.findings.map((f) => `${f.code}: ${f.detail}`).join(" | ") || "none"}`);
  return result;
}

// Baseline passes the real server validators and the host checks.
const ok = await run(makeRepo());
assert.equal(ok.ok, true, `baseline must pass: ${JSON.stringify(ok.findings)}`);
assert.ok(ok.observations.some((o) => o.includes("validateGreenfieldModuleManifest valid=true")));
assert.ok(ok.observations.some((o) => o.includes("validateMpsFrontendArtifact ok=true")));

// Unit Converter shape: an invented permission its own CI called green.
await expectFail("invalid permission", makeRepo((s) => { s.manifest.permissions = [{ permission: "storage:local", reason: "Local storage" }]; }), "server-manifest", /INVALID_PERMISSION/);
// Plugin shape: string manifestVersion where the host requires numeric 2/1.
await expectFail("plugin string version", makeRepo((s) => { s.manifestName = "plugin.manifest.json"; s.manifest.manifestVersion = "2.1.0"; }), "server-manifest", /UNSUPPORTED_MANIFEST_VERSION/);
// No host manifest at all (a draft does not count).
await expectFail("draft only", makeRepo((s) => { s.manifestName = "module.manifest.draft.json"; }), "manifest-missing");
// Systemic entry: build produces dist/src/index.js, package declares dist/index.js.
await expectFail("broken main", makeRepo((s) => { s.pkg.main = "./dist/index.js"; }), "entrypoint-missing", /dist\/index\.js/);
await expectFail("broken exports", makeRepo((s) => { s.pkg.exports = { ".": { import: "./dist/index.js" } }; }), "entrypoint-missing", /exports/);
await expectFail("entry escape", makeRepo((s) => { s.pkg.main = "../outside.js"; }), "entrypoint-missing", /escapes/);
await expectFail("entry directory", makeRepo((s) => { s.pkg.main = "./dist/src"; }), "entrypoint-missing", /not a regular file/);
await expectFail("entry symlink escape", makeRepo((s) => {
  s.pkg.main = "./dist/link.js";
  s.after = (root) => { write(join(base, "outside.js"), "export {};\n"); symlinkSync(join(base, "outside.js"), join(root, "dist/link.js")); };
}), "entrypoint-missing", /symlink escape/);

// Newsroom shape: a dotted schema id where the host needs a collection name.
await expectFail("dotted record type", makeRepo((s) => {
  s.frontend.views[0].bindings[0].recordType = "digital.modula.fixture.schema.notes";
  s.frontend.actions[0].recordType = "digital.modula.fixture.schema.notes";
}), "record-type-invalid");
// Vault/Newsroom/Builder shape: a reachable function.invoke dead button.
await expectFail("function.invoke stub", makeRepo((s) => {
  s.frontend.actions[0] = { id: "create", family: "function.invoke", label: "Create" };
}), "action-stub", /function\.invoke/);
// Service invoke is also a stub, not an executor.
await expectFail("service.invoke stub", makeRepo((s) => {
  s.frontend.actions[0] = { id: "create", family: "service.invoke", label: "Create" };
}), "action-stub", /service\.invoke/);
// record.read passes the server vocabulary but is not in the native switch.
await expectFail("record.read unknown", makeRepo((s) => {
  s.frontend.actions[0] = { id: "create", family: "record.read", recordType: "note", label: "Read" };
}), "action-family-unknown", /record\.read/);
// Vault Voice shape: a required capability the broker does not support.
await expectFail("unsupported required capability", makeRepo((s) => {
  s.frontend.capabilities.required = ["audio.capture@1"];
}), "capability-unsupported", /audio\.capture@1/);
// A supported-but-not-executable capability.invoke is still a dead button.
await expectFail("dead capability.invoke", makeRepo((s) => {
  s.frontend.actions[0] = { id: "create", family: "capability.invoke", capability: "ui.graph@1", label: "Graph" };
}), "capability-invoke-dead", /ui\.graph@1/);
// Server frontend validator, not a local copy: unknown component and a
// product hash that does not match the shipped bytes.
await expectFail("unknown component", makeRepo((s) => {
  s.frontend.views[0].root.children[0] = { type: "hologram", text: "No" };
}), "server-frontend", /MPS-FRONTEND-115/);
await expectFail("frontend hash mismatch", makeRepo((s) => { s.frontendHash = "c".repeat(64); }), "server-frontend", /MPS-FRONTEND-013/);
// A frontend no product declares is named, never validated with invented metadata.
await expectFail("undeclared frontend", makeRepo((s) => { s.skipProduct = true; }), "frontend-undeclared");

// Unreferenced dead declarations warn instead of failing (Tasks shape:
// unreferenced record.read, unsupported optional ui.search@1).
const warned = await run(makeRepo((s) => {
  s.frontend.capabilities.optional = ["ui.search@1"];
  s.frontend.actions.push({ id: "readRecord", family: "record.read", recordType: "note", label: "Read" });
}));
assert.equal(warned.ok, true, JSON.stringify(warned.findings));
assert.ok(warned.warnings.some((w) => w.code === "action-family-unknown"));
assert.ok(warned.warnings.some((w) => w.code === "capability-optional-unsupported"));

// Executable capability.invoke paths pass, alias included.
const executable = await run(makeRepo((s) => {
  s.frontend.actions[0] = { id: "create", family: "capability.invoke", capability: "media.picker@1", label: "Pick" };
}));
assert.equal(executable.ok, true, JSON.stringify(executable.findings));

// PR #5's harness is reused, not duplicated, when a release product
// exists: its findings surface with a conformance- prefix.
await expectFail("release harness reuse", makeRepo((s) => {
  s.after = (root) => json(join(root, "release/modula.product.json"), {
    schema: "modula.product.1.0",
    identity: { id: "digital.modula.fixture", version: "1.0.0", kind: "module" },
    frontend: { mode: "none" },
  });
}), "conformance-unknown-kind");

// The native snapshot refuses tampered host bytes.
const tampered = join(base, "tampered-native");
write(join(tampered, "ios/Modula/ModuleRuntime/ModuleCapabilityBroker.swift"), "tampered\n");
write(join(tampered, "ios/Modula/ModuleRuntime/ProductUIRuntime.swift"), "tampered\n");
assert.throws(() => loadHostRuntime(tampered), /host-runtime-hash-mismatch.*refusing to run/);

// Unpinned validator code is refused before anything runs.
await assert.rejects(
  validateContribution({ repo: makeRepo(), server: base, native, standardRoot }),
  /server-checkout-unpinned|server-pin-mismatch/,
);

console.log("ci-validate tests passed: real pinned server validators, known-broken fixtures fail, baseline passes");
