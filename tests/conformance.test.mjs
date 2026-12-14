// Planted-fixture tests for conformance/harness.mjs: one passing fixture
// per kind, then a planted failure for every rule class the harness can
// report. Fixtures are built in a temp directory; no real repo is read.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkRepo, loadContract, renderLedger, runConformance, sha256, verifyContract } from "../conformance/harness.mjs";

const contract = loadContract();
const base = mkdtempSync(join(tmpdir(), "modula-conformance-"));
let counter = 0;
const write = (path, content) => { mkdirSync(join(path, ".."), { recursive: true }); writeFileSync(path, content); };
const json = (path, value) => write(path, JSON.stringify(value, null, 2));

// The pin is exact, and the harness refuses any other host bytes.
assert.equal(contract.source.commit, "0cb5b7f71248bd72a98e9cc108217238b84e1d7e");
assert.equal(contract.source.sha256, "17611b0957073ddcb5a10fdb42097b7eec5e5c607a9e108bf39eb0e8cdf43ff0");
assert.equal(contract.maxBytes, 1048576);
assert.throws(() => verifyContract(contract, Buffer.from("not the pinned swift")), /contract-hash-mismatch.*refusing to run/);
assert.throws(() => verifyContract(contract, null), /contract-host-source-missing/);
assert.throws(() => runConformance({ contract, hostSourceBytes: Buffer.from("x"), repos: [] }), /contract-hash-mismatch/);
// The fail-closed check itself passes only on bytes hashing to the pin.
const synthetic = { ...contract, source: { ...contract.source, sha256: sha256(Buffer.from("pinned bytes")) } };
assert.equal(verifyContract(synthetic, Buffer.from("pinned bytes")), synthetic.source.sha256);

function declarativeRepo(mutate = () => {}, after = () => {}) {
  const root = join(base, `repo-${counter++}`);
  const doc = {
    schema: "modula.frontend.1.0", frontendSchemaVersion: "1.0.0",
    productId: "digital.modula.fixture", releaseVersion: "1.0.0", entry: "home",
    hostRuntime: { versionRange: ">=1.1.0 <2.0.0" },
    accessibility: { declaration: "host-baseline-with-product-semantics", screenReader: true, scalableText: true, keyboardNavigation: true, reduceMotion: true },
    capabilities: { required: [], optional: [] }, resources: [],
    routes: [{ path: "/", viewId: "home" }],
    views: [{ id: "home", bindings: [{ source: "record.list", recordType: "note" }],
      root: { type: "section", children: [{ type: "text", text: "Fixture" }] },
      states: { error: { type: "errorState", text: "Unavailable" } } }],
    actions: [{ id: "create", family: "record.create", recordType: "note" }],
  };
  const product = {
    schema: "modula.product.1.0",
    identity: { id: "digital.modula.fixture", version: "1.0.0", kind: "module" },
    frontend: { mode: "declarative", artifact: { path: "frontend/frontend.manifest.json", mediaType: "application/vnd.modula.frontend+json" } },
    distribution: { artifact: { path: "distribution/module.tgz" } },
    backend: { records: [{ id: "note", schemaPath: "schemas/note.schema.json" }] },
    permissions: [
      { id: "records:module.digital.modula.fixture.note:read" },
      { id: "records:module.digital.modula.fixture.note:write" },
    ],
    presentation: {},
  };
  mutate({ doc, product, root });
  const frontend = Buffer.from(JSON.stringify(doc));
  write(join(root, "release/frontend/frontend.manifest.json"), frontend);
  if (product.frontend?.artifact && !product.frontend.artifact.sha256) product.frontend.artifact.sha256 = sha256(frontend);
  const tgz = Buffer.from("fixture distribution bytes");
  write(join(root, "release/distribution/module.tgz"), tgz);
  if (product.distribution?.artifact && !product.distribution.artifact.sha256) product.distribution.artifact.sha256 = sha256(tgz);
  json(join(root, "release/schemas/note.schema.json"), { type: "object" });
  write(join(root, "release/LICENSE"), "fixture\n");
  json(join(root, "release/module.manifest.json"), { moduleId: "digital.modula.fixture", version: "1.0.0" });
  json(join(root, "release/modula.product.json"), product);
  after(root);
  return { name: "fixture", path: root, sha: "0".repeat(40) };
}

const codes = (row) => row.findings.map((f) => f.code);
const expectCode = (label, repo, code) => {
  const row = checkRepo(repo, contract);
  assert.equal(row.verdict, "blocked", `${label}: expected blocked, got ${row.verdict}`);
  assert.ok(codes(row).includes(code), `${label}: expected ${code}, got ${codes(row).join(", ") || "none"}`);
  assert.equal(row.serverGrant, "not checked", `${label}: server grant must stay not checked`);
  assert.ok(row.nextAction?.action, `${label}: blocked row needs a single next action`);
  return row;
};

// Passing declarative: static admissibility only, never "renders".
const ok = checkRepo(declarativeRepo(), contract);
assert.equal(ok.verdict, "host-admissible (static)", JSON.stringify(ok.findings));
assert.equal(ok.serverGrant, "not checked");
assert.ok(!/render|downloadable|ready/i.test(ok.verdict));

// Planted failures, one per rule class.
expectCode("forbidden", declarativeRepo(({ doc }) => { doc.views[0].root.script = "x"; }), "forbidden-key");
expectCode("unknown component", declarativeRepo(({ doc }) => { doc.views[0].root.children.push({ type: "hologram" }); }), "unknown-component");
expectCode("capability", declarativeRepo(({ doc }) => { doc.views[0].root.children.push({ type: "canvas" }); }), "capability-undeclared");
expectCode("utility capability", declarativeRepo(({ doc }) => { doc.views[0].root.children.push({ id: "calc", type: "utilityCalculator" }); }), "invalid-utility");
expectCode("utility template", declarativeRepo(({ doc }) => {
  doc.capabilities.required.push("ui.utilityCalculator@1");
  doc.views[0].root.children.push({ type: "recordList", children: [{ id: "calc", type: "utilityCalculator" }] });
}), "invalid-utility");
expectCode("converter not verifiable", declarativeRepo(({ doc }) => {
  doc.capabilities.required.push("ui.utilityConverter@1");
  doc.views[0].root.children.push({ id: "conv", type: "utilityConverter", category: "length" });
}), "utility-category-not-verifiable");
expectCode("oversized", declarativeRepo(({ doc }) => { doc.views[0].root.children[0].text = "x".repeat(1048577); }), "frontend-oversized");
expectCode("schema", declarativeRepo(({ doc }) => { doc.frontendSchemaVersion = "9.9.9"; }), "frontend-schema");
expectCode("identity", declarativeRepo(({ doc }) => { doc.releaseVersion = "2.0.0"; }), "identity-mismatch");
expectCode("entry", declarativeRepo(({ doc }) => { doc.entry = "nowhere"; }), "entry-view-missing");
expectCode("accessibility", declarativeRepo(({ doc }) => { doc.accessibility.reduceMotion = false; }), "accessibility");
expectCode("host range", declarativeRepo(({ doc }) => { doc.hostRuntime.versionRange = ">=9.0.0"; }), "host-range-unsupported");
expectCode("host range unreadable", declarativeRepo(({ doc }) => { doc.hostRuntime.versionRange = "latest"; }), "host-range-unreadable");
expectCode("route", declarativeRepo(({ doc }) => { doc.routes.push({ path: "/x", viewId: "ghost" }); }), "route-view-missing");
expectCode("resource", declarativeRepo(({ doc }) => { doc.resources.push({ id: "img", path: "assets/gone.png", sha256: "a".repeat(64) }); }), "resource-missing");
expectCode("record schema", declarativeRepo(({ doc }) => { doc.actions.push({ id: "c2", family: "record.create", recordType: "ghost" }); }), "record-schema-missing");
expectCode("record type", declarativeRepo(({ doc }) => { doc.actions.push({ id: "c3", family: "record.create", recordType: "Bad Type" }); }), "record-type-invalid");
expectCode("permission", declarativeRepo(({ product }) => { product.permissions = product.permissions.slice(0, 1); }), "permission-missing");
expectCode("frontend hash", declarativeRepo(({ product }) => { product.frontend.artifact.sha256 = "b".repeat(64); }), "frontend-hash-mismatch");
expectCode("distribution hash", declarativeRepo(({ product }) => { product.distribution.artifact.sha256 = "c".repeat(64); }), "distribution-hash-mismatch");
expectCode("media type", declarativeRepo(({ product }) => { product.frontend.artifact.mediaType = "text/html"; }), "frontend-media-type");
expectCode("product schema", declarativeRepo(({ product }) => { product.schema = "nope"; }), "product-schema");
expectCode("invalid json", declarativeRepo(() => {}, (root) => write(join(root, "release/modula.product.json"), "{nope")), "invalid-json");
expectCode("missing module manifest", declarativeRepo(() => {}, (root) => rmSync(join(root, "release/module.manifest.json"))), "missing-module-manifest");


// Review 6341391177 probes: utility bounds, path containment, empty views.
const withUtility = (utility) => declarativeRepo(({ doc }) => {
  doc.capabilities.required.push("ui.utilityCalculator@1");
  doc.views[0].root.children.push({ id: "calc", type: "utilityCalculator", ...utility });
});
const validUtility = checkRepo(withUtility({
  text: "\u{1F600}".repeat(60), // 120 UTF-16 units, exactly the host bound
  accessibility: { label: "Calculator", role: "group" },
}), contract);
assert.equal(validUtility.verdict, "host-admissible (static)", JSON.stringify(validUtility.findings));
for (const [label, utility] of [
  ["utility text 121", { text: "x".repeat(121) }],
  ["utility text empty", { text: "" }],
  ["utility text non-string", { text: 42 }],
  ["utility text UTF-16", { text: "\u{1F600}".repeat(61) }],
  ["utility a11y bounds and extra key", { accessibility: { label: "x".repeat(201), role: "x".repeat(33), extra: true } }],
  ["utility a11y non-object", { accessibility: "Calculator" }],
  ["utility a11y empty label", { accessibility: { label: "" } }],
  ["utility a11y non-string role", { accessibility: { role: 42 } }],
]) expectCode(label, withUtility(utility), "invalid-utility");

expectCode("frontend path escapes", declarativeRepo(({ doc, product, root }) => {
  write(join(root, "outside-frontend.json"), JSON.stringify(doc));
  product.frontend.artifact.path = "../outside-frontend.json";
}), "frontend-path-escapes");
expectCode("frontend absolute path", declarativeRepo(({ product }) => {
  product.frontend.artifact.path = "/etc/hosts";
}), "frontend-path-escapes");
expectCode("distribution path escapes", declarativeRepo(({ product, root }) => {
  write(join(root, "outside.tgz"), "fixture distribution bytes");
  product.distribution.artifact.path = "../outside.tgz";
}), "distribution-path-escapes");
expectCode("resource path escapes", declarativeRepo(({ doc, root }) => {
  write(join(root, "outside.png"), "png");
  doc.resources.push({ id: "img", path: "../outside.png", sha256: "a".repeat(64) });
}), "resource-path-escapes");
expectCode("schema path escapes", declarativeRepo(({ product, root }) => {
  json(join(root, "note.schema.json"), { type: "object" });
  product.backend.records[0].schemaPath = "../note.schema.json";
}), "record-schema-escapes");
expectCode("empty entry view", declarativeRepo(({ doc }) => {
  delete doc.views[0].root; delete doc.views[0].states;
}), "view-root-missing");
expectCode("empty non-entry view", declarativeRepo(({ doc }) => {
  doc.views.push({ id: "other" });
}), "view-root-missing");
expectCode("non-object view root", declarativeRepo(({ doc }) => {
  doc.views[0].root = "home";
}), "view-root-missing");


// Symlinks and directories: lexical containment alone false-passed these.
expectCode("frontend symlink escapes", declarativeRepo(({ doc, product, root }) => {
  write(join(root, "outside-frontend.json"), JSON.stringify(doc));
  mkdirSync(join(root, "release"), { recursive: true });
  symlinkSync(join(root, "outside-frontend.json"), join(root, "release/link.json"));
  product.frontend.artifact.path = "link.json";
}), "frontend-path-escapes");
expectCode("distribution directory", declarativeRepo(({ product, root }) => {
  mkdirSync(join(root, "release/distribution-dir"), { recursive: true });
  product.distribution.artifact.path = "distribution-dir";
}), "distribution-not-file");
expectCode("schema symlink escapes", declarativeRepo(({ product, root }) => {
  json(join(root, "outside.schema.json"), { type: "object" });
  mkdirSync(join(root, "release/schemas"), { recursive: true });
  symlinkSync(join(root, "outside.schema.json"), join(root, "release/schemas/link.schema.json"));
  product.backend.records[0].schemaPath = "schemas/link.schema.json";
}), "record-schema-escapes");
expectCode("schema directory", declarativeRepo(({ product }) => {
  product.backend.records[0].schemaPath = "schemas";
}), "record-schema-not-file");

// Calculator shape: React Native, dist/ and a tarball, no release/. It
// must fail loudly for the missing release, not for being React Native.
const calcRoot = join(base, `repo-${counter++}`);
json(join(calcRoot, "package.json"), { name: "calc", main: "./dist/index.js", dependencies: { "react-native": "^0.82.0", "react-native-web": "^0.20.0" } });
write(join(calcRoot, "dist/index.js"), "export {}\n");
write(join(calcRoot, "digital.modula.calculator-3.0.0.tgz"), "bytes");
const calc = expectCode("calculator shape", { name: "fixture-calculator", path: calcRoot, sha: "1".repeat(40) }, "missing-release");
assert.equal(calc.kind, "react-native");
assert.ok(calc.observations.join(" ").includes("not on the declarative host contract"));

// The same RN contribution with a release shape is packageable: RN is
// never graded as a failure for obeying the RN contribution decision.
const rn = declarativeRepo(({ product, root }) => {
  product.frontend = { mode: "react-native" };
  product.backend = { records: [] }; product.permissions = [];
  json(join(root, "package.json"), { name: "rn", main: "./dist/index.js", dependencies: { "react-native": "^0.82.0" } });
  write(join(root, "dist/index.js"), "export {}\n");
});
const rnRow = checkRepo(rn, contract);
assert.equal(rnRow.verdict, "packageable (static)", JSON.stringify(rnRow.findings));
assert.equal(rnRow.kind, "react-native");
expectCode("rn entry", declarativeRepo(({ product, root }) => {
  product.frontend = { mode: "react-native" }; product.backend = { records: [] }; product.permissions = [];
  json(join(root, "package.json"), { name: "rn", main: "./dist/gone.js", dependencies: { "react-native": "^0.82.0" } });
}), "rn-entry-missing");
expectCode("rn entry escapes", declarativeRepo(({ product, root }) => {
  product.frontend = { mode: "react-native" }; product.backend = { records: [] }; product.permissions = [];
  json(join(root, "package.json"), { name: "rn", main: "../outside-rn.js", dependencies: { "react-native": "^0.82.0" } });
  write(join(root, "..", "outside-rn.js"), "export {}\n");
}), "rn-entry-escapes");
expectCode("rn entry symlink escapes", declarativeRepo(({ product, root }) => {
  product.frontend = { mode: "react-native" }; product.backend = { records: [] }; product.permissions = [];
  json(join(root, "package.json"), { name: "rn", main: "link.js", dependencies: { "react-native": "^0.82.0" } });
  write(join(root, "..", "outside-rn.js"), "export {}\n");
  symlinkSync(join(root, "..", "outside-rn.js"), join(root, "link.js"));
}), "rn-entry-escapes");
expectCode("rn entry directory", declarativeRepo(({ product, root }) => {
  product.frontend = { mode: "react-native" }; product.backend = { records: [] }; product.permissions = [];
  json(join(root, "package.json"), { name: "rn", main: "dist", dependencies: { "react-native": "^0.82.0" } });
  mkdirSync(join(root, "dist"), { recursive: true });
}), "rn-entry-not-file");
expectCode("unknown kind", declarativeRepo(({ product }) => { product.frontend = { mode: "mystery" }; }), "unknown-kind");

// Theme: conformant package, and a planted hash failure.
function themeRepo(declaredHash) {
  const root = join(base, `repo-${counter++}`);
  const theme = Buffer.from(JSON.stringify({ schema: "modula.theme.1", id: "digital.modula.fixture", version: "1.0.0" }));
  write(join(root, "release/theme.json"), theme);
  const tgz = Buffer.from("theme bytes");
  write(join(root, "release/distribution/theme.tgz"), tgz);
  write(join(root, "release/LICENSE"), "fixture\n");
  json(join(root, "release/module.manifest.json"), { moduleId: "digital.modula.fixture", version: "1.0.0" });
  json(join(root, "release/modula.product.json"), {
    schema: "modula.product.1.0",
    identity: { id: "digital.modula.fixture", version: "1.0.0", kind: "theme" },
    frontend: { mode: "none" },
    distribution: { artifact: { path: "distribution/theme.tgz", sha256: sha256(tgz) } },
    release: { provenance: { themeSha256: declaredHash ?? sha256(theme) } },
    permissions: [],
  });
  return { name: "fixture-theme", path: root, sha: "2".repeat(40) };
}
assert.equal(checkRepo(themeRepo(), contract).verdict, "theme-package conformant (static)");
expectCode("theme hash", themeRepo("d".repeat(64)), "theme-hash-mismatch");

// Ledger wording keeps the fences.
const ledger = renderLedger([ok, calc], contract, "2026-12-14T23:00:00.000Z");
for (const phrase of ["not checked", "makes nothing downloadable", "Vault Notes only", "does not prove the host renders", "refuses to", "Single next action", "Kill criterion", "archive contents", "never inspected", "existence-only, not"]) {
  assert.ok(ledger.includes(phrase), `ledger must say: ${phrase}`);
}

rmSync(base, { recursive: true, force: true });
console.log("conformance harness tests passed");
