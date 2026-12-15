// Read-only contribution conformance harness (council 2026-12-14, slice 3).
//
// What a pass means, and nothing more:
//   declarative -> "host-admissible (static)" at the pinned native SHA
//   react-native -> "packageable (static)"
//   theme        -> "theme-package conformant (static)"
// A pass never means the host renders it, that a server grant exists, or
// that anything is downloadable. Server grant is reported "not checked"
// on every row. This tool writes nothing into the repos it reads; the CLI
// writes only the ledger paths it is given.
//
// Fail closed on the contract: the snapshot in host-contract.json is a
// hand-reviewed transcription of one Swift file, not a Swift parser. The
// caller must supply that file's bytes; on any SHA-256 mismatch the
// harness refuses to run until the contract is re-reviewed.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function loadContract(path = new URL("./host-contract.json", import.meta.url)) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function verifyContract(contract, hostSourceBytes) {
  if (!hostSourceBytes || hostSourceBytes.length === 0) {
    throw new Error("contract-host-source-missing: supply the pinned ProductUIDocument.swift bytes; refusing to run");
  }
  const actual = sha256(hostSourceBytes);
  if (actual !== contract.source.sha256) {
    throw new Error(
      `contract-hash-mismatch: ${contract.source.path} hashes to ${actual}, ` +
        `contract pins ${contract.source.sha256} at ${contract.source.commit}; ` +
        "refusing to run until the contract is re-reviewed",
    );
  }
  return actual;
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);

// A declared package path must stay inside its intended root. Absolute
// paths, the root itself, and .. escapes are findings, never followed.
function containedPath(rootPath, declared) {
  if (typeof declared !== "string" || !declared || declared.includes("\0") || isAbsolute(declared)) return null;
  const root = resolve(rootPath);
  const file = resolve(root, declared);
  const rel = relative(root, file);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  return file;
}

// Lexical containment is not enough: a symlink inside the root can point
// outside it. Existing targets must realpath inside the real root and be
// regular files. Returns "escapes", "not-file", or null when acceptable.
function existingFileProblem(rootPath, file) {
  let realRoot, real;
  try { realRoot = realpathSync(rootPath); real = realpathSync(file); }
  catch { return "not-file"; }
  const rel = relative(realRoot, real);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return "escapes";
  return statSync(real).isFile() ? null : "not-file";
}

function readJson(path) {
  try {
    return { value: JSON.parse(readFileSync(path, "utf8")) };
  } catch (error) {
    return { error: String(error.message ?? error) };
  }
}

// Simple comparator ranges such as ">=1.1.0 <2.0.0". Anything else is a
// finding, never a guess.
function versionSatisfies(version, range) {
  const parse = (s) => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(s);
    return m ? m.slice(1).map(Number) : null;
  };
  const v = parse(version);
  if (!v || typeof range !== "string" || !range.trim()) return null;
  for (const part of range.trim().split(/\s+/)) {
    const m = /^(>=|<=|>|<|=)?(\d+\.\d+\.\d+)$/.exec(part);
    if (!m) return null;
    const t = parse(m[2]);
    const cmp = v[0] - t[0] || v[1] - t[1] || v[2] - t[2];
    const ok = { ">=": cmp >= 0, "<=": cmp <= 0, ">": cmp > 0, "<": cmp < 0, "=": cmp === 0 }[m[1] ?? "="];
    if (!ok) return false;
  }
  return true;
}

function firstForbidden(value, forbidden, path = "") {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = firstForbidden(value[i], forbidden, `${path}[${i}]`);
      if (found) return found;
    }
  } else if (isObject(value)) {
    for (const key of Object.keys(value)) {
      const here = path ? `${path}.${key}` : key;
      if (forbidden.has(key.toLowerCase())) return here;
      const found = firstForbidden(value[key], forbidden, here);
      if (found) return found;
    }
  }
  return null;
}

export function checkRepo({ name, path, sha }, contract) {
  const root = resolve(path);
  const findings = [];
  const observations = [];
  const fail = (code, detail) => findings.push({ code, detail });
  const row = {
    repository: name,
    sha: sha ?? "unrecorded",
    kind: "unknown",
    verdict: "blocked",
    serverGrant: "not checked",
    screenshots: "none found",
    findings,
    observations,
    nextAction: null,
  };

  const shots = join(root, "assets", "screenshots");
  if (existsSync(shots)) {
    const files = readdirSync(shots).filter((f) => statSync(join(shots, f)).isFile());
    if (files.length) row.screenshots = `${files.length} file(s) present (currency not checked)`;
  }

  const pkgPath = join(root, "package.json");
  const pkg = existsSync(pkgPath) ? readJson(pkgPath).value : undefined;
  const isReactNative = Boolean(pkg?.dependencies?.["react-native"] ?? pkg?.devDependencies?.["react-native"]);

  const release = join(root, "release");
  if (!existsSync(release)) {
    // Kind-aware: an RN repo is blocked for having no release shape,
    // never for being React Native.
    row.kind = isReactNative ? "react-native" : "unknown";
    fail("missing-release", "no release/ directory at the recorded SHA");
    if (isReactNative) observations.push("React Native contribution; judged on package shape, not on the declarative host contract");
    row.nextAction = { owner: name, action: "add a release/ package (modula.product.json, module.manifest.json, distribution artifact with matching SHA-256) in that repo, then re-run this harness" };
    return row;
  }

  const productPath = join(release, "modula.product.json");
  if (!existsSync(productPath)) {
    fail("missing-product-manifest", "release/modula.product.json is absent");
    row.nextAction = { owner: name, action: "add release/modula.product.json, then re-run this harness" };
    return row;
  }
  const productRead = readJson(productPath);
  if (productRead.error) {
    fail("invalid-json", `release/modula.product.json: ${productRead.error}`);
    row.nextAction = { owner: name, action: "fix release/modula.product.json so it parses, then re-run this harness" };
    return row;
  }
  const product = productRead.value;
  const identity = product.identity ?? {};
  row.productId = identity.id ?? null;
  row.version = identity.version ?? null;
  if (product.schema !== "modula.product.1.0") fail("product-schema", `schema is ${JSON.stringify(product.schema)}, expected modula.product.1.0`);
  if (!identity.id || !identity.version || !identity.kind) fail("identity-incomplete", "identity needs id, version and kind");

  const modulePath = join(release, "module.manifest.json");
  if (!existsSync(modulePath)) {
    fail("missing-module-manifest", "release/module.manifest.json is absent");
  } else {
    const mod = readJson(modulePath);
    if (mod.error) fail("invalid-json", `release/module.manifest.json: ${mod.error}`);
    else if (mod.value.moduleId !== identity.id || mod.value.version !== identity.version) {
      fail("identity-mismatch", `module.manifest.json is ${mod.value.moduleId}@${mod.value.version}, product is ${identity.id}@${identity.version}`);
    }
  }

  const checkArtifact = (label, artifact, code = "artifact") => {
    if (!artifact?.path) { fail(`${code}-missing`, `${label} declares no path`); return null; }
    const file = containedPath(release, artifact.path);
    if (!file) { fail(`${code}-path-escapes`, `${label} path ${JSON.stringify(artifact.path)} resolves outside release/`); return null; }
    if (!existsSync(file)) { fail(`${code}-missing`, `${label} path release/${artifact.path} does not exist`); return null; }
    const problem = existingFileProblem(release, file);
    if (problem === "escapes") { fail(`${code}-path-escapes`, `${label} path ${JSON.stringify(artifact.path)} resolves outside release/`); return null; }
    if (problem) { fail(`${code}-not-file`, `${label} path release/${artifact.path} is not a regular file`); return null; }
    const bytes = readFileSync(file);
    if (artifact.sha256 && sha256(bytes) !== artifact.sha256) {
      fail(`${code}-hash-mismatch`, `${label} release/${artifact.path} does not hash to the declared SHA-256`);
    }
    if (!artifact.sha256) fail(`${code}-hash-missing`, `${label} declares no SHA-256`);
    return bytes;
  };

  checkArtifact("distribution artifact", product.distribution?.artifact, "distribution");
  for (const [label, asset] of Object.entries(product.presentation ?? {})) {
    if (isObject(asset) && asset.path) checkArtifact(`presentation ${label}`, asset, "presentation");
  }
  if (!existsSync(join(release, "LICENSE"))) observations.push("no release/LICENSE");

  const finish = (passVerdict, blockedAction) => {
    row.verdict = findings.length ? "blocked" : passVerdict;
    if (findings.length) row.nextAction = { owner: name, action: blockedAction };
    return row;
  };

  // ---- theme -------------------------------------------------------------
  if (identity.kind === "theme") {
    row.kind = "theme";
    if ((product.frontend?.mode ?? "none") !== "none") fail("theme-frontend", "a theme must not declare a frontend");
    const themePath = join(release, "theme.json");
    if (!existsSync(themePath)) fail("theme-missing", "release/theme.json is absent");
    else {
      const theme = readJson(themePath);
      if (theme.error) fail("invalid-json", `release/theme.json: ${theme.error}`);
      else {
        if (theme.value.schema !== "modula.theme.1") fail("theme-schema", `theme schema is ${JSON.stringify(theme.value.schema)}`);
        if (theme.value.id !== identity.id || theme.value.version !== identity.version) {
          fail("identity-mismatch", `theme.json is ${theme.value.id}@${theme.value.version}, product is ${identity.id}@${identity.version}`);
        }
        const declared = product.release?.provenance?.themeSha256;
        if (declared && sha256(readFileSync(themePath)) !== declared) fail("theme-hash-mismatch", "theme.json does not hash to release.provenance.themeSha256");
      }
    }
    observations.push("the Product UI host contract does not apply to a theme; native theme application was not checked");
    return finish("theme-package conformant (static)", "fix the theme findings above in that repo, then re-run this harness");
  }

  // ---- react native ------------------------------------------------------
  if (product.frontend?.mode !== "declarative") {
    if (!isReactNative) {
      fail("unknown-kind", `frontend.mode is ${JSON.stringify(product.frontend?.mode)} and no react-native dependency is declared`);
      return finish("blocked", "declare a recognisable contribution kind in that repo, then re-run this harness");
    }
    row.kind = "react-native";
    if (!pkg.main) fail("rn-entry-missing", "package.json declares no main");
    else {
      const entry = containedPath(root, pkg.main);
      if (!entry) fail("rn-entry-escapes", `package.json main ${JSON.stringify(pkg.main)} resolves outside the repo`);
      else if (!existsSync(entry)) fail("rn-entry-missing", `package.json main ${pkg.main} does not exist`);
      else if (existingFileProblem(root, entry) === "escapes") fail("rn-entry-escapes", `package.json main ${JSON.stringify(pkg.main)} resolves outside the repo`);
      else if (existingFileProblem(root, entry)) fail("rn-entry-not-file", `package.json main ${pkg.main} is not a regular file`);
    }
    observations.push("React Native contribution; the declarative host contract was not applied and no host rendering was checked");
    return finish("packageable (static)", "fix the package findings above in that repo, then re-run this harness");
  }

  // ---- declarative -------------------------------------------------------
  row.kind = identity.kind === "panel" ? "declarative panel" : "declarative";
  const frontendBytes = checkArtifact("frontend artifact", product.frontend?.artifact, "frontend");
  if (product.frontend?.artifact?.mediaType !== contract.mediaType) {
    fail("frontend-media-type", `mediaType is ${JSON.stringify(product.frontend?.artifact?.mediaType)}, expected ${contract.mediaType}`);
  }
  if (!frontendBytes) return finish("host-admissible (static)", "restore the declared frontend artifact in that repo, then re-run this harness");
  if (frontendBytes.length > contract.maxBytes) {
    fail("frontend-oversized", `${frontendBytes.length} bytes exceeds the host limit of ${contract.maxBytes}`);
    return finish("host-admissible (static)", "bring the frontend under the host byte limit in that repo, then re-run this harness");
  }
  let doc;
  try { doc = JSON.parse(frontendBytes.toString("utf8")); }
  catch (error) {
    fail("invalid-json", `frontend: ${error.message}`);
    return finish("host-admissible (static)", "fix the frontend JSON in that repo, then re-run this harness");
  }

  const forbidden = firstForbidden(doc, new Set(contract.forbiddenKeys));
  if (forbidden) fail("forbidden-key", `host-forbidden key at ${forbidden}`);
  if (doc.schema !== contract.schema || doc.frontendSchemaVersion !== contract.frontendSchemaVersion) {
    fail("frontend-schema", `schema ${JSON.stringify(doc.schema)} / frontendSchemaVersion ${JSON.stringify(doc.frontendSchemaVersion)}`);
  }
  if (doc.productId !== identity.id || doc.releaseVersion !== identity.version) {
    fail("identity-mismatch", `frontend is ${doc.productId}@${doc.releaseVersion}, product is ${identity.id}@${identity.version}`);
  }
  const views = arr(doc.views);
  const viewIds = new Set(views.map((v) => v?.id).filter(Boolean));
  if (!doc.entry) fail("missing-entry", "frontend declares no entry");
  else if (!viewIds.has(doc.entry)) fail("entry-view-missing", `entry ${JSON.stringify(doc.entry)} is not a declared view (stricter than the host parse, which only requires a non-empty entry)`);
  const a11y = doc.accessibility ?? {};
  if (a11y.declaration !== contract.accessibilityDeclaration || !["screenReader", "scalableText", "keyboardNavigation", "reduceMotion"].every((k) => a11y[k] === true)) {
    fail("accessibility", "host accessibility baseline declaration is incomplete");
  }
  const range = doc.hostRuntime?.versionRange ?? ">=1.0.0";
  const rangeResults = contract.supportedHostVersions.map((v) => versionSatisfies(v, range));
  if (rangeResults.includes(null)) fail("host-range-unreadable", `hostRuntime.versionRange ${JSON.stringify(range)} is not a simple comparator range`);
  else if (!rangeResults.includes(true)) fail("host-range-unsupported", `no pinned host version (${contract.supportedHostVersions.join(", ")}) satisfies ${JSON.stringify(range)}`);

  for (const route of arr(doc.routes)) {
    if (route?.viewId && !viewIds.has(route.viewId)) fail("route-view-missing", `route ${route.path ?? "?"} points at undeclared view ${route.viewId}`);
  }
  for (const resource of arr(doc.resources)) {
    if (!resource?.id || !resource?.path || typeof resource?.sha256 !== "string" || resource.sha256.length !== 64) {
      fail("resource-incomplete", "a frontend resource needs id, path and a 64-character sha256");
    } else checkArtifact(`resource ${resource.id}`, resource, "resource");
  }

  const declaredCaps = new Set([...arr(doc.capabilities?.required), ...arr(doc.capabilities?.optional)]);
  const baseline = new Set(contract.baselineComponents);
  const utilityIds = new Set();
  let utilityCount = 0;
  const recordTypeRe = new RegExp(contract.recordTypePattern);

  const checkUtility = (node, inTemplate) => {
    utilityCount += 1;
    const capability = contract.utility.capabilities[node.type];
    const keys = Object.keys(node);
    const bad = (why) => fail("invalid-utility", `${node.id ?? node.type}: ${why}`);
    if (!capability) return bad("unknown utility kind");
    if (inTemplate) bad("utility inside a per-record template");
    if (utilityCount > contract.utility.maxTotal) bad(`more than ${contract.utility.maxTotal} utilities`);
    if (!keys.every((k) => contract.utility.allowedKeys.includes(k))) bad(`keys outside the closed set: ${keys.join(", ")}`);
    if (!recordTypeRe.test(node.id ?? "")) bad("id does not match the host pattern");
    if (utilityIds.has(node.id)) bad("duplicate utility id");
    utilityIds.add(node.id);
    if (!declaredCaps.has(capability)) bad(`capability ${capability} is not declared`);
    // JavaScript string length is UTF-16 code units, matching the host.
    const bounded = (value, max) => typeof value === "string" && value.length >= 1 && value.length <= max;
    if ("text" in node && !bounded(node.text, contract.utility.textMaxUtf16)) {
      bad(`text must be a string of 1..${contract.utility.textMaxUtf16} UTF-16 units`);
    }
    if ("accessibility" in node) {
      const a = node.accessibility;
      const limits = contract.utility.accessibility;
      if (!isObject(a)) bad("accessibility must be an object");
      else {
        if (!Object.keys(a).every((k) => limits.allowedKeys.includes(k))) bad(`accessibility keys outside the closed set: ${Object.keys(a).join(", ")}`);
        if ("label" in a && !bounded(a.label, limits.labelMaxUtf16)) bad(`accessibility label must be a string of 1..${limits.labelMaxUtf16} UTF-16 units`);
        if ("role" in a && !bounded(a.role, limits.roleMaxUtf16)) bad(`accessibility role must be a string of 1..${limits.roleMaxUtf16} UTF-16 units`);
      }
    }
    if (node.type === "utilityTimer") {
      if ("category" in node) bad("timer must not declare a category");
      if ("presets" in node) {
        const p = node.presets;
        if (!Array.isArray(p) || p.length < 1 || p.length > 8 || new Set(p).size !== p.length ||
            !p.every((s) => Number.isInteger(s) && s >= 1 && s <= 86400)) bad("presets must be 1-8 unique whole seconds in 1..86400");
      }
    } else {
      if ("presets" in node) bad("only a timer may declare presets");
      if (node.type === "utilityConverter") {
        fail("utility-category-not-verifiable", `${node.id}: converter categories live in UtilityPanelLogic, outside the pinned contract file; not guessed`);
      } else if ("category" in node) bad("calculator must not declare a category");
    }
  };

  const walkNode = (node, inTemplate = false) => {
    if (!isObject(node)) return;
    const type = node.type;
    if (typeof type !== "string" || (!baseline.has(type) && !(type in contract.advancedComponents))) {
      fail("unknown-component", `component type ${JSON.stringify(type)} is in neither the pinned baseline nor advanced set`);
    } else if (type in contract.advancedComponents && !type.startsWith("utility") && !declaredCaps.has(contract.advancedComponents[type])) {
      fail("capability-undeclared", `${type} needs ${contract.advancedComponents[type]}, which the frontend does not declare`);
    }
    if (typeof type === "string" && type.startsWith("utility")) checkUtility(node, inTemplate);
    const childTemplate = inTemplate || type === "recordList" || type === "list";
    for (const child of arr(node.children)) walkNode(child, childTemplate);
    if (node.fallback) walkNode(node.fallback, inTemplate);
  };
  for (const view of views) {
    // Stricter than the host parse, like entry-view-missing: a declared
    // view with no object root has no components to admit.
    if (!isObject(view?.root)) fail("view-root-missing", `view ${JSON.stringify(view?.id ?? null)} declares no object root`);
    else walkNode(view.root);
    if (isObject(view?.states)) for (const state of Object.values(view.states)) walkNode(state);
  }

  // Record types the frontend declares (same places the host reads),
  // against the schemas the product ships.
  const recordTypes = new Set();
  const addType = (v) => { if (typeof v === "string") recordTypes.add(v); };
  const walkFields = (node) => {
    if (!isObject(node)) return;
    addType(node.field?.recordType);
    for (const child of arr(node.children)) walkFields(child);
  };
  for (const view of views) {
    for (const binding of arr(view?.bindings)) addType(binding?.recordType);
    if (view?.root) walkFields(view.root);
  }
  for (const action of arr(doc.actions)) addType(action?.recordType);
  const shipped = new Map();
  for (const record of arr(product.backend?.records)) {
    shipped.set(record.id, record);
    const schemaFile = record.schemaPath ? containedPath(release, record.schemaPath) : null;
    if (record.schemaPath && !schemaFile) {
      fail("record-schema-escapes", `record ${record.id} schema path ${JSON.stringify(record.schemaPath)} resolves outside release/`);
    } else if (!schemaFile || !existsSync(schemaFile)) {
      fail("record-schema-missing", `record ${record.id} schema release/${record.schemaPath ?? "?"} does not exist`);
    } else if (existingFileProblem(release, schemaFile) === "escapes") {
      fail("record-schema-escapes", `record ${record.id} schema path ${JSON.stringify(record.schemaPath)} resolves outside release/`);
    } else if (existingFileProblem(release, schemaFile)) {
      fail("record-schema-not-file", `record ${record.id} schema release/${record.schemaPath} is not a regular file`);
    }
  }
  for (const type of recordTypes) {
    if (!recordTypeRe.test(type)) fail("record-type-invalid", `record type ${JSON.stringify(type)} does not match the host pattern`);
    else if (!shipped.has(type)) fail("record-schema-missing", `frontend declares record type ${type} with no backend.records schema`);
  }

  // Permissions actually covering the record actions and bindings used.
  // This checks the declaration only; whether the server grants it is
  // "not checked" on every row.
  const permissionIds = new Set(arr(product.permissions).map((p) => p?.id).filter(Boolean));
  const need = new Set();
  const verb = { "record.create": "write", "record.update": "write", "record.delete": "delete", "record.restore": "delete", "record.purge": "delete" };
  for (const action of arr(doc.actions)) {
    if (verb[action?.family] && action.recordType) need.add(`records:module.${identity.id}.${action.recordType}:${verb[action.family]}`);
  }
  for (const view of views) {
    for (const binding of arr(view?.bindings)) {
      if (String(binding?.source ?? "").startsWith("record.") && binding.recordType) {
        need.add(`records:module.${identity.id}.${binding.recordType}:read`);
      }
    }
  }
  for (const id of need) if (!permissionIds.has(id)) fail("permission-missing", `actions/bindings need ${id}, which the product does not declare`);

  observations.push(`${views.length} view(s), ${arr(doc.routes).length} route(s), ${arr(doc.actions).length} action(s), ${frontendBytes.length} frontend bytes`);
  if (recordTypes.size) observations.push(`record types: ${[...recordTypes].sort().join(", ")}`);
  return finish("host-admissible (static)", "fix the findings above in that repo, then re-run this harness");
}

export function runConformance({ contract, hostSourceBytes, repos }) {
  verifyContract(contract, hostSourceBytes);
  return repos.map((repo) => checkRepo(repo, contract));
}

export function renderLedger(rows, contract, generatedAt) {
  const lines = [
    "# Contribution conformance ledger — five sampled repos",
    "",
    `Generated ${generatedAt} by \`conformance/harness.mjs\`, read-only.`,
    "",
    `Contract: hand-reviewed snapshot of \`${contract.source.path}\` in`,
    `\`${contract.source.repository}\` at \`${contract.source.commit}\`,`,
    `source SHA-256 \`${contract.source.sha256}\`. The harness refuses to`,
    "run on any other bytes. It does not parse Swift.",
    "",
    "**What this is not.** A pass is static admissibility or package shape",
    "only. It does not prove the host renders anything, it does not check",
    "server grants, catalogue, review, channel, distribution-trust,",
    "install or device gates, and it makes nothing downloadable.",
    "Genuinely downloadable remains Vault Notes only. Screenshot presence",
    "proves only that files exist, not that they are current. Distribution",
    "artifact bytes are hash-matched to the manifest, but archive contents",
    "are never inspected, so nothing proves the tarball contains the",
    "frontend that was checked. Record schemas are existence-only, not",
    "parsed or validated. Nothing in",
    "the sampled repos was fixed or written by this slice.",
    "",
    "| Repository | Exact SHA | Kind | Verdict | Server grant | Screenshots |",
    "|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.repository} | \`${r.sha}\` | ${r.kind} | ${r.verdict} | ${r.serverGrant} | ${r.screenshots} |`),
    "",
  ];
  for (const r of rows) {
    lines.push(`## ${r.repository} — ${r.verdict}`, "");
    if (r.productId) lines.push(`- Product: \`${r.productId}@${r.version}\` (${r.kind})`);
    lines.push(`- Server grant: ${r.serverGrant}`);
    for (const o of r.observations) lines.push(`- ${o}`);
    if (r.findings.length) {
      lines.push("- Findings:");
      for (const f of r.findings) lines.push(`  - \`${f.code}\` — ${f.detail}`);
    } else lines.push("- Findings: none under the rules above");
    if (r.nextAction) lines.push(`- Single next action (${r.nextAction.owner}): ${r.nextAction.action}`);
    lines.push("");
  }
  lines.push(
    "## Kill criterion",
    "",
    "If this five-repo ledger changes no decision, do not scale it to",
    "dozens of repos and do not create another bespoke workflow; the end",
    "state, if it earns one, is one reusable check.",
    "",
  );
  return lines.join("\n");
}

function gitFact(path) {
  const sha = execFileSync("git", ["-C", path, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const dirty = execFileSync("git", ["-C", path, "status", "--porcelain"], { encoding: "utf8" }).trim();
  if (dirty) throw new Error(`${path} is dirty; refusing to record a ledger against uncommitted state`);
  return sha;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const hostSource = opt("--host-source");
  const repoPaths = args.filter((a, i) => !a.startsWith("--") && !["--host-source", "--out-md", "--out-json"].includes(args[i - 1]));
  if (!hostSource || !repoPaths.length) {
    console.error("usage: node conformance/harness.mjs --host-source <ProductUIDocument.swift> [--out-md <file>] [--out-json <file>] <repo>...");
    process.exit(2);
  }
  const contract = loadContract();
  const rows = runConformance({
    contract,
    hostSourceBytes: readFileSync(hostSource),
    repos: repoPaths.map((p) => ({ name: `modula-mod/${basename(resolve(p))}`, path: p, sha: gitFact(p) })),
  });
  const generatedAt = new Date().toISOString();
  if (opt("--out-md")) writeFileSync(opt("--out-md"), renderLedger(rows, contract, generatedAt));
  if (opt("--out-json")) writeFileSync(opt("--out-json"), JSON.stringify({ generatedAt, contract: contract.source, rows }, null, 2) + "\n");
  for (const r of rows) console.log(`${r.repository} ${r.sha} ${r.kind}: ${r.verdict}${r.findings.length ? ` (${r.findings.map((f) => f.code).join(", ")})` : ""}`);
}
