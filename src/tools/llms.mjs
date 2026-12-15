import { z } from 'zod/v4';
import { endpoint, requireInput, secureUrl } from '../lib/common.mjs';

const text = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}<>]/u.test(value), 'Use one line of plain text.');
const url = z
  .string()
  .refine((value) => secureUrl(value) !== null, 'Expected an absolute HTTPS URL without credentials.');
const links = z
  .array(z.strictObject({ name: text(100), url }))
  .max(20)
  .optional();
const schema = z.strictObject({
  storeName: text(100).describe('Verified merchant display name.'),
  canonicalDomain: url.describe('HTTPS storefront origin without path or query.'),
  summary: text(500).describe('One factual merchant-supplied summary line.'),
  verifiedEndpoint: url
    .optional()
    .describe('Only supply an independently verified same-origin /api/ucp/mcp URL.'),
  collections: links.describe('Up to 20 verified {name,url} collection links.'),
  products: links.describe('Up to 20 verified {name,url} hero product links.'),
  shippingUrl: url.optional().describe('Public shipping policy.'),
  returnsUrl: url.optional().describe('Public return policy.'),
  faqUrl: url.optional().describe('Public FAQ.'),
  supportEmail: z.string().max(254).email().optional().describe('Public merchant support email.'),
});

const escape = (value) => value.replace(/[\\[\]*_`#|~]/g, '\\$&');

function run(input) {
  const domain = endpoint(input.canonicalDomain, '/');
  requireInput(domain, 'canonicalDomain must be an HTTPS origin.');
  if (input.verifiedEndpoint) {
    requireInput(
      endpoint(input.verifiedEndpoint, '/api/ucp/mcp')?.origin === domain.origin,
      'verifiedEndpoint must use /api/ucp/mcp on the canonical origin.',
    );
  }
  const lines = ['# ' + escape(input.storeName), '', '> ' + escape(input.summary)];
  let linkCount = 0;
  function section(title, items = []) {
    const supplied = items.filter((item) => item.url);
    if (!supplied.length) return;
    lines.push('', '## ' + title);
    for (const { name, url } of supplied) {
      lines.push('- [' + escape(name) + '](<' + url + '>)');
      linkCount++;
    }
  }
  section('Storefront', [
    { name: input.storeName, url: input.canonicalDomain },
    { name: 'UCP MCP', url: input.verifiedEndpoint },
  ]);
  section('Collections', input.collections);
  section('Products', input.products);
  section('Policies and support', [
    { name: 'Shipping', url: input.shippingUrl },
    { name: 'Returns', url: input.returnsUrl },
    { name: 'FAQ', url: input.faqUrl },
    { name: 'Support', url: input.supportEmail && 'mailto:' + input.supportEmail },
  ]);
  const llmsTxt = lines.join('\n') + '\n';
  const estimatedTokens = Math.ceil(Buffer.byteLength(llmsTxt) / 4);
  const tokenBudget = 1200;
  requireInput(
    estimatedTokens <= tokenBudget,
    'Reduce the supplied text or links to fit the 1200 estimated token budget.',
  );
  const checks = {
    singleHeading: lines.filter((line) => line.startsWith('# ')).length === 1,
    summaryBlock: lines[2].startsWith('> '),
    withinBudget: estimatedTokens <= tokenBudget,
    endpointIncluded: Boolean(input.verifiedEndpoint),
  };
  return { llmsTxt, metadata: { linkCount, estimatedTokens, tokenBudget, checks } };
}

export default {
  name: 'generate_storefront_llms_txt',
  title: 'Generate storefront llms.txt from verified facts',
  description:
    'Generate Markdown using supplied facts only. Omits missing links and checks HTTPS, document structure and a 1200 estimated token budget.',
  schema,
  run,
};
