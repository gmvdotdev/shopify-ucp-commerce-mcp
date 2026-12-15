import test from 'node:test';
import assert from 'node:assert/strict';
import { call, invalid, robots, llms } from './helpers.mjs';

const audit = (robotsTxt) => call(robots, { robotsTxt });
const google = (rules) => audit('User-agent: *\n' + rules).permissions.Googlebot;

test('empty robots permits 48 pairs and warns about sitemap', () => {
  const result = audit('');
  assert.equal(result.allowed, 48);
  assert.equal(result.crawlerAccess, 100);
  assert.deepEqual(Object.keys(result.permissions), [
    'OAI-SearchBot',
    'ChatGPT-User',
    'ClaudeBot',
    'Claude-SearchBot',
    'PerplexityBot',
    'Google-Extended',
    'Googlebot',
    'Amazonbot',
  ]);
  assert.match(result.warnings[0], /Sitemap/);
});

test('combine all specific groups, skip wildcard and unrelated bots', () => {
  const { permissions } = audit(
    'User-agent: *\nDisallow: /\nUser-agent: Googlebot\nUser-agent: ClaudeBot\nDisallow: /products/\nUser-Agent: GOOGLEBOT\nDisallow: /collections/\nUser-agent: Else\nDisallow: /policies/',
  );
  assert.equal(permissions.Googlebot['/products/'], false);
  assert.equal(permissions.Googlebot['/collections/'], false);
  assert.equal(permissions.Googlebot['/policies/'], true);
  assert.equal(permissions.ClaudeBot['/collections/'], true);
  assert.equal(permissions.Amazonbot['/'], false);
});

test('longest path wins and Allow breaks ties regardless of order', () => {
  for (const rules of [
    ['Disallow: /', 'Allow: /products/', 'Disallow: /products/'],
    ['Disallow: /products/', 'Allow: /products/', 'Disallow: /'],
  ]) {
    const result = audit('User-agent: *\n' + rules.join('\n'));
    assert.equal(result.permissions.Googlebot['/products/'], true);
    assert.equal(result.permissions.Googlebot['/collections/'], false);
    assert.ok(result.warnings.some((w) => w.includes('conflicting')));
  }
});

test('path case, anchors, wildcards, percent escapes and comments', () => {
  const rules = google(
    'Disallow: /$\rDisallow: /%70roducts/ # catalog\nDisallow: /api/*/mcp$\nDisallow: /Collections/\nDisallow: /policies%2F\nDisallow:',
  );
  assert.equal(rules['/'], false);
  assert.equal(rules['/products/'], false);
  assert.equal(rules['/api/ucp/mcp'], false);
  assert.equal(rules['/collections/'], true);
  assert.equal(rules['/policies/'], true);
});

test('empty Disallow in a named group overrides wildcard restrictions', () => {
  const result = audit('User-agent: *\nDisallow: /\nUser-agent: Amazonbot\nDisallow:');
  assert.equal(result.allowed, 6);
});

test('sitemaps are deduplicated across groups, invalid URLs warned', () => {
  const result = audit(
    'Sitemap: https://shop.example/sitemap.xml\nSITEMAP: https://shop.example/sitemap.xml\nSitemap: /bad',
  );
  assert.deepEqual(result.sitemaps, ['https://shop.example/sitemap.xml']);
  assert.equal(result.warnings.length, 1);
});

test('adversarial repeated glob stars do not backtrack', () => {
  const row = google('Disallow: /' + '*'.repeat(100000) + 'mcp$');
  assert.equal(row['/api/ucp/mcp'], false);
  assert.equal(row['/products/'], true);
});

const facts = { storeName: 'Carry', canonicalDomain: 'https://shop.example', summary: 'Canvas bags.' };
test('minimal llms.txt makes no extra claims and invents no links', () => {
  const result = call(llms, facts);
  assert.equal(
    result.llmsTxt,
    '# Carry\n\n> Canvas bags.\n\n## Storefront\n- [Carry](<https://shop.example>)\n',
  );
  assert.equal(result.metadata.linkCount, 1);
  assert.equal(result.metadata.checks.endpointIncluded, false);
});

test('render only supplied sections, escape links and preserve URL details', () => {
  const url = facts.canonicalDomain + '/collections/bags?type=(old)';
  const result = call(llms, {
    ...facts,
    collections: [{ name: '[Bags]', url }],
    supportEmail: 'team@shop.example',
    faqUrl: facts.canonicalDomain + '/faq',
  });
  assert.equal(result.metadata.linkCount, 4);
  assert.ok(result.llmsTxt.includes('\\[Bags\\]'));
  assert.ok(result.llmsTxt.includes(url));
  assert.ok(result.llmsTxt.includes('mailto:team@shop.example'));
  assert.doesNotMatch(result.llmsTxt, /Shipping|Returns|Products/);
});

test('reject unverified origins, insecure URLs, credentials and legacy endpoints', () => {
  for (const verifiedEndpoint of [
    'https://else.example/api/ucp/mcp',
    'https://shop.example/api/mcp',
    'http://shop.example/api/ucp/mcp',
    'https://a@shop.example/api/ucp/mcp',
  ])
    invalid(llms, { ...facts, verifiedEndpoint });
  for (const shippingUrl of [
    'http://shop.example',
    'javascript:void(0)',
    '/shipping',
    'https://shop.example/a>',
  ])
    invalid(llms, { ...facts, shippingUrl });
});

test('reject line and markup injection, invalid support and budget overflow', () => {
  for (const extra of [
    { summary: 'Text\n# Claim' },
    { storeName: '<img>' },
    { supportEmail: 'invalid' },
    { products: Array(10).fill({ name: 'Bag', url: facts.canonicalDomain + '/' + 'a'.repeat(550) }) },
  ])
    invalid(llms, { ...facts, ...extra });
});
