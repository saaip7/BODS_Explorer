import { attributes, children, displayName, readFields, tag } from './xml.ts';
import type { Field, SafeText } from './types.ts';

export interface JobVariable {
  field: Field;
  scope: string;
  value?: string;
  issue?: string;
}

const variableName = /^\$[a-z_][a-z0-9_]*$/i;
const protectedName = /password|passwd|credential|secret|token|api_?key|connection|user_?id|username|(?:^|[_$])(?:server|host|path|endpoint|filename|port)(?:_|$)/i;
const prefix = 'job_GV_';
type Show = (value: string | null) => SafeText;

function safeName(value: string | null, show: Show) {
  return value && value.length <= 160 && displayName(value) && show(value).state === 'visible' ? value : null;
}

export function readVariableBindings(owner: Element, show: Show): { variable: JobVariable; declaration: Element; property?: Element }[] {
  const declarations = ['DIVariables', 'DIParameters'].flatMap(block => children(owner, block)
    .flatMap(parent => children(parent, 'DIElement').map(element => ({ element, block }))));
  const fields = readFields(declarations.map(({ element }) => element));
  const names = new Map<string, number>();
  for (const { element } of declarations) {
    const key = element.getAttribute('name')?.toUpperCase();
    if (key) names.set(key, (names.get(key) ?? 0) + 1);
  }
  const properties = new Map<string, Element[]>();
  if (tag(owner) === 'DIJob') for (const option of attributes(owner)) {
    const name = option.getAttribute('name');
    if (!name?.startsWith(prefix)) continue;
    const key = name.toUpperCase();
    const matches = properties.get(key) ?? [];
    matches.push(option);
    properties.set(key, matches);
  }
  return declarations.map(({ element, block }, index) => {
    const declaredName = safeName(element.getAttribute('name'), show);
    const field = { ...fields[index]!, name: declaredName ?? `Declaration ${index + 1}` };
    const scope = safeName(element.getAttribute('paramType'), show) ?? (block === 'DIParameters' ? 'Parameter' : 'Variable');
    const variable = { field, scope };
    const unavailable = (issue: string) => ({ declaration: element, variable: { ...variable, issue } });
    if (tag(owner) !== 'DIJob' || block !== 'DIVariables' || scope !== 'GLOBAL') return unavailable('Declaration only');
    if (!declaredName || protectedName.test(declaredName)) return unavailable('Protected value');
    if (!variableName.test(declaredName) || names.get(declaredName.toUpperCase()) !== 1) return unavailable('Variable identity is ambiguous or unsupported');
    const key = prefix + declaredName;
    const matches = properties.get(key.toUpperCase()) ?? [];
    if (!matches.length) return unavailable(element.hasAttribute('value') ? 'Unverified value format' : 'No job default in export');
    if (matches.length !== 1 || matches[0]!.getAttribute('name') !== key) return unavailable('Job default binding is ambiguous');
    if (field.datatype?.toUpperCase() !== 'VARCHAR' || !/^[1-9]\d{0,7}$/.test(field.size ?? '') || field.precision !== null || field.scale !== null) {
      return unavailable('Job default type is unsupported');
    }
    const property = matches[0]!;
    const raw = property.getAttribute('value');
    if (show(raw).state === 'protected') return unavailable('Protected value');
    const literal = raw?.match(/^'([a-z0-9 ._-]*)'$/i);
    if (!literal || literal[0] !== raw || property.attributes.length !== 2 || property.childNodes.length) {
      return unavailable('Job default format is unsupported');
    }
    const value = literal[1]!;
    if (show(value).state !== 'visible') return unavailable('Protected value');
    if (value.length > Number(field.size)) return unavailable('Job default exceeds the declared length');
    return { declaration: element, variable: { ...variable, value }, property };
  });
}
