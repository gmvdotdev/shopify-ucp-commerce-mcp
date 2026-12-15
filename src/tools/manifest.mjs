import { z } from 'zod/v4';
import { endpoint, parseJson, present, record, requireInput, secureUrl } from '../lib/common.mjs';

const required = [
  'search_shop_catalog',
  'search_shop_policies_and_faqs',
  'get_product_details',
  'update_cart',
  'get_cart',
];
const policyKeys = ['shipping', 'returns', 'privacy', 'terms'];
const path = '/api/ucp/mcp';

function declarations(value) {
  if (value === undefined) return [];
  if (record(value)) return Object.keys(value).filter((key) => value[key] !== false && value[key] !== null);
  requireInput(Array.isArray(value), 'Expected an array or map of capabilities.');
  return value.map((item) => {
    const name = record(item) ? item.name : item;
    requireInput(present(name), 'Each declared capability needs a name.');
    return name;
  });
}

function run({ manifest, discoveryUrl }) {
  const doc = typeof manifest === 'string' ? parseJson(manifest) : manifest;
  requireInput(record(doc), 'Expected a UCP manifest object.');
  const ucp = doc.ucp === undefined ? doc : doc.ucp;
  requireInput(record(ucp), 'ucp must be an object.');
  requireInput(
    ucp.services === undefined || record(ucp.services) || Array.isArray(ucp.services),
    'ucp.services must be a map or array of service declarations.',
  );
  requireInput(doc.policies === undefined || record(doc.policies), 'policies must be a map of policy URLs.');
  const services = Object.values(ucp.services ?? {}).flat();
  const endpoints = [doc.mcpEndpoint, ucp.mcpEndpoint, ucp.mcp?.endpoint];
  const capabilities = new Set([...declarations(ucp.capabilities), ...declarations(doc.tools)]);
  for (const service of services) {
    requireInput(record(service), 'Each UCP service must be an object.');
    if (service.transport === 'mcp') {
      endpoints.push(service.endpoint);
      for (const name of declarations(service.tools)) capabilities.add(name);
    }
    if (service.mcp !== undefined) {
      requireInput(record(service.mcp), 'Expected an MCP service object.');
      endpoints.push(service.mcp.endpoint);
      for (const name of declarations(service.mcp.tools)) capabilities.add(name);
    }
  }
  requireInput(
    endpoints.every((v) => v === undefined || typeof v === 'string'),
    'MCP endpoints must be strings.',
  );
  const urls = [...new Set(endpoints.filter(present))];
  const discovery = endpoint(discoveryUrl ?? doc.discoveryUrl, '/.well-known/ucp');
  const issues = [];
  function issue(category, code, penalty, remediation) {
    issues.push({ category, code, penalty, remediation });
  }
  if (!discovery)
    issue(
      'discovery',
      'DISCOVERY_URL',
      15,
      'Serve the profile over HTTPS at /.well-known/ucp and supply discoveryUrl.',
    );
  const version = ucp.version;
  if (
    typeof version !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(version) ||
    !Number.isFinite(Date.parse(version)) ||
    new Date(version).toISOString().slice(0, 10) !== version
  ) {
    issue('protocol', 'VERSION_DATE', 10, 'Declare ucp.version as a valid YYYY-MM-DD protocol date.');
  }
  const migrationRequired = urls.some((value) => {
    try {
      return new URL(value, 'https://example.invalid').pathname === '/api/mcp';
    } catch {
      return false;
    }
  });
  if (migrationRequired)
    issue('migration', 'LEGACY_MCP', 10, 'Replace /api/mcp with /api/ucp/mcp in every MCP declaration.');
  if (urls.some((value) => !secureUrl(value)))
    issue('transport', 'MCP_HTTPS', 10, 'Use absolute HTTPS MCP URLs without credentials.');
  const current = urls.some((value) => {
    const url = endpoint(value, path);
    return url && (!discovery || discovery.origin === url.origin);
  });
  if (!current)
    issue(
      'transport',
      'MCP_ENDPOINT',
      30,
      'Declare the storefront HTTPS endpoint /api/ucp/mcp on the discovery origin.',
    );
  const missingCapabilities = required.filter((name) => !capabilities.has(name));
  for (const name of missingCapabilities)
    issue(
      'capability',
      'MISSING_' + name,
      5,
      'Expose and declare ' + name + ' in the supplied tool inventory.',
    );
  for (const key of policyKeys) {
    if (!secureUrl(doc.policies?.[key]))
      issue('policy', 'POLICY_' + key, 5, 'Supply the public HTTPS policies.' + key + ' URL.');
  }
  const readinessScore = Math.max(0, 100 - issues.reduce((sum, i) => sum + i.penalty, 0));
  return { readinessScore, migrationRequired, currentEndpointDeclared: current, missingCapabilities, issues };
}

export default {
  name: 'lint_shopify_ucp_manifest',
  title: 'Lint Shopify UCP discovery and MCP migration',
  description:
    'Check a supplied profile, MCP inventory and policy URLs offline. Reports migration, readinessScore and fixes. Does not probe the store.',
  schema: z.strictObject({
    discoveryUrl: z
      .string()
      .optional()
      .describe('Observed HTTPS /.well-known/ucp URL, unless included in manifest.'),
    manifest: z
      .union([z.string(), z.record(z.string(), z.unknown())])
      .describe(
        'JSON object or text with version, mcpEndpoint, capabilities or tools and policies {shipping,returns,privacy,terms}. Also accepts ucp.version and ucp.services.',
      ),
  }),
  run,
};
