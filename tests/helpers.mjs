import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runTool } from '../src/lib/common.mjs';
import { tools } from '../src/server.mjs';

export const [manifest, schema, robots, llms, checkout, readiness] = tools;
const suite = JSON.parse(readFileSync(new URL('../eval/cases.json', import.meta.url)));
export function sample(tool) {
  return structuredClone(suite.cases.find((c) => c.tool === tool.name).arguments);
}

export function call(tool, input) {
  const result = runTool(tool, input);
  assert.equal(result.isError, undefined, result.content[0].text);
  assert.equal(result.content[0].text, JSON.stringify(result.structuredContent));
  return result.structuredContent;
}

export function invalid(tool, input) {
  const result = runTool(tool, input);
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent.error.code, 'INVALID_INPUT');
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
}
