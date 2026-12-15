import { readFileSync } from 'node:fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ErrorCode,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod/v4';
import { runTool } from './lib/common.mjs';
import manifest from './tools/manifest.mjs';
import schema from './tools/schema.mjs';
import robots from './tools/robots.mjs';
import llms from './tools/llms.mjs';
import checkout from './tools/checkout.mjs';
import readiness from './tools/readiness.mjs';

export const SERVER_NAME = 'gmv-shopify-ucp-commerce-mcp';
export const SERVER_VERSION = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;
export const tools = [manifest, schema, robots, llms, checkout, readiness];
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export function createShopifyUcpServer() {
  // Validate inside tools/call so schema failures also have structuredContent.
  const server = new Server({ name: SERVER_NAME, version: SERVER_VERSION }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map(({ name, title, description, schema }) => ({
      name,
      title,
      description,
      annotations,
      inputSchema: z.toJSONSchema(schema, { io: 'input' }),
    })),
  }));
  // Keep raw argument keys until safeInput checks them. The SDK's record
  // parser otherwise drops a top-level __proto__ before our handler sees it.
  const callSchema = CallToolRequestSchema.extend({
    params: CallToolRequestSchema.shape.params.extend({ arguments: z.unknown().optional() }),
  });
  server.setRequestHandler(callSchema, ({ params }) => {
    const tool = tools.find((t) => t.name === params.name);
    if (!tool) throw new McpError(ErrorCode.InvalidParams, 'Unknown tool');
    return runTool(tool, params.arguments ?? {});
  });
  return server;
}
