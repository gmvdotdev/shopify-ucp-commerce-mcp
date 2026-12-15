import { parseJson, present, record, requireInput } from './common.mjs';

// Advance monotonically through comments, quoted tag attributes and raw
// script bodies. Never restart a search from an unmatched opening tag.
function tagEnd(source, i) {
  let quote = '';
  for (; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') break;
  }
  return i;
}

function isJsonLd(tag) {
  const attr = /\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/y;
  let match;
  while ((match = attr.exec(tag))) {
    if (match[1].toLowerCase() !== 'type') continue;
    const type = match[2] ?? match[3] ?? match[4] ?? '';
    return type.split(';', 1)[0].trim().toLowerCase() === 'application/ld+json';
  }
  return false;
}

export function documents(source) {
  requireInput(present(source), 'Provide JSON-LD or HTML.');
  if (!source.trimStart().startsWith('<')) {
    const doc = parseJson(source);
    requireInput(record(doc) || Array.isArray(doc), 'JSON-LD must be an object or array.');
    return [doc];
  }
  const docs = [];
  const close = /<\/script\s*>/gi;
  let i = 0;
  while ((i = source.indexOf('<', i)) !== -1) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    const start = i;
    i = tagEnd(source, i + 1) + 1;
    if (!/^<script[\s>]/i.test(source.slice(start, start + 8))) continue;
    const ld = isJsonLd(source.slice(start + 7, i - 1));
    close.lastIndex = i;
    const end = close.exec(source);
    if (!end) {
      requireInput(!ld, 'Unclosed JSON-LD script.');
      break;
    }
    if (ld) {
      requireInput(docs.length < 512, 'Too many JSON-LD scripts.');
      const doc = parseJson(source.slice(i, end.index));
      requireInput(record(doc) || Array.isArray(doc), 'JSON-LD must be an object or array.');
      docs.push(doc);
    }
    i = close.lastIndex;
  }
  return docs;
}
