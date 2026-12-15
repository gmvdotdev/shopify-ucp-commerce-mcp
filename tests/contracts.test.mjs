import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createShopifyUcpServer, tools } from '../src/server.mjs';
import { MAX_INPUT_BYTES, safeInput } from '../src/lib/common.mjs';
import { call, invalid, sample, manifest, schema, robots } from './helpers.mjs';

test('SDK discovery and errors retain the two content forms for every tool', async (t) => {
  const server = createShopifyUcpServer();
  const client = new Client({ name: 'contract-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  t.after(() => client.close());
  const list = await client.listTools();
  assert.equal(list.tools.length, 6);
  for (const tool of list.tools) {
    assert.deepEqual(tool.annotations, {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    assert.equal(tool.inputSchema.type, 'object');
    const result = await client.callTool({ name: tool.name, arguments: {} });
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.error.code, 'INVALID_INPUT');
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  }
});

test('all tools are deterministic and leave the input intact', () => {
  for (const tool of tools) {
    const args = sample(tool);
    assert.deepEqual(call(tool, args), call(tool, sample(tool)));
    assert.deepEqual(args, sample(tool));
  }
});

test('input dictionaries do not inherit properties', () => {
  assert.equal(Object.getPrototypeOf(safeInput({ nested: {} }).nested), null);
});

test('unsafe keys are rejected at all levels including embedded JSON', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const source = JSON.stringify({ items: [{ [key]: { polluted: true } }] });
    invalid(manifest, { manifest: JSON.parse(source) });
    invalid(manifest, { manifest: source });
    invalid(schema, { source });
    invalid(robots, { robotsTxt: '', [key]: {} });
  }
  assert.equal({}.polluted, undefined);
});

test('UTF-8 cap covers multibyte strings and deeply nested documents', () => {
  invalid(robots, { robotsTxt: 'é'.repeat(MAX_INPUT_BYTES / 2 + 1) });
  invalid(schema, { source: '['.repeat(3000) + ']'.repeat(3000) });
  assert.equal(safeInput('x'.repeat(MAX_INPUT_BYTES)).length, MAX_INPUT_BYTES);
});

test('unknown fields and missing arguments return domain errors', () => {
  for (const tool of tools) {
    invalid(tool, { ...sample(tool), surprise: true });
    invalid(tool, {});
  }
});

test('a full 2 MiB source fits independently of the parameter name', () => {
  assert.equal(call(robots, { robotsTxt: '#'.repeat(MAX_INPUT_BYTES) }).allowed, 48);
  invalid(robots, { robotsTxt: '#'.repeat(MAX_INPUT_BYTES + 1) });
});
