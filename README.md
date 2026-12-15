# GMV Shopify UCP & Agentic Commerce MCP

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-gmvdotdev-shopify-ucp-commerce-mcp-71d03407/badge.svg)](https://www.tensorblock.co/mcp/servers/github-gmvdotdev-shopify-ucp-commerce-mcp-71d03407)

Six deterministic, read-only MCP tools for Shopify storefront teams. $0, MIT, Node.js 20+, stdio. Supply exported facts, markup and text. The server runs in memory without credentials, network requests, telemetry, browser access or store mutations.

[GMV tool page](https://gmv.dev/tools/gmv-shopify-ucp-commerce-mcp) · [Shopify storefront audit](https://gmv.dev/tools/shopify-mcp-storefront-audit) · [Repository](https://github.com/gmvdotdev/shopify-ucp-commerce-mcp)

## Local setup

From this package directory, install the lockfile once and check the CLI.

```sh
npm ci --ignore-scripts
node bin/shopify-ucp-commerce-mcp.mjs --version
node bin/shopify-ucp-commerce-mcp.mjs --help
npm test
```

With a populated npm cache use `npm ci --offline --ignore-scripts`. Dependencies are needed only at setup. For client configuration replace the absolute example path below with the installed binary path. Launch with no flags for newline-delimited MCP on stdio. Only protocol messages go to stdout in server mode.

### Claude Code

```sh
claude mcp add --transport stdio gmv-commerce -- node /absolute/path/bin/shopify-ucp-commerce-mcp.mjs
```

### Codex

```sh
codex mcp add gmv-commerce -- node /absolute/path/bin/shopify-ucp-commerce-mcp.mjs
```

### Cursor, Claude Desktop and Windsurf

Merge this entry into Cursor's `.cursor/mcp.json`, Claude Desktop's `claude_desktop_config.json` or Windsurf's MCP config. Restart the client. Use an absolute Node path if the client has a restricted PATH.

```json
{
  "mcpServers": {
    "gmv-commerce": {
      "command": "node",
      "args": ["/absolute/path/bin/shopify-ucp-commerce-mcp.mjs"]
    }
  }
}
```

For VS Code use `.vscode/mcp.json` with a top-level `servers` key and `"type": "stdio"` inside the entry.

### Docker

```sh
docker build -t gmv-shopify-ucp-commerce-mcp .
docker run --rm -i --network=none gmv-shopify-ucp-commerce-mcp
```

Runs as the unprivileged Node user. The build uses a pinned Node 22 Alpine base and lockfile. For an offline build, cache the base first and supply a local `.npm-cache.tar` containing only the lockfile's npm `_cacache/content-v2` blobs. BuildKit mounts this archive during installation. Never include credentials or commit the cache.

## Audit workflow

All arguments are JSON objects. See [evaluation cases](eval/cases.json) for complete example requests and expected values. Successful calls return the same data as JSON text in `content` and an object in `structuredContent`. Malformed input returns `isError: true` and `structuredContent.error`. Findings about the store are normal results. Keep inputs within 2 MiB of UTF-8 string values and 2 MiB of keys, 64 nesting levels and 100,000 values. Prototype-sensitive keys are rejected at any depth. Remove customer data before sharing samples with an MCP client.

### 1. lint_shopify_ucp_manifest

Supply `manifest` as an object or JSON string. Include observed metadata alongside the exported profile. Example arguments follow.

```json
{
  "discoveryUrl": "https://shop.example/.well-known/ucp",
  "manifest": {
    "version": "2026-01-11",
    "mcpEndpoint": "https://shop.example/api/ucp/mcp",
    "capabilities": ["search_shop_catalog", "search_shop_policies_and_faqs", "get_product_details", "update_cart", "get_cart"],
    "policies": {
      "shipping": "https://shop.example/policies/shipping",
      "returns": "https://shop.example/policies/returns",
      "privacy": "https://shop.example/policies/privacy",
      "terms": "https://shop.example/policies/terms"
    }
  }
}
```

Nested `ucp.version`, `ucp.capabilities`, and `ucp.services` entries with `mcp.endpoint` or `transport: "mcp"` and `endpoint` are supported. Supply a separate `manifest.tools` inventory of names or objects with a name when the profile only declares protocol capabilities. Policy URLs and inventory are GMV audit inputs. The linter checks declarations and the version date format. It cannot confirm endpoint health or protocol conformance.

`readinessScore` begins at 100 and bottoms out at 0. Missing discovery costs 15, missing same-origin MCP 30, insecure MCP 10, legacy `/api/mcp` 10, invalid date 10, and each absent tool or policy 5. Review `migrationRequired` and the categorized `issues` with penalties and remediation.

### 2. validate_commerce_schema_jsonld

Pass a raw JSON-LD string or storefront HTML in `source`. The scanner reads inline JSON-LD scripts, arrays, nested objects, local @id references and @graph. It checks Product or ProductGroup, variant identifiers, Offer price, currency and availability, MerchantReturnPolicy, OfferShippingDetails and supplied AggregateRating. A MonetaryAmount shipping value can be a number or a decimal string, including zero. Currency membership uses the runtime's ICU list. Rating checks use the declared scale or 1–5 and positive counts.

`schemaCoverage` is the rounded percentage of applicable checks passed. Targets are zero-based by type in document order. A single unambiguous typed node with an @id can be suggested as a link. Confirm that relationship before use. Merge the JSON in `patches[].jsonLd` into the indicated target and replace null placeholders with verified facts before publishing. No reviews are inferred. Output caps are 100 issues and 25 patches. Limit samples to 512 scripts and 2,000 commerce nodes. This is a storefront profile check with local references only. It does not expand remote contexts or execute page scripts.

### 3. audit_ai_crawler_robots

Pass `robotsTxt` as text. Read `permissions[bot][path]` for OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, PerplexityBot, Google-Extended, Googlebot and Amazonbot. The six test paths are `/`, `/products/`, `/collections/`, `/api/ucp/mcp`, `/policies/` and `/sitemap.xml`.

Specific case-insensitive agent groups merge and override the wildcard fallback. Path matching is case-sensitive, with percent normalization, wildcards, terminal anchors, longest matches and Allow on ties. An empty file permits all paths. Check `warnings` for competing rules and missing HTTPS sitemap declarations. `crawlerAccess` is the rounded percentage of allowed pairs. Treat it as a policy review aid. An intentional bot exclusion may be appropriate.

### 4. generate_storefront_llms_txt

```json
{
  "storeName": "Carry",
  "canonicalDomain": "https://shop.example",
  "summary": "Canvas bags.",
  "products": [{"name": "Carryall", "url": "https://shop.example/products/carryall"}]
}
```

The first three fields are required. Optional `collections` and `products` each accept up to 20 named HTTPS links. Include `shippingUrl`, `returnsUrl`, `faqUrl`, `supportEmail` and the same-origin `verifiedEndpoint` only when verified independently. Missing sections are omitted. Review `metadata.checks` and host the returned `llmsTxt` at `/llms.txt`. The budget is 1,200 estimated tokens using four UTF-8 bytes per token. Generating a file does not confirm it has been deployed.

### 5. lint_agentic_checkout_friction

Supply observations for one variant and market. For example, this cart hides shipping until login.

```json
{
  "guestCheckout": true, "shopPay": true, "applePay": false,
  "shippingBeforeLogin": false, "taxBeforeLogin": true,
  "returnWindowDays": 30, "stockVisible": true,
  "productCurrency": "USD", "cartCurrency": "USD", "checkoutCurrency": "USD",
  "marketConsistent": true, "variantUrl": "https://shop.example/products/carryall?variant=12",
  "discountCodeVisible": true
}
```

Use null for a missing variant link or unclear return window, 0 for stated final sale, and 1–3650 for a published day count. Set optional `otherExpressWallet` for another supported wallet. Ranked `blockers` include point costs and engineering fixes. Higher `frictionScore` means more risk. The example scores 15 out of 100.

### 6. score_agentic_commerce_readiness

Pass the measured percentages and confirmed hosting status as in this example.

```json
{"ucpScore":60,"schemaCoverage":100,"crawlerAccess":75,"llmsTxtPresent":false,"frictionScore":18}
```

Map manifest `readinessScore` to `ucpScore`. UCP and schema each contribute 25 points, crawler access 15, hosted llms.txt 10 and checkout 25 using 100 minus friction. Each pillar rounds to whole points before summing. Grades A, B, C and D start at 90, 80, 70 and 60 respectively. Lower scores receive F. The example scores 72 (C). The roadmap ranks full pillar recovery by estimated gain, with P0 for 10+ points, P1 for 5–9 and P2 for 1–4. These are GMV heuristics, with no prediction of revenue, search visibility or external certification.

## Distribution and verification

npm package `@gmvdotdev/shopify-ucp-commerce-mcp` · executable `gmv-shopify-ucp-commerce-mcp` · MCP Registry ID `dev.gmv/shopify-ucp-commerce-mcp`. The [MIT license](LICENSE) covers the server. The repository includes [real stdio traces](eval/mcp-proof.json) generated by the GMV harness. From the GMV monorepo root run `node scripts/qa-mcp.mjs --dir mcp-servers/shopify-ucp-commerce-mcp` with Docker available to regenerate them.
