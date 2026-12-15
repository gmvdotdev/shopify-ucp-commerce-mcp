import { z } from 'zod/v4';
import { currency, present, record, requireInput } from '../lib/common.mjs';
import { documents } from '../lib/jsonld.mjs';

const base = 'https://schema.org/';
const availability = new Set(
  [
    'InStock',
    'OutOfStock',
    'SoldOut',
    'LimitedAvailability',
    'PreOrder',
    'PreSale',
    'BackOrder',
    'Discontinued',
    'InStoreOnly',
    'OnlineOnly',
    'Reserved',
    'MadeToOrder',
  ].map((s) => base + s),
);
const policies = new Set(
  [
    'MerchantReturnFiniteReturnWindow',
    'MerchantReturnUnlimitedWindow',
    'MerchantReturnNotPermitted',
    'MerchantReturnUnspecified',
  ].map((s) => base + s),
);
const templates = {
  Product: {
    name: null,
    sku: null,
    offers: { '@type': 'Offer', price: null, priceCurrency: null, availability: null },
  },
  Offer: { price: null, priceCurrency: null, availability: null },
  MerchantReturnPolicy: { applicableCountry: null, returnPolicyCategory: null, merchantReturnDays: null },
  OfferShippingDetails: {
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: null },
    shippingRate: { '@type': 'MonetaryAmount', value: null, currency: null },
  },
  AggregateRating: { ratingValue: null, ratingCount: null },
};

const list = (value) => (Array.isArray(value) ? value : [value]);
function decimal(value) {
  return (
    (typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))) &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0
  );
}
const integer = (value) => decimal(value) && Number.isSafeInteger(Number(value));
const country = (value) => typeof value === 'string' && /^[A-Z]{2}$/.test(value);
const gtin = (value) => typeof value === 'string' && /^(?:\d{8}|\d{12,14})$/.test(value);

function run({ source }) {
  const docs = documents(source);
  const nodes = [];
  const ids = new Map();
  const candidates = new Map();
  const types = new Map();
  const counts = {
    Product: 0,
    ProductGroup: 0,
    Offer: 0,
    MerchantReturnPolicy: 0,
    OfferShippingDetails: 0,
    AggregateRating: 0,
  };
  function collect(value) {
    if (Array.isArray(value)) return value.forEach(collect);
    if (!record(value)) return;
    const names = new Set(
      list(value['@type'])
        .filter(present)
        .map((s) => (s.startsWith(base) ? s.slice(base.length) : s)),
    );
    types.set(value, names);
    if (names.size && present(value['@id'])) ids.set(value['@id'], value);
    for (const name of names) {
      if (!Object.hasOwn(counts, name)) continue;
      const id = value['@id'];
      if (present(id) && id.length <= 2048) candidates.set(name, id);
      const target = name + '[' + counts[name]++ + ']';
      nodes.push({ name, target, value });
      requireInput(nodes.length <= 2000, 'Limit the sample to 2000 commerce nodes.');
    }
    for (const key of Object.keys(value)) if (key !== '@context') collect(value[key]);
  }
  collect(docs);
  const resolve = (item) => ids.get(item?.['@id']) ?? item;
  const typed = (item, name) => types.get(resolve(item))?.has(name);
  const issues = [];
  const patches = [];
  let checks = 0;
  let failed = 0;
  function check(ok, target, field, remediation, patchType) {
    checks++;
    if (ok) return;
    failed++;
    if (issues.length < 100) issues.push({ target, field, remediation });
    if (patchType && patches.length < 25) {
      // Suggest a reference only when a single candidate exists. Do not
      // manufacture a relationship between multiple offers or variants.
      const id = counts[patchType] === 1 && candidates.get(patchType);
      const node = id ? { '@id': id } : { '@type': patchType, ...templates[patchType] };
      const fragment = field === 'root' ? { '@context': 'https://schema.org', ...node } : { [field]: node };
      patches.push({ target, field, jsonLd: JSON.stringify(fragment, null, 2).replaceAll('<', '\\u003c') });
    }
  }
  check(
    counts.Product || counts.ProductGroup,
    'document',
    'root',
    'Add Product or ProductGroup markup.',
    'Product',
  );
  for (const { name, target, value: v } of nodes) {
    const test = (ok, field, fix, patch) => check(ok, target, field, fix, patch);
    function relation(field, type) {
      const items = list(v[field]);
      test(
        items.length && items.every((item) => typed(item, type)),
        field,
        'Link a typed ' + type + ' node.',
        type,
      );
    }
    if (name === 'Product' || name === 'ProductGroup') {
      test(present(v.name), 'name', 'Provide the visible product name.');
      if (v.aggregateRating !== undefined) relation('aggregateRating', 'AggregateRating');
    }
    if (name === 'ProductGroup') {
      test(present(v.productGroupID), 'productGroupID', 'Supply the stable parent product ID.');
      test(list(v.variesBy).some(present), 'variesBy', 'Identify variant dimensions such as size or color.');
      relation('hasVariant', 'Product');
    }
    if (name === 'Product') {
      test(
        present(v.sku) || ['gtin', 'gtin8', 'gtin12', 'gtin13', 'gtin14'].some((key) => gtin(v[key])),
        'identifier',
        'Provide a SKU or an 8, 12, 13 or 14 digit GTIN string.',
      );
      relation('offers', 'Offer');
    }
    if (name === 'Offer') {
      test(decimal(v.price), 'price', 'Provide the nonnegative displayed price.');
      test(currency(v.priceCurrency), 'priceCurrency', 'Use an uppercase ISO 4217 currency.');
      test(
        availability.has(v.availability),
        'availability',
        'Use a full Schema.org availability URL matching stock.',
      );
      relation('hasMerchantReturnPolicy', 'MerchantReturnPolicy');
      relation('shippingDetails', 'OfferShippingDetails');
    }
    if (name === 'MerchantReturnPolicy') {
      test(
        list(v.applicableCountry).some(country),
        'applicableCountry',
        'Provide a two-letter country code.',
      );
      test(
        policies.has(v.returnPolicyCategory),
        'returnPolicyCategory',
        'Use a full Schema.org return policy category URL.',
      );
      if (v.returnPolicyCategory === base + 'MerchantReturnFiniteReturnWindow') {
        test(
          integer(v.merchantReturnDays) && Number(v.merchantReturnDays) > 0,
          'merchantReturnDays',
          'Supply a positive whole-day return window.',
        );
      }
    }
    if (name === 'OfferShippingDetails') {
      test(
        list(v.shippingDestination).some((d) => country(resolve(d)?.addressCountry)),
        'shippingDestination',
        'Specify the destination addressCountry.',
      );
      const rate = resolve(v.shippingRate);
      test(
        typed(rate, 'MonetaryAmount') && decimal(rate?.value),
        'shippingRate.value',
        'Use MonetaryAmount with a nonnegative number or decimal string.',
      );
      test(currency(rate?.currency), 'shippingRate.currency', 'Supply an ISO 4217 shipping currency.');
    }
    if (name === 'AggregateRating') {
      const worst = v.worstRating === undefined ? 1 : v.worstRating;
      const best = v.bestRating === undefined ? 5 : v.bestRating;
      test(
        [v.ratingValue, worst, best].every(decimal) &&
          Number(worst) < Number(best) &&
          Number(worst) <= Number(v.ratingValue) &&
          Number(v.ratingValue) <= Number(best),
        'ratingValue',
        'Report a verified rating within the declared scale (default 1–5).',
      );
      const totals = [v.ratingCount, v.reviewCount].filter((n) => n !== undefined);
      test(
        totals.length &&
          totals.every((n) => integer(n) && Number(n) > 0) &&
          !(Number(v.reviewCount) > Number(v.ratingCount)),
        'ratingCount',
        'Use positive verified counts. Reviews cannot exceed total ratings.',
      );
    }
  }
  return {
    valid: failed === 0,
    schemaCoverage: Math.round((100 * (checks - failed)) / checks),
    counts,
    checks,
    failed,
    issues,
    patches,
    patchInstructions:
      'Confirm suggested @id relationships, merge at the indicated target and replace nulls with verified facts before publishing.',
  };
}

export default {
  name: 'validate_commerce_schema_jsonld',
  title: 'Validate product and offer JSON-LD',
  description:
    'Audit Product, ProductGroup, Offer, MerchantReturnPolicy, OfferShippingDetails and AggregateRating. Includes coverage, findings and JSON-LD patch templates.',
  schema: z.strictObject({
    source: z
      .string()
      .describe('Raw JSON-LD text or HTML containing application/ld+json scripts, up to 2 MiB.'),
  }),
  run,
};
