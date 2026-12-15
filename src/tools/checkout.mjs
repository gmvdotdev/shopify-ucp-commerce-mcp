import { z } from 'zod/v4';
import { currency, secureUrl } from '../lib/common.mjs';

const money = z.string().refine(currency, 'Expected an uppercase ISO 4217 currency.');
const schema = z.strictObject({
  guestCheckout: z.boolean().describe('Can a shopper pay without creating an account?'),
  shopPay: z.boolean().describe('Shop Pay available in this market.'),
  applePay: z.boolean().describe('Apple Pay available in this market.'),
  otherExpressWallet: z.boolean().optional().describe('Another working express wallet.'),
  shippingBeforeLogin: z.boolean().describe('Shipping estimate available before login.'),
  taxBeforeLogin: z.boolean().describe('Tax estimate or inclusive tax shown before login.'),
  returnWindowDays: z
    .number()
    .int()
    .min(0)
    .max(3650)
    .nullable()
    .describe('Visible return window in days, 0 for explicit final sale, null if unclear.'),
  stockVisible: z.boolean().describe('Stock status shown for the selected variant.'),
  productCurrency: money.describe('Product ISO 4217 currency.'),
  cartCurrency: money.describe('Cart ISO 4217 currency.'),
  checkoutCurrency: money.describe('Checkout ISO 4217 currency.'),
  marketConsistent: z.boolean().describe('Market persists from product through payment.'),
  variantUrl: z.string().max(4096).nullable().describe('Observed Shopify product deep link or null.'),
  discountCodeVisible: z.boolean().describe('Discount entry or auto-applied discount shown.'),
});

function run(input) {
  const blockers = [];
  function check(ok, code, points, fix) {
    if (!ok) blockers.push({ code, points, fix, priority: points >= 15 ? 'P0' : points >= 8 ? 'P1' : 'P2' });
  }
  const url = secureUrl(input.variantUrl);
  const variant = url?.searchParams.getAll('variant') ?? [];
  check(
    input.guestCheckout,
    'LOGIN_REQUIRED',
    20,
    'Enable guest checkout and defer account creation until confirmation.',
  );
  check(
    input.shippingBeforeLogin,
    'SHIPPING_HIDDEN',
    15,
    'Show a postcode-based shipping estimate in the cart before sign-in.',
  );
  check(
    input.productCurrency === input.cartCurrency && input.cartCurrency === input.checkoutCurrency,
    'CURRENCY_SWITCH',
    15,
    'Persist the selected presentment currency from variant price through checkout.',
  );
  check(
    input.marketConsistent,
    'MARKET_SWITCH',
    10,
    'Carry the selected market into cart buyer identity and checkout.',
  );
  check(
    input.stockVisible,
    'STOCK_HIDDEN',
    10,
    'Render variant availability next to the add-to-cart control.',
  );
  check(
    input.shopPay || input.applePay || input.otherExpressWallet,
    'NO_WALLET',
    10,
    'Enable Shop Pay, Apple Pay or a supported express wallet for this market.',
  );
  check(
    input.taxBeforeLogin,
    'TAX_HIDDEN',
    8,
    'Display estimated tax or tax-inclusive totals before account entry.',
  );
  check(
    url &&
      /\/products\/[^/]+\/?$/.test(url.pathname) &&
      variant.length === 1 &&
      /^[1-9]\d*$/.test(variant[0]),
    'VARIANT_LINK',
    5,
    'Link to the HTTPS product page with one ?variant=<numeric ID> selection.',
  );
  check(
    input.returnWindowDays !== null,
    'RETURNS_UNCLEAR',
    4,
    'Show the return deadline or explicit final-sale terms beside the cart subtotal.',
  );
  check(
    input.discountCodeVisible,
    'DISCOUNT_HIDDEN',
    3,
    'Expose code entry and applied discounts before payment.',
  );
  return { frictionScore: blockers.reduce((sum, b) => sum + b.points, 0), blockers };
}

export default {
  name: 'lint_agentic_checkout_friction',
  title: 'Rank agentic checkout blockers',
  description:
    'Audit observed product, cart and checkout facts for one market. Friction ranges from 0 (clear) to 100 (all checks fail).',
  schema,
  run,
};
