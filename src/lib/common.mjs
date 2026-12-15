export const MAX_INPUT_BYTES = 2 * 1024 * 1024;
const blocked = new Set(['__proto__', 'constructor', 'prototype']);

export class DomainError extends Error {}

export function requireInput(condition, message) {
  if (!condition) throw new DomainError(message);
}

export const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const present = (value) => typeof value === 'string' && value.trim().length > 0;

// Bound both depth and total work, including for JSON embedded inside strings.
export function safeInput(input) {
  let valueBytes = 0;
  let keyBytes = 0;
  let nodes = 0;
  function charge(text, total) {
    const bytes = total + Buffer.byteLength(text);
    requireInput(bytes <= MAX_INPUT_BYTES, 'Input exceeds 2 MiB of UTF-8 data.');
    return bytes;
  }
  function copy(value, depth) {
    requireInput(depth <= 64 && ++nodes <= 100000, 'Input too complex.');
    if (typeof value === 'string') valueBytes = charge(value, valueBytes);
    if (Array.isArray(value)) return value.map((item) => copy(item, depth + 1));
    if (!record(value)) return value;
    const result = Object.create(null);
    for (const key of Object.keys(value)) {
      requireInput(!blocked.has(key), 'Unsafe object key.');
      keyBytes = charge(key, keyBytes);
      result[key] = copy(value[key], depth + 1);
    }
    return result;
  }
  return copy(input, 0);
}

export function parseJson(text) {
  try {
    return safeInput(JSON.parse(text));
  } catch (err) {
    if (err instanceof DomainError) throw err;
    throw new DomainError('Invalid JSON syntax.');
  }
}

export function secureUrl(value) {
  if (
    !present(value) ||
    value.length > 4096 ||
    !/^https:\/\/[^/]/i.test(value) ||
    /[\s\p{Cc}\\<>]/u.test(value)
  )
    return null;
  try {
    const url = new URL(value);
    return url.username || url.password || !url.hostname ? null : url;
  } catch {
    return null;
  }
}

export function endpoint(value, path) {
  const url = secureUrl(value);
  return url && url.pathname === path && !url.search && !url.hash ? url : null;
}

export function currency(value) {
  return typeof value === 'string' && currencies.has(value);
}
const currencies = new Set(Intl.supportedValuesOf('currency'));

function result(structuredContent) {
  return { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent };
}

export function runTool(tool, args) {
  try {
    const parsed = tool.schema.safeParse(safeInput(args));
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      throw new DomainError((first.path.join('.') || 'arguments') + ': ' + first.message.slice(0, 256));
    }
    return result(tool.run(parsed.data));
  } catch (err) {
    const error =
      err instanceof DomainError
        ? { code: 'INVALID_INPUT', message: err.message }
        : { code: 'INTERNAL_ERROR', message: 'Unable to process input.' };
    return { ...result({ error }), isError: true };
  }
}
