import { z } from 'zod/v4';
import { secureUrl } from '../lib/common.mjs';

const bots = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'PerplexityBot',
  'Google-Extended',
  'Googlebot',
  'Amazonbot',
];
const paths = ['/', '/products/', '/collections/', '/api/ucp/mcp', '/policies/', '/sitemap.xml'];

// Audited paths are fixed, short ASCII strings. Track reachable offsets as
// bits, so even interleaved wildcards never cause backtracking.
function matches(pattern, path) {
  const end = pattern.endsWith('$');
  const limit = pattern.length - Number(end);
  let states = 1;
  for (let i = 0; i < limit && states; i++) {
    if (pattern[i] === '*') {
      states = -(states & -states) & ((1 << (path.length + 1)) - 1);
    } else {
      let next = 0;
      for (let j = 0; j < path.length; j++) {
        if (states & (1 << j) && pattern[i] === path[j]) next |= 1 << (j + 1);
      }
      states = next;
    }
  }
  return end ? Boolean(states & (1 << path.length)) : Boolean(states);
}

function normalize(pattern) {
  return pattern.replace(/%([\da-f]{2})/gi, (raw, hex) => {
    const ch = String.fromCharCode(parseInt(hex, 16));
    return /[a-z0-9._~-]/i.test(ch) ? ch : raw;
  });
}

function run({ robotsTxt }) {
  const groups = new Map();
  const sitemaps = new Set();
  const warnings = new Set();
  let agents = new Set();
  let hasRules = false;
  for (const raw of robotsTxt.split(/[\r\n]/)) {
    const line = raw.split('#', 1)[0].trim();
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'sitemap') {
      if (secureUrl(value)) sitemaps.add(value);
      else warnings.add('Sitemap must use an absolute HTTPS URL.');
    } else if (field === 'user-agent' && value) {
      if (hasRules) agents = new Set();
      hasRules = false;
      const token = value.toLowerCase();
      if (token !== '*' && !bots.some((bot) => bot.toLowerCase() === token)) continue;
      agents.add(token);
      if (!groups.has(token)) groups.set(token, new Map());
    } else if (field === 'allow' || field === 'disallow') {
      hasRules = true;
      if (!value || !agents.size) continue;
      if (!value.startsWith('/')) {
        warnings.add('Ignored a rule without a leading slash.');
        continue;
      }
      const pattern = normalize(value);
      const length = Buffer.byteLength(pattern);
      for (const path of paths) {
        if (!matches(pattern, path)) continue;
        for (const token of agents) {
          const group = groups.get(token);
          const best = group.get(path);
          const allow = field === 'allow';
          if (best && best.allow !== allow) {
            warnings.add(token + ' ' + path + ': conflicting rules. Longest match wins, Allow breaks ties.');
          }
          if (!best || length > best.length || (length === best.length && allow)) {
            group.set(path, { length, allow });
          }
        }
      }
    }
  }
  if (!sitemaps.size) warnings.add('No valid HTTPS Sitemap directive found.');
  const permissions = Object.create(null);
  let allowed = 0;
  for (const bot of bots) {
    const rules = groups.get(bot.toLowerCase()) ?? groups.get('*');
    const row = (permissions[bot] = Object.create(null));
    for (const path of paths) {
      row[path] = rules?.get(path)?.allow ?? true;
      if (row[path]) allowed++;
    }
  }
  const total = bots.length * paths.length;
  return {
    permissions,
    allowed,
    total,
    crawlerAccess: Math.round((100 * allowed) / total),
    sitemaps: [...sitemaps],
    warnings: [...warnings],
  };
}

export default {
  name: 'audit_ai_crawler_robots',
  title: 'Audit AI and shopping crawler access',
  description:
    'Evaluate RFC 9309 groups, longest matches, wildcards and Allow ties for eight crawlers across six storefront paths. Includes sitemap and conflict warnings.',
  schema: z.strictObject({
    robotsTxt: z.string().describe('Raw robots.txt, up to 2 MiB. Empty files allow all paths.'),
  }),
  run,
};
