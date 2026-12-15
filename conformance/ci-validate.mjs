// Real-validator CI gate for contribution repos (2026-12-14 runtime proof).
//
// Why: four module CIs were green while the real server manifest validator
// rejected their manifests, almost every package declared a dist/index.js
// its build never produces, all ten plugin manifests fail import, and
// reachable function.invoke buttons error in the iOS runtime. A repo's own
// hand-rolled manifest check cannot catch any of that, so this gate does
// not re-implement one. It executes, from pinned checkouts supplied by CI:
//
//   1. the server's validateGreenfieldModuleManifest (modula-latest
//      packages/greenfield-module-manifest) over every module/plugin
//      manifest in the repo;
//   2. the server's validateMpsFrontendArtifact (packages/
//      greenfield-product-standard) over every frontend a
//      modula.product.json declares, with that product's own identity,
//      mode and artifact metadata, never self-fulfilling values;
//   3. PR #5's conformance harness (./harness.mjs) when a release/
//      product exists. That harness owns ProductUIDocument components,
//      forbidden keys, utilities, package shape and archive hashes; this
//      file deliberately does not duplicate any of it.
//
// Plus the checks no existing tool owns: declared package entry points
// must exist as regular files inside the repo, required frontend
// capabilities must be in the native broker's supported set, and a
// reachable action whose family the native runtime stubs (or does not
// know), or a reachable capability.invoke nothing executes, is a failure.
// Native facts come from the hand-reviewed, hash-pinned snapshots in
// host-contract.json (PR #5) and host-runtime.json; there is no Swift
// parser, and any hash or pin mismatch refuses to run.
//
// Contribution files are data only: JSON is parsed, declared paths are
// stat'ed, nothing in the contribution is imported or executed. The only
// code executed is the pinned server validator source and this repo.
// A pass is static admissibility against pinned sources. It does not prove
// rendering, persistence, a server grant, catalogue/review/channel/
// distribution-trust, install, device behaviour, or downloadability, and
// it says nothing about panel.manifest.json / modula.extension.json /
// draft manifests, which no real host validator accepts today.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkRepo, loadContract, sha256, verifyContract } from "./harness.mjs";

export const SERVER_PIN = "efd1d5f0216698e7fb9b2956200157940b425c9c";
export const NATIVE_PIN = "0cb5b7f71248bd72a98e9cc108217238b84e1d7e";

const MANIFEST_PATHS = ["module.manifest.json", "release/module.manifest.json", "plugin.manifest.json"];
const PRODUCT_PATHS = ["modula.product.json", "release/modula.product.json"];
const ACTION_REF_KEYS = new Set(["action", "actionId", "submitActionId", "restoreActionId", "rowActionId", "moveActionId"]);

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);

// A declared path must be relative, stay inside its root lexically, and,
// when it exists, realpath inside the real root as a regular file.
// Returns { file } or { problem }.
function containedFile(rootPath, declared) {
  if (typeof declared !== "string" || !declared || declared.includes("\0") || isAbsolute(declared)) {
    return { problem: `declared path ${JSON.stringify(declared)} is not a relative path` };
  }
  const root = resolve(rootPath);
  const file = resolve(root, declared);
  const rel = relative(root, file);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return { problem: `declared path ${declared} escapes its root` };
  }
  if (!existsSync(file)) return { problem: `declared path ${declared} does not exist` };
  const realRoot = realpathSync(root);
  const real = realpathSync(file);
  const realRel = relative(realRoot, real);
  if (!realRel || realRel === ".." || realRel.startsWith(`..${sep}`) || isAbsolute(realRel)) {
    return { problem: `declared path ${declared} resolves outside its root (symlink escape)` };
  }
  if (!statSync(real).isFile()) return { problem: `declared path ${declared} is not a regular file` };
  return { file: real };
}

function gitHead(path, label) {
  try {
    return execFileSync("git", ["-C", path, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    throw new Error(`${label}-checkout-unpinned: ${path} is not a git checkout; refusing to run unpinned validator code`);
  }
}

function requirePin(path, pin, label) {
  const head = gitHead(path, label);
  if (head !== pin) {
    throw new Error(`${label}-pin-mismatch: checkout is ${head}, this gate pins ${pin}; bump the pin and re-review the snapshots instead of running against unreviewed sources`);
  }
}

// Load the real server validators from the pinned checkout. Node 24 strips
// types, so the TypeScript source runs as written; the only edit is to
// import specifiers (workspace package names and .js -> .ts), in a temp
// copy. Any specifier this loader does not know is a refusal, not a guess:
// a new dependency in the validator must be reviewed here first.
export async function loadServerValidators({ server, standardRoot }) {
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 23) throw new Error(`node-too-old: Node >= 23 is required for TypeScript type stripping, running ${process.versions.node}`);
  const tmp = mkdtempSync(join(tmpdir(), "modula-ci-validators-"));
  const packageMap = {
    "@modula/module-standard": "../standard/index.ts",
    "@modula/greenfield-contracts": "../contracts/plugin.ts",
    "@modula/greenfield-module-ui-contracts": "../ui/index.ts",
  };
  const rewrite = (source, label) =>
    source.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"]+)\2/g, (whole, lead, quote, spec) => {
      if (spec.startsWith("node:")) return whole;
      if (packageMap[spec]) return `${lead}${quote}${packageMap[spec]}${quote}`;
      if (/^\.\/[A-Za-z0-9._-]+\.js$/.test(spec)) return `${lead}${quote}${spec.slice(0, -3)}.ts${quote}`;
      throw new Error(`validator-import-unreviewed: ${label} imports ${JSON.stringify(spec)}; refusing to load a validator with unreviewed dependencies`);
    });
  const copy = (fromDir, toName, names) => {
    const toDir = join(tmp, toName);
    mkdirSync(toDir);
    for (const name of names) {
      const from = join(fromDir, name);
      if (!existsSync(from)) throw new Error(`validator-source-missing: ${from} is absent from the pinned checkout`);
      writeFileSync(join(toDir, name), rewrite(readFileSync(from, "utf8"), `${toName}/${name}`));
    }
  };
  const tsFiles = (dir, exclude = []) => readdirSync(dir).filter((f) => f.endsWith(".ts") && !exclude.includes(f)).sort();
  try {
    const manifestSrc = join(server, "packages/greenfield-module-manifest/src");
    // standard.ts only re-exports this repo's validator and index.ts pulls
    // it in; validation.ts is the import-time gate and needs neither.
    copy(manifestSrc, "manifest", tsFiles(manifestSrc, ["standard.ts", "index.ts"]));
    copy(join(server, "packages/greenfield-product-standard/src"), "product", ["frontend.ts", "diagnostics.ts"]);
    const uiSrc = join(server, "packages/greenfield-module-ui-contracts/src");
    copy(uiSrc, "ui", tsFiles(uiSrc));
    // plugin.ts is the contracts file that defines GREENFIELD_PLUGIN_HOOKS,
    // the only value the manifest validator imports from that package.
    copy(join(server, "packages/greenfield-contracts/src"), "contracts", ["plugin.ts"]);
    const standardSrc = join(standardRoot, "packages/module-standard/src");
    copy(standardSrc, "standard", tsFiles(standardSrc));
    const manifest = await import(pathToFileURL(join(tmp, "manifest/validation.ts")).href);
    const frontend = await import(pathToFileURL(join(tmp, "product/frontend.ts")).href);
    if (typeof manifest.validateGreenfieldModuleManifest !== "function" || typeof frontend.validateMpsFrontendArtifact !== "function") {
      throw new Error("validator-export-missing: pinned server source no longer exports the expected validators");
    }
    return {
      validateGreenfieldModuleManifest: manifest.validateGreenfieldModuleManifest,
      validateMpsFrontendArtifact: frontend.validateMpsFrontendArtifact,
      cleanup: () => rmSync(tmp, { recursive: true, force: true }),
    };
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    throw error;
  }
}

export function loadHostRuntime(native) {
  const runtime = JSON.parse(readFileSync(new URL("./host-runtime.json", import.meta.url), "utf8"));
  if (runtime.commit !== NATIVE_PIN) throw new Error("host-runtime-pin-mismatch: snapshot commit is not the gate's native pin");
  for (const source of runtime.sources) {
    const file = join(native, source.path);
    if (!existsSync(file)) throw new Error(`host-runtime-source-missing: ${source.path} is absent from the native checkout`);
    const actual = sha256(readFileSync(file));
    if (actual !== source.sha256) {
      throw new Error(`host-runtime-hash-mismatch: ${source.path} hashes to ${actual}, snapshot pins ${source.sha256}; refusing to run until the snapshot is re-reviewed`);
    }
  }
  return runtime;
}

function readJsonFile(file, label, findings) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    findings.push({ code: "invalid-json", detail: `${label}: ${error.message}` });
    return undefined;
  }
}

function checkEntrypoints(root, findings, observations) {
  const pkgPath = join(root, "package.json");
  if (!existsSync(pkgPath)) {
    observations.push("no package.json; no package entry points to check");
    return;
  }
  const contained = containedFile(root, "package.json");
  if (contained.problem) return findings.push({ code: "entrypoint", detail: `package.json: ${contained.problem}` });
  const pkg = readJsonFile(contained.file, "package.json", findings);
  if (!isObject(pkg)) {
    if (pkg !== undefined) findings.push({ code: "entrypoint", detail: "package.json root is not an object" });
    return;
  }
  const declared = [];
  for (const key of ["main", "module", "types", "typings", "react-native"]) {
    if (pkg[key] !== undefined) declared.push([key, pkg[key]]);
  }
  if (typeof pkg.bin === "string") declared.push(["bin", pkg.bin]);
  else if (isObject(pkg.bin)) for (const [name, path] of Object.entries(pkg.bin)) declared.push([`bin.${name}`, path]);
  else if (pkg.bin !== undefined) findings.push({ code: "entrypoint", detail: "package.json bin is neither a string nor an object" });
  // exports: subpath keys map to targets, condition objects, arrays of
  // fallbacks or null (a deliberate block). Only ./ targets are files in
  // this package; a bare specifier target is invalid for a file package.
  const walkExports = (value, label) => {
    if (value === null) return;
    if (typeof value === "string") {
      if (value.startsWith("./")) declared.push([label, value]);
      else findings.push({ code: "entrypoint", detail: `package.json ${label} target ${JSON.stringify(value)} is not a ./ path in this package` });
      return;
    }
    if (Array.isArray(value)) return value.forEach((v, i) => walkExports(v, `${label}[${i}]`));
    if (isObject(value)) return Object.entries(value).forEach(([k, v]) => walkExports(v, `${label}.${k}`));
    findings.push({ code: "entrypoint", detail: `package.json ${label} is not a valid exports target` });
  };
  if (pkg.exports !== undefined) walkExports(pkg.exports, "exports");
  if (!declared.length) observations.push("package.json declares no entry points");
  for (const [label, path] of declared) {
    const result = containedFile(root, path);
    if (result.problem) findings.push({ code: "entrypoint-missing", detail: `package.json ${label}: ${result.problem} (build first if this is a build product; a declared entry the build never produces is broken either way)` });
  }
}

function capabilityId(value) {
  if (typeof value === "string") return value;
  if (isObject(value) && typeof value.id === "string" && typeof value.version === "string") return `${value.id}@${value.version}`;
  return null;
}

function checkFrontendHost({ doc, label, contract, runtime, findings, warnings }) {
  const supported = new Set(runtime.supportedCapabilities);
  const canonical = (c) => runtime.canonicalCapabilities[c] ?? c;
  const hostSupports = (c) => supported.has(c) || supported.has(canonical(c));
  for (const value of arr(doc.capabilities?.required)) {
    const id = capabilityId(value);
    // A malformed reference is the server validator's diagnostic; here we
    // only judge readable ids against the broker.
    if (id && !hostSupports(id)) findings.push({ code: "capability-unsupported", detail: `${label}: required capability ${id} is not in the native broker's supported set` });
  }
  for (const value of arr(doc.capabilities?.optional)) {
    const id = capabilityId(value);
    if (id && !hostSupports(id)) warnings.push({ code: "capability-optional-unsupported", detail: `${label}: optional capability ${id} is not supported by the pinned host, so that feature cannot appear` });
  }

  const recordTypeRe = new RegExp(contract.recordTypePattern);
  const recordTypes = new Set();
  (function walk(value) {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!isObject(value)) return;
    if (typeof value.recordType === "string") recordTypes.add(value.recordType);
    Object.values(value).forEach(walk);
  })(doc);
  for (const type of recordTypes) {
    if (!recordTypeRe.test(type)) findings.push({ code: "record-type-invalid", detail: `${label}: record type ${JSON.stringify(type)} does not match the host collection pattern ${contract.recordTypePattern}; the host refuses to save it` });
  }

  // Reachable = referenced from anywhere except the actions list itself.
  const refs = new Set();
  const { actions: _actions, ...rest } = doc;
  (function walk(value) {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!isObject(value)) return;
    for (const [key, v] of Object.entries(value)) {
      if (ACTION_REF_KEYS.has(key) && typeof v === "string") refs.add(v);
      else if (key === "actionIds" && Array.isArray(v)) v.forEach((x) => typeof x === "string" && refs.add(x));
      else walk(v);
    }
  })(rest);

  const executable = new Set(runtime.executableActionFamilies);
  const capabilityExecutable = new Set(runtime.capabilityInvokeExecutable);
  for (const action of arr(doc.actions)) {
    if (!isObject(action) || typeof action.id !== "string") continue;
    const reachable = refs.has(action.id);
    const sink = reachable ? findings : warnings;
    const reach = reachable ? "reachable" : "unreferenced";
    if (action.family in runtime.stubActionFamilies) {
      sink.push({ code: "action-stub", detail: `${label}: ${reach} action ${action.id} is ${action.family} — ${runtime.stubActionFamilies[action.family]}` });
    } else if (!executable.has(action.family)) {
      sink.push({ code: "action-family-unknown", detail: `${label}: ${reach} action ${action.id} family ${JSON.stringify(action.family)} is not in the native runtime switch, so the host errors 'Unsupported action family'` });
    } else if (action.family === "capability.invoke") {
      const capability = typeof action.capability === "string" ? canonical(action.capability) : null;
      if (!capability || !capabilityExecutable.has(capability)) {
        sink.push({ code: "capability-invoke-dead", detail: `${label}: ${reach} action ${action.id} invokes ${JSON.stringify(action.capability)}, which nothing in the pinned host executes (runtime: ui.canvas@1, ai.generate@1; broker: mediaPicker, ui.richText.commands@1)` });
      }
    }
  }
}

export async function validateContribution({ repo, server, native, standardRoot, name }) {
  const root = resolve(repo);
  const findings = [];
  const warnings = [];
  const observations = [];
  requirePin(server, SERVER_PIN, "server");
  requirePin(native, NATIVE_PIN, "native");
  const contract = loadContract();
  const hostSource = join(native, contract.source.path);
  if (!existsSync(hostSource)) throw new Error(`contract-host-source-missing: ${contract.source.path} is absent from the native checkout`);
  verifyContract(contract, readFileSync(hostSource));
  const runtime = loadHostRuntime(native);
  const validators = await loadServerValidators({ server, standardRoot });
  try {
    // 1. Real server manifest validator.
    const manifests = MANIFEST_PATHS.filter((p) => existsSync(join(root, p)));
    if (!manifests.length) {
      findings.push({ code: "manifest-missing", detail: `none of ${MANIFEST_PATHS.join(", ")} exists; panel/extension/draft manifests have no real host validator and do not count` });
    }
    for (const path of manifests) {
      const contained = containedFile(root, path);
      if (contained.problem) { findings.push({ code: "manifest", detail: `${path}: ${contained.problem}` }); continue; }
      const doc = readJsonFile(contained.file, path, findings);
      if (doc === undefined) continue;
      const result = validators.validateGreenfieldModuleManifest(doc);
      observations.push(`${path}: server validateGreenfieldModuleManifest valid=${result.valid}, ${result.issues.length} issue(s)`);
      for (const issue of result.issues) {
        findings.push({ code: "server-manifest", detail: `${path} ${issue.path} ${issue.code}: ${issue.message}` });
      }
    }

    // 2. Real server frontend validator + native runtime facts, for every
    // frontend a product manifest declares. A frontend file no product
    // declares is not shipped and is named, never silently validated with
    // invented metadata.
    const declaredFrontends = new Set();
    for (const productPath of PRODUCT_PATHS) {
      if (!existsSync(join(root, productPath))) continue;
      const contained = containedFile(root, productPath);
      if (contained.problem) { findings.push({ code: "product", detail: `${productPath}: ${contained.problem}` }); continue; }
      const product = readJsonFile(contained.file, productPath, findings);
      if (!isObject(product)) continue;
      const mode = product.frontend?.mode;
      if (mode === undefined || mode === "none") {
        observations.push(`${productPath}: frontend mode ${JSON.stringify(mode ?? null)}; no frontend to validate`);
        continue;
      }
      const artifact = product.frontend?.artifact;
      if (!isObject(artifact) || !artifact.path) {
        findings.push({ code: "frontend-artifact-missing", detail: `${productPath}: frontend mode ${JSON.stringify(mode)} declares no artifact path` });
        continue;
      }
      const productDir = dirname(join(root, productPath));
      const target = containedFile(productDir, artifact.path);
      if (target.problem) { findings.push({ code: "frontend-artifact", detail: `${productPath}: ${target.problem}` }); continue; }
      declaredFrontends.add(target.file);
      const label = relative(root, target.file);
      const bytes = readFileSync(target.file);
      const result = validators.validateMpsFrontendArtifact({
        bytes,
        metadata: { path: artifact.path, mediaType: artifact.mediaType, sha256: artifact.sha256, schemaVersion: artifact.schemaVersion, entryView: artifact.entryView },
        productId: product.identity?.id,
        version: product.identity?.version,
        mode,
      });
      observations.push(`${label}: server validateMpsFrontendArtifact ok=${result.ok}, ${result.diagnostics.length} diagnostic(s)`);
      for (const d of result.diagnostics) {
        findings.push({ code: "server-frontend", detail: `${label} ${d.path} ${d.code}: ${d.message}` });
      }
      const doc = readJsonFile(target.file, label, []);
      if (isObject(doc)) checkFrontendHost({ doc, label, contract, runtime, findings, warnings });
    }
    for (const candidate of ["frontend/frontend.manifest.json", "release/frontend/frontend.manifest.json"]) {
      const file = join(root, candidate);
      if (existsSync(file) && !declaredFrontends.has(realpathSync(file))) {
        findings.push({ code: "frontend-undeclared", detail: `${candidate} exists but no modula.product.json declares it, so it is not the shipped frontend and was not validated as one` });
      }
    }

    // 3. PR #5 harness owns release package shape and the ProductUIDocument
    // contract. Reuse it verbatim when a release product exists; a repo
    // with no release/ is judged on the artifacts it does declare, and the
    // absence is stated rather than hidden.
    if (existsSync(join(root, "release/modula.product.json"))) {
      const row = checkRepo({ name: name ?? root, path: root }, contract);
      observations.push(`conformance harness (PR #5): ${row.kind}, ${row.verdict}, server grant ${row.serverGrant}`);
      for (const f of row.findings) findings.push({ code: `conformance-${f.code}`, detail: f.detail });
    } else {
      observations.push("no release/modula.product.json; PR #5 package-shape harness does not apply and this repo has no release package to install");
    }

    // 4. Declared entry points.
    checkEntrypoints(root, findings, observations);
  } finally {
    validators.cleanup();
  }
  return { ok: findings.length === 0, findings, warnings, observations, serverPin: SERVER_PIN, nativePin: NATIVE_PIN };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
  const repo = opt("--repo"), server = opt("--server"), native = opt("--native");
  if (!repo || !server || !native) {
    console.error("usage: node conformance/ci-validate.mjs --repo <contribution> --server <modula-latest at the pin> --native <modula-native at the pin> [--name <repo>]");
    process.exit(2);
  }
  const standardRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const result = await validateContribution({ repo, server, native, standardRoot, name: opt("--name") });
  console.log(`real validators: modula-latest ${result.serverPin}, modula-native ${result.nativePin} (static only; no render, grant, install or downloadability claim)`);
  for (const o of result.observations) console.log(`  ${o}`);
  for (const w of result.warnings) console.log(`  WARN ${w.code} — ${w.detail}`);
  for (const f of result.findings) console.log(`  FAIL ${f.code} — ${f.detail}`);
  console.log(result.ok ? "RESULT PASS" : `RESULT FAIL (${result.findings.length} finding(s))`);
  process.exit(result.ok ? 0 : 1);
}
