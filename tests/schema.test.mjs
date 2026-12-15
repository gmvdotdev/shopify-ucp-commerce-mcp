import test from 'node:test';
import assert from 'node:assert/strict';
import { call, invalid, sample, schema } from './helpers.mjs';

const group = () => JSON.parse(sample(schema).source.split('>')[1].split('<')[0]);
const product = () => group().hasVariant[0];
const validate = (value) => call(schema, { source: JSON.stringify(value) });
const fields = (value) => validate(value).issues.map((i) => i.field);

test('HTML scanner respects quotes, comments, MIME parameters and multiple blocks', () => {
  const raw = JSON.stringify(product());
  const source = `<!--<script type="application/ld+json">bad</script>--><script data-type="application/ld+json">bad</script>
  <SCRIPT data-title=">" TYPE='Application/LD+JSON; charset=utf-8'>${raw}</SCRIPT>
  <script type=application/ld+json>${raw}</script>`;
  const result = call(schema, { source });
  assert.equal(result.counts.Product, 2);
  assert.equal(result.schemaCoverage, 100);
});

test('missing nodes yield parseable patches without invented merchant details', () => {
  const result = call(schema, { source: '<html></html>' });
  assert.equal(result.schemaCoverage, 0);
  const root = JSON.parse(result.patches[0].jsonLd);
  assert.equal(root['@type'], 'Product');
  assert.equal(root.offers.price, null);
  const p = product();
  delete p.offers.shippingDetails;
  delete p.offers.hasMerchantReturnPolicy;
  const { patches } = validate(p);
  assert.equal(patches.length, 2);
  assert.equal(JSON.parse(patches[1].jsonLd).shippingDetails.shippingRate.value, null);
});

test('flat @graph references resolve without following cycles', () => {
  const p = product();
  const offer = { ...p.offers, '@id': '#offer', itemOffered: { '@id': '#prod' } };
  p['@id'] = '#prod';
  p.offers = { '@id': '#offer' };
  assert.equal(validate({ '@graph': [p, offer] }).valid, true);
  assert.deepEqual(fields(p), ['offers']);
});

test('untyped or mismatched variant relations are actionable', () => {
  const g = group();
  g.hasVariant = [{ '@type': 'Thing' }];
  delete g.variesBy;
  delete g.productGroupID;
  assert.deepEqual(fields(g), ['productGroupID', 'variesBy', 'hasVariant']);
});

test('shipping rate accepts numeric zero and decimal strings', () => {
  const p = product();
  for (const value of [0, '0', '0.00', 7.25, '10.50']) {
    p.offers.shippingDetails.shippingRate.value = value;
    assert.equal(validate(p).valid, true);
  }
});

test('reject negative, non-finite, missing or ambiguous monetary values', () => {
  const p = product();
  for (const value of [-1, '-0.5', null, '4,50', '', true, '1e2', '9'.repeat(512)]) {
    p.offers.shippingDetails.shippingRate.value = value;
    assert.deepEqual(fields(p), ['shippingRate.value']);
  }
});

test('require currency membership and canonical stock status URLs', () => {
  const p = product();
  p.offers.priceCurrency = 'ZZZ';
  p.offers.availability = 'InStock';
  p.offers.shippingDetails.shippingRate.currency = 'usd';
  assert.deepEqual(fields(p), ['priceCurrency', 'availability', 'shippingRate.currency']);
});

test('GTIN can substitute for SKU', () => {
  const p = product();
  delete p.sku;
  assert.deepEqual(fields(p), ['identifier']);
  p.gtin13 = '4006381333931';
  assert.equal(validate(p).valid, true);
});

test('finite return windows need days, unlimited policies do not', () => {
  const p = product();
  const policy = p.offers.hasMerchantReturnPolicy;
  delete policy.merchantReturnDays;
  assert.deepEqual(fields(p), ['merchantReturnDays']);
  policy.returnPolicyCategory = 'https://schema.org/MerchantReturnUnlimitedWindow';
  assert.deepEqual(fields(p), []);
});

test('ratings must be within scale with credible counts, ratings are optional', () => {
  const p = product();
  Object.assign(p.aggregateRating, { ratingValue: 8, reviewCount: 102 });
  assert.deepEqual(fields(p), ['ratingValue', 'ratingCount']);
  Object.assign(p.aggregateRating, { bestRating: 10, reviewCount: 0 });
  assert.deepEqual(fields(p), ['ratingCount']);
  delete p.aggregateRating;
  assert.deepEqual(fields(p), []);
});

test('malformed scripts, scalar JSON and unclosed raw text yield structured errors', () => {
  for (const source of [
    'null',
    '42',
    'not JSON',
    '<script type="application/ld+json">{',
    '<script type="application/ld+json">bad</script>',
  ])
    invalid(schema, { source });
});

test('long unmatched attributes and repeated script openers terminate', () => {
  for (const source of ['<script data-x="' + '<'.repeat(200000), '<script>'.repeat(30000)]) {
    assert.equal(call(schema, { source }).valid, false);
  }
});

test('a unique detached offer yields a pasteable local reference patch', () => {
  const p = product();
  const offer = { ...p.offers, '@id': '#offer' };
  delete p.offers;
  const patch = validate([p, offer]).patches[0];
  const fragment = JSON.parse(patch.jsonLd);
  assert.deepEqual(fragment, { offers: { '@id': '#offer' } });
  assert.equal(validate([{ ...p, ...fragment }, offer]).valid, true);
  const ambiguous = validate([p, offer, { ...offer, '@id': '#second' }]);
  assert.equal(JSON.parse(ambiguous.patches[0].jsonLd).offers['@type'], 'Offer');
});

test('suggested IDs cannot terminate an inline script', () => {
  const p = product();
  const offer = { ...p.offers, '@id': '</script>' };
  delete p.offers;
  const { jsonLd } = validate([p, offer]).patches[0];
  assert.ok(!jsonLd.includes('<'));
  assert.equal(JSON.parse(jsonLd).offers['@id'], '</script>');
});
