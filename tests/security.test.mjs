import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  vaultFormattingStandard21ManifestFixture,
  vaultNotesManifestFixture,
  vaultNotesStandard20ManifestFixture,
  vaultNotesStandard21ManifestFixture,
} from '../packages/module-fixtures/dist/index.js'
import {validateModulaModuleManifest} from '../packages/module-validator/dist/index.js'

function codes(result) {
  return result.issues.map(issue => issue.code)
}

const unknownCapability = structuredClone(vaultNotesManifestFixture)
unknownCapability.capabilities.push({id: 'unknown-provider', required: true, reason: 'Escalate host behavior'})
assert.ok(codes(validateModulaModuleManifest(unknownCapability)).includes('UNKNOWN_CAPABILITY'), 'unknown capabilities are rejected')

const prohibitedField = structuredClone(vaultNotesManifestFixture)
prohibitedField.views[0].layout.code = 'return host.internalState'
assert.ok(codes(validateModulaModuleManifest(prohibitedField)).includes('PROHIBITED_FIELD'), 'arbitrary runtime fields are rejected')

const wildcardPermission = structuredClone(vaultNotesManifestFixture)
wildcardPermission.permissions.push({id: 'records:*', reason: 'Read every record', required: true, risk: 'low', policyMode: 'observe'})
assert.ok(codes(validateModulaModuleManifest(wildcardPermission)).includes('WILDCARD_PERMISSION'), 'wildcard permissions are rejected')

const permissionEscalation = structuredClone(vaultNotesManifestFixture)
permissionEscalation.permissions.push({id: 'dimon:transfer', reason: 'Move funds', required: true, risk: 'low', policyMode: 'observe'})
const escalationCodes = codes(validateModulaModuleManifest(permissionEscalation))
assert.ok(escalationCodes.includes('PERMISSION_ESCALATION_RISK_MISMATCH'), 'high-risk permission risk mismatch is rejected')
assert.ok(escalationCodes.includes('PERMISSION_ESCALATION_POLICY_MISMATCH'), 'high-risk permission policy mismatch is rejected')

const malformedSchema = structuredClone(vaultNotesManifestFixture)
delete malformedSchema.records[0].schema.type
assert.ok(codes(validateModulaModuleManifest(malformedSchema)).includes('INVALID_SCHEMA'), 'malformed schemas are rejected')

const tamperedChecksum = validateModulaModuleManifest(vaultNotesManifestFixture, {expectedChecksum: 'b'.repeat(64)})
assert.ok(codes(tamperedChecksum).includes('CHECKSUM_MISMATCH'), 'checksum mismatch is rejected')

const duplicateIds = structuredClone(vaultNotesManifestFixture)
duplicateIds.views[1].id = duplicateIds.views[0].id
assert.ok(codes(validateModulaModuleManifest(duplicateIds)).includes('DUPLICATE_ID'), 'duplicate IDs are rejected')

const unsafeBackend = structuredClone(vaultNotesManifestFixture)
unsafeBackend.schemaVersion = '1.1.0'
unsafeBackend.standardVersion = '1.1.0'
unsafeBackend.manifestSchemaVersion = '1.1.0'
unsafeBackend.backend = {
  mode: 'module-managed',
  protocolVersion: '1.0.0',
  endpoints: {baseUrlStrategy: 'registry', apiVersion: '1.0.0', healthPath: '/v1/health', allowedHosts: ['localhost']},
  authentication: {strategy: 'greenfield-signed-jwt', tokenExchangeRequired: false},
  deployment: {ownership: 'publisher-hosted', multiTenant: true, selfHostingSupported: false},
  data: {primaryStore: 'module-backend', categories: [], exportSupported: true, deletionSupported: true, backupResponsibility: 'publisher'},
  trust: {publisherId: 'modula', allowedOrigins: ['https://127.0.0.1']},
}
const unsafeCodes = codes(validateModulaModuleManifest(unsafeBackend))
assert.ok(unsafeCodes.includes('TOKEN_EXCHANGE_REQUIRED'), 'module-managed backends require token exchange')
assert.ok(unsafeCodes.includes('UNSAFE_BACKEND_HOST'), 'unsafe backend hosts are rejected')
assert.ok(unsafeCodes.includes('UNSAFE_BACKEND_ORIGIN'), 'unsafe backend origins are rejected')

const frontendOnlyBackend = structuredClone(vaultNotesManifestFixture)
frontendOnlyBackend.schemaVersion = '1.1.0'
frontendOnlyBackend.standardVersion = '1.1.0'
frontendOnlyBackend.manifestSchemaVersion = '1.1.0'
frontendOnlyBackend.backend = {mode: 'frontend-only', endpoints: {baseUrlStrategy: 'registry', apiVersion: '1.0.0', healthPath: '/v1/health'}}
assert.ok(codes(validateModulaModuleManifest(frontendOnlyBackend)).includes('FRONTEND_ONLY_BACKEND_DECLARATION'), 'frontend-only modules cannot declare backend endpoints')

const standard20OnLegacy = structuredClone(vaultNotesManifestFixture)
standard20OnLegacy.serviceRegistry = {version: '2.0.0', items: []}
assert.ok(codes(validateModulaModuleManifest(standard20OnLegacy)).includes('STANDARD_2_FIELDS_REQUIRE_2_0'), 'Standard 2.0 fields require Standard 2.0')

const missingSectionVersions = structuredClone(vaultNotesStandard20ManifestFixture)
delete missingSectionVersions.sectionVersions
assert.ok(codes(validateModulaModuleManifest(missingSectionVersions)).includes('MISSING_SECTION_VERSIONS'), 'Standard 2.0 section versions are required')

const badApiPath = structuredClone(vaultNotesStandard20ManifestFixture)
badApiPath.apiRegistry.items[0].path = '/api/modula/digital.modula.tasks/notes'
assert.ok(codes(validateModulaModuleManifest(badApiPath)).includes('INVALID_MODULE_API_PATH'), 'Standard 2.0 API paths stay inside module namespace')

const badPermissionCategory = structuredClone(vaultNotesStandard20ManifestFixture)
badPermissionCategory.permissionModel.categories.superuser = [{id: 'records:*', reason: 'Escalate'}]
const badPermissionCodes = codes(validateModulaModuleManifest(badPermissionCategory))
assert.ok(badPermissionCodes.includes('UNKNOWN_PERMISSION_CATEGORY'), 'unknown Standard 2.0 permission categories are rejected')
assert.ok(badPermissionCodes.includes('WILDCARD_PERMISSION'), 'Standard 2.0 wildcard permissions are rejected')

const extensionProductOn20 = structuredClone(vaultNotesStandard20ManifestFixture)
extensionProductOn20.extensionProduct = structuredClone(vaultNotesStandard21ManifestFixture.extensionProduct)
assert.ok(codes(validateModulaModuleManifest(extensionProductOn20)).includes('EXTENSION_PRODUCT_REQUIRES_STANDARD_2_1'), 'extension product contracts require Standard 2.1')

const missingPluginTarget = structuredClone(vaultFormattingStandard21ManifestFixture)
missingPluginTarget.extensionProduct.targets = []
assert.ok(codes(validateModulaModuleManifest(missingPluginTarget)).includes('MISSING_EXTENSION_TARGET'), 'targeted products cannot omit their parent')

const selfTarget = structuredClone(vaultFormattingStandard21ManifestFixture)
selfTarget.extensionProduct.targets[0].productId = selfTarget.id
assert.ok(codes(validateModulaModuleManifest(selfTarget)).includes('SELF_EXTENSION_TARGET'), 'extension products cannot target themselves')

const wildcardCapability = structuredClone(vaultFormattingStandard21ManifestFixture)
wildcardCapability.extensionProduct.targets[0].requiredCapabilities = ['notes.*']
assert.ok(codes(validateModulaModuleManifest(wildcardCapability)).includes('WILDCARD_CONTRACT'), 'extension capabilities cannot use wildcards')

const remoteRuntime = structuredClone(vaultFormattingStandard21ManifestFixture)
remoteRuntime.extensionProduct.contributions[0].remoteEntry = 'https://example.com/plugin.js'
assert.ok(codes(validateModulaModuleManifest(remoteRuntime)).includes('PROHIBITED_FIELD'), 'extension contributions cannot inject remote JavaScript')

const arbitraryTarget = structuredClone(vaultFormattingStandard21ManifestFixture)
arbitraryTarget.extensionProduct.contributions[0].serviceUrl = 'https://whatever-server.example'
assert.ok(codes(validateModulaModuleManifest(arbitraryTarget)).includes('UNKNOWN_EXTENSION_CONTRIBUTION_PROPERTY'), 'extension contributions cannot declare arbitrary service targets')

const coreCrossContribution = structuredClone(vaultNotesStandard21ManifestFixture)
coreCrossContribution.extensionProduct.contributions = [structuredClone(vaultFormattingStandard21ManifestFixture.extensionProduct.contributions[0])]
assert.ok(codes(validateModulaModuleManifest(coreCrossContribution)).includes('MODULE_CROSS_PRODUCT_CONTRIBUTION'), 'core modules cannot masquerade targeted contributions as core UI')

// Panels and tabs: real contribution kinds, and surfaces must show a view
// this manifest actually declares. The formatting fixture declares no views,
// so declare one rather than inventing an id that resolves to nothing.
const panelManifest = structuredClone(vaultFormattingStandard21ManifestFixture)
const panelViewId = `${panelManifest.id}.view.panel`
panelManifest.views = [
  {id: panelViewId, type: 'dashboard', title: 'Formatting Panel', permissions: [], layout: {kind: 'dashboard'}},
]
const panelBase = panelManifest.extensionProduct.contributions[0]
panelManifest.extensionProduct.contributions = [
  {...panelBase, kind: 'panel', viewId: panelViewId},
  {...panelBase, id: `${panelManifest.id}.tab`, kind: 'navigation.tab', viewId: panelViewId},
]
delete panelManifest.extensionProduct.contributions[0].functionId
delete panelManifest.extensionProduct.contributions[1].functionId
assert.equal(validateModulaModuleManifest(panelManifest).valid, true, 'panel and navigation.tab contributions referencing a declared view validate')

const holePanel = structuredClone(panelManifest)
delete holePanel.extensionProduct.contributions[0].viewId
holePanel.extensionProduct.contributions[0].functionId = holePanel.functions[0].id
assert.ok(codes(validateModulaModuleManifest(holePanel)).includes('MISSING_SURFACE_VIEW'), 'a panel with no view is rejected')

// Review probe for PR #6: a well-formed viewId that names no declared view
// used to validate cleanly.
for (const index of [0, 1]) {
  const danglingSurface = structuredClone(panelManifest)
  danglingSurface.extensionProduct.contributions[index].viewId = `${danglingSurface.id}.does-not-exist`
  const result = validateModulaModuleManifest(danglingSurface)
  assert.equal(result.valid, false, 'a surface pointing at an undeclared view is invalid')
  assert.ok(codes(result).includes('UNKNOWN_VIEW'), 'a surface pointing at an undeclared view is rejected')
}

const viewlessPanel = structuredClone(panelManifest)
viewlessPanel.views = []
assert.ok(codes(validateModulaModuleManifest(viewlessPanel)).includes('UNKNOWN_VIEW'), 'a panel on a manifest with no declared views is rejected')

// The other contribution references resolve the same way, against the
// registry that owns each one.
const resolvedRefs = structuredClone(panelManifest)
resolvedRefs.actions = [
  {
    id: `${resolvedRefs.id}.action.open`,
    title: 'Open Formatting',
    permissions: [],
    confirmationPolicy: {required: false, policyMode: 'observe'},
    sideEffects: [],
    audit: {event: 'formatting.open-requested', includeInput: false},
  },
]
resolvedRefs.widgetRegistry.items = [
  {id: `${resolvedRefs.id}.widget.board`, title: 'Formatting', surface: 'board', viewId: panelViewId, permissions: []},
]
resolvedRefs.extensionProduct.contributions.push(
  {...panelBase, id: `${resolvedRefs.id}.contribution.open`, kind: 'toolbar.action', actionId: resolvedRefs.actions[0].id},
  {...panelBase, id: `${resolvedRefs.id}.contribution.widget`, kind: 'widget', widgetId: resolvedRefs.widgetRegistry.items[0].id},
)
delete resolvedRefs.extensionProduct.contributions[2].functionId
delete resolvedRefs.extensionProduct.contributions[3].functionId
assert.equal(validateModulaModuleManifest(resolvedRefs).valid, true, 'declared action and widget references validate, as the fixture function reference already did')

for (const [field, code] of [['actionId', 'UNKNOWN_ACTION'], ['functionId', 'UNKNOWN_FUNCTION'], ['widgetId', 'UNKNOWN_WIDGET']]) {
  const dangling = structuredClone(resolvedRefs)
  dangling.extensionProduct.contributions[0][field] = `${dangling.id}.does-not-exist`
  const result = validateModulaModuleManifest(dangling)
  assert.equal(result.valid, false, `an undeclared ${field} is invalid`)
  assert.ok(codes(result).includes(code), `an undeclared ${field} is rejected with ${code}`)
}

const engineCapability = structuredClone(vaultNotesManifestFixture)
engineCapability.capabilities.push({id: 'ai.generate', required: true, reason: 'Generate text'})
const engineIssue = validateModulaModuleManifest(engineCapability).issues.find(issue => issue.code === 'UNKNOWN_CAPABILITY')
assert.match(engineIssue.message, /MPS manifest capabilities\.requires/, 'engine capability error says where it belongs')

// Governed Record Media v1 (pending): the coarse module capability stays
// records, and the media ids belong to the MPS frontend artifact, not the
// module manifest or MPS capabilities.requires. Versioned and unversioned
// spellings are both rejected, and the hint says so.
for (const id of ['media.recordImage@1', 'media.playback@1', 'media.recordImage', 'media.playback']) {
  const mediaCapability = structuredClone(vaultNotesManifestFixture)
  mediaCapability.capabilities.push({id, required: true, reason: 'Play record media'})
  const result = validateModulaModuleManifest(mediaCapability)
  assert.equal(result.valid, false, `${id} in the module manifest is invalid`)
  const issue = result.issues.find(issue => issue.code === 'UNKNOWN_CAPABILITY')
  assert.ok(issue, `${id} is rejected with UNKNOWN_CAPABILITY`)
  assert.match(issue.message, /coarse \(records\)/, `${id} hint keeps the coarse capability records`)
  assert.match(issue.message, /MPS frontend artifact/, `${id} hint names the MPS frontend artifact`)
  assert.doesNotMatch(issue.message, /capabilities\.requires/, `${id} hint does not send authors to capabilities.requires`)
}

// The schema carries the same surface rule the validator does; resolving the
// reference against declared views is the validator's half.
const schema21 = JSON.parse(readFileSync(new URL('../schemas/module-manifest-2.1.schema.json', import.meta.url), 'utf8'))
assert.deepEqual(
  schema21.$defs.contribution.allOf,
  [{if: {properties: {kind: {enum: ['panel', 'navigation.tab']}}, required: ['kind']}, then: {required: ['viewId']}}],
  'schema requires viewId for panel and navigation.tab',
)

console.log('module-standard security tests passed')
