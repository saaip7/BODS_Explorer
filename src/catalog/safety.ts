import { displayName } from '../bods/xml.ts';

export const MAX_XML_BYTES = 24 * 1024 * 1024;
export const MAX_BATCH_BYTES = 64 * 1024 * 1024;
export const MAX_FILES = 24;
export const MAX_JSON_BYTES = 64 * 1024 * 1024;
export const MAX_RECORDS = 20_000;
export const MAX_DEPTH = 48;
export const catalogIndexName = /^Index [1-9]\d{0,5}(?: \(unique\))?$/;

const sensitive = /password|passwd|credential|secret|token|api[_-]?key|connection[_-]?string|endpoint|(?:^|[\s_-])jdbc(?:$|[\s_-])|__proto__|(?:^|[\s_-])constructor(?:$|[\s_-])/i;
const sqlText = /\b(?:select\b.+\bfrom|insert\s+into|delete\s+from|update\s+\S+\s+set|(?:alter|drop|create|truncate)\s+table)\b/i;
export function safeName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 160 && !!displayName(value) && !sensitive.test(value) && !sqlText.test(value);
}
export function safeTag(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[A-Za-z_][A-Za-z0-9_-]{0,79})$/.test(value) && !sensitive.test(value);
}
const identifier = '[\\p{L}_][\\p{L}\\p{M}\\p{N}_]{0,159}';
const column = identifier + '\\.' + identifier;
const direct = new RegExp('^\\s*(' + column + ')\\s*$', 'u');
const comparison = new RegExp('^\\s*(' + column + ')\\s*(?:<>|!=|<=|>=|=|<|>)\\s*(' + column + ')\\s*$', 'u');

export function expressionColumns(value: string, predicate = false): string[] | null {
  if (value.length > 700 || sensitive.test(value)) return null;
  const match = (predicate ? comparison : direct).exec(value);
  return match ? match.slice(1) : null;
}
export function canonical(item: unknown): string {
    if (Array.isArray(item)) return '[' + item.map(canonical).join(',') + ']';
    if (item && typeof item === 'object') {
      const entries = Object.entries(item).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
      return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}';
    }
    return JSON.stringify(item);
}
export async function fingerprint(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
