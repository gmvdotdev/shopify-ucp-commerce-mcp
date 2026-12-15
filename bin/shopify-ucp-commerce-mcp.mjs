#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createShopifyUcpServer, SERVER_NAME, SERVER_VERSION, tools } from '../src/server.mjs';

const args = process.argv.slice(2);
const links =
  'https://gmv.dev/tools/gmv-shopify-ucp-commerce-mcp\nhttps://gmv.dev/tools/shopify-mcp-storefront-audit';
if (!args.length) {
  const server = createShopifyUcpServer();
  process.stdout.on('error', (err) => {
    if (err.code === 'EPIPE') process.exit(0);
    throw err;
  });
  await server.connect(new StdioServerTransport());
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
} else if (args.length === 1 && ['-v', '--version', '-h', '--help'].includes(args[0])) {
  console.log(SERVER_NAME, 'v' + SERVER_VERSION);
  if (args[0] === '-h' || args[0] === '--help') {
    console.log('Usage: ' + SERVER_NAME + ' [--version | --help]\nOffline read-only MCP over stdio');
    for (const tool of tools) console.log('  ' + tool.name + ' — ' + tool.title);
  }
  console.log(links);
} else {
  console.error('Unknown arguments. See --help.');
  process.exitCode = 2;
}
