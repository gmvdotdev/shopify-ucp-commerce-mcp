import test from 'node:test';
import assert from 'node:assert/strict';
import { sample, call, invalid, manifest, checkout, readiness } from './helpers.mjs';

const profile = sample(manifest).manifest;
const lint = (changes) => call(manifest, { manifest: { ...profile, ...changes } });

test('current MCP on discovery origin passes without migration', () => {
  assert.equal(lint({}).readinessScore, 100);
  assert.deepEqual(lint({}).issues, []);
});

test('legacy and current declarations coexist during migration', () => {
  const result = lint({ mcp: { endpoint: 'https://shop.example/api/mcp' } });
  assert.equal(result.currentEndpointDeclared, true);
  assert.equal(result.migrationRequired, true);
  assert.equal(result.issues[0].category, 'migration');
});

test('legacy endpoint is never counted as current', () => {
  const result = lint({ mcpEndpoint: '/api/mcp' });
  assert.equal(result.migrationRequired, true);
  assert.equal(result.currentEndpointDeclared, false);
  assert.ok(result.issues.some((i) => i.code === 'MCP_HTTPS'));
});

test('lookalike domains, insecure and noncanonical paths fail', () => {
  for (const mcpEndpoint of [
    'https://other.example/api/ucp/mcp',
    'http://shop.example/api/ucp/mcp',
    profile.mcpEndpoint + '/v1',
    profile.mcpEndpoint + '?test',
  ]) {
    assert.equal(lint({ mcpEndpoint }).currentEndpointDeclared, false);
  }
  assert.equal(lint({ discoveryUrl: 'https://shop.example/ucp' }).issues[0].category, 'discovery');
});

test('check calendar validity, absent tools and merchant policy keys separately', () => {
  const result = lint({
    version: '2026-02-29',
    capabilities: { update_cart: false, get_cart: {} },
    policies: { shipping: 'http://shop.example' },
  });
  assert.equal(result.missingCapabilities.length, 4);
  assert.equal(result.issues.filter((i) => i.category === 'policy').length, 4);
  assert.equal(result.issues[0].code, 'VERSION_DATE');
  assert.ok(result.issues.every((i) => i.remediation.length));
});

test('nested service transport with inventory and raw JSON input', () => {
  const { mcpEndpoint, capabilities, version, ...doc } = profile;
  doc.ucp = { version, services: { 'dev.ucp.shopping': [{ transport: 'mcp', endpoint: mcpEndpoint }] } };
  doc.tools = capabilities.map((name) => ({ name }));
  assert.equal(call(manifest, { manifest: JSON.stringify(doc) }).readinessScore, 100);
});

test('malformed profile types cannot pass as empty profiles', () => {
  for (const value of ['[]', '{', 42, { capabilities: [null] }]) invalid(manifest, { manifest: value });
});

const audit = (changes) =>
  call(checkout, { ...sample(checkout), shippingBeforeLogin: true, discountCodeVisible: true, ...changes });
test('any express wallet suffices and explicit final sale is visible', () => {
  for (const key of ['shopPay', 'applePay', 'otherExpressWallet']) {
    assert.equal(audit({ shopPay: false, [key]: true, returnWindowDays: 0 }).frictionScore, 0);
  }
});

test('maximum friction is bounded with descending actionable blockers', () => {
  const result = audit({
    guestCheckout: false,
    shopPay: false,
    shippingBeforeLogin: false,
    taxBeforeLogin: false,
    returnWindowDays: null,
    stockVisible: false,
    cartCurrency: 'EUR',
    marketConsistent: false,
    variantUrl: null,
    discountCodeVisible: false,
  });
  assert.equal(result.frictionScore, 100);
  assert.equal(result.blockers.length, 10);
  assert.equal(result.blockers[0].code, 'LOGIN_REQUIRED');
  assert.ok(result.blockers.every((b, i, all) => b.fix && (!i || b.points <= all[i - 1].points)));
});

test('variant links need a single positive variant on a product page', () => {
  for (const suffix of [
    '/collections/a?variant=4',
    '/products/b',
    '/products/b?variant=0',
    '/products/b?variant=1&variant=2',
  ]) {
    assert.equal(audit({ variantUrl: 'https://shop.example' + suffix }).blockers[0].code, 'VARIANT_LINK');
  }
});

test('invalid days, currency codes and boolean coercion are rejected', () => {
  for (const changes of [
    { returnWindowDays: -1 },
    { returnWindowDays: 0.5 },
    { cartCurrency: 'ZZZ' },
    { guestCheckout: 'yes' },
  ]) {
    invalid(checkout, { ...sample(checkout), ...changes });
  }
});

test('pillars invert friction and gains add up to exactly 100', () => {
  for (const level of [0, 1, 30, 59.9, 80, 93, 100]) {
    const result = call(readiness, {
      ucpScore: level,
      schemaCoverage: level,
      crawlerAccess: level,
      llmsTxtPresent: level === 100,
      frictionScore: 100 - level,
    });
    assert.equal(result.pillars.length, 5);
    assert.equal(result.score + result.roadmap.reduce((n, r) => n + r.estimatedGain, 0), 100);
    assert.ok(result.roadmap.every((r, i, a) => !i || r.estimatedGain <= a[i - 1].estimatedGain));
    if (level === 100) assert.deepEqual([result.score, result.grade, result.roadmap], [100, 'A', []]);
    if (level === 0) assert.deepEqual([result.score, result.grade], [0, 'F']);
  }
});

test('grade boundaries and P0 through P2 thresholds are stable', () => {
  const perfect = {
    ucpScore: 100,
    schemaCoverage: 100,
    crawlerAccess: 100,
    llmsTxtPresent: true,
    frictionScore: 0,
  };
  for (const [score, grade] of [
    [90, 'A'],
    [80, 'B'],
    [70, 'C'],
    [60, 'D'],
    [59, 'F'],
  ]) {
    const gap = 100 - score;
    const result = call(readiness, {
      ...perfect,
      frictionScore: Math.min(100, 4 * gap),
      ucpScore: 100 - 4 * Math.max(0, gap - 25),
    });
    assert.deepEqual([result.score, result.grade], [score, grade]);
  }
  const result = call(readiness, { ...perfect, llmsTxtPresent: false, ucpScore: 80, frictionScore: 4 });
  assert.deepEqual(
    result.roadmap.map((r) => r.priority),
    ['P0', 'P1', 'P2'],
  );
});

test('reject out of range and nonnumeric metrics', () => {
  for (const n of [-1, 101, '50', null]) invalid(readiness, { ...sample(readiness), crawlerAccess: n });
});

test('malformed service and policy shapes return domain errors', () => {
  for (const manifestValue of [
    { ucp: null },
    { services: 'mcp' },
    { services: [null] },
    { policies: [] },
    { mcpEndpoint: 42 },
  ]) {
    invalid(manifest, { manifest: manifestValue });
  }
});
