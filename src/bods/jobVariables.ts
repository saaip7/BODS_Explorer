import { attributes, children, displayName, expressionPolicy, readFields, tag } from './xml.ts';
import type { Field, Workspace } from './types.ts';

export interface JobVariable {
  field: Field;
  scope: string;
  value?: string;
  issue?: string;
}

export interface VariableAddress { job: string; index: number }
export interface VariableEdit extends VariableAddress { replacement: string }
export interface VariableChange extends VariableEdit { jobName: string; variableName: string; original: string }

type Show = ReturnType<typeof expressionPolicy>;
const variableName = /^\$[a-z_][a-z0-9_]*$/i;
const protectedName = /password|passwd|credential|secret|token|api_?key|connection|user_?id|username|(?:^|[_$])(?:server|host|path|endpoint|filename|port)(?:_|$)/i;
const literalText = /^[a-z0-9 ._-]*$/i;
const prefix = 'job_GV_';

function safeName(value: string | null, show: Show) {
  return value && value.length <= 160 && displayName(value) && show(value).state === 'visible' ? value : null;
}

function valueIssue(field: Field, value: string, show: Show) {
  if (show(value).state !== 'visible') return 'The value is protected.';
  if (!literalText.test(value) || /[\r\n]/.test(value)) return 'Use letters, numbers, spaces, periods, underscores or hyphens.';
  if (value.length > Number(field.size)) return `Use at most ${field.size} characters.`;
}

export function readVariableBindings(owner: Element, show: Show): { variable: JobVariable; property?: Element }[] {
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
    const rawName = element.getAttribute('name');
    const declaredName = safeName(rawName, show);
    const field = { ...fields[index]!, name: declaredName ?? `Declaration ${index + 1}` };
    const scope = safeName(element.getAttribute('paramType'), show) ?? (block === 'DIParameters' ? 'Parameter' : 'Variable');
    const variable = { field, scope };
    const readOnly = (issue: string) => ({ variable: { ...variable, issue } });
    if (tag(owner) !== 'DIJob' || block !== 'DIVariables' || scope !== 'GLOBAL') return readOnly('Declaration only');
    if (!declaredName || protectedName.test(declaredName)) return readOnly('Protected value');
    if (!variableName.test(declaredName) || names.get(declaredName.toUpperCase()) !== 1) return readOnly('Variable identity is ambiguous or unsupported');
    const key = prefix + declaredName;
    const matches = properties.get(key.toUpperCase()) ?? [];
    if (!matches.length) return readOnly(element.hasAttribute('value') ? 'Unverified value format' : 'No job default in export');
    if (matches.length !== 1 || matches[0]!.getAttribute('name') !== key) return readOnly('Job default binding is ambiguous');
    const property = matches[0]!;
    if (field.datatype?.toUpperCase() !== 'VARCHAR' || !/^[1-9]\d{0,7}$/.test(field.size ?? '') || field.precision !== null || field.scale !== null) {
      return readOnly('Job default type is unsupported');
    }
    const raw = property.getAttribute('value');
    if (raw !== null && show(raw).state === 'protected') return readOnly('Protected value');
    if (raw === null || !/^'[a-z0-9 ._-]*'$/i.test(raw) || raw[raw.length - 1] !== "'" || property.attributes.length !== 2 || property.childNodes.length) {
      return readOnly('Job default format is unsupported');
    }
    const value = raw.slice(1, -1);
    const issue = valueIssue(field, value, show);
    return issue ? readOnly(issue) : { variable: { ...variable, value }, property };
  });
}

export function planJobVariables(workspace: Workspace, edits: readonly VariableEdit[], doc = workspace.document) {
  if (!edits.length) return [];
  const show = expressionPolicy(doc.documentElement);
  const seen = new Set<Element>();
  const scopes = new Map<string, ReturnType<typeof readVariableBindings>>();
  return edits.map(edit => {
    const index = workspace.model.definitions.findIndex(definition => definition.id === edit.job);
    const job = workspace.model.definitions[index];
    const element = doc.documentElement.children[index];
    if (job?.kind !== 'job' || !element || tag(element) !== 'DIJob') throw new Error('The job declaration is unavailable.');
    if (!scopes.has(job.id)) scopes.set(job.id, readVariableBindings(element, show));
    const target = scopes.get(job.id)![edit.index];
    const property = target?.property;
    const original = target?.variable.value;
    if (!property || original === undefined) throw new Error('This declaration has no supported job default.');
    if (seen.has(property)) throw new Error('Duplicate job variable change.');
    seen.add(property);
    const issue = valueIssue(target.variable.field, edit.replacement, show);
    if (issue) throw new Error(issue);
    const change: VariableChange = { ...edit, jobName: job.label, variableName: target.variable.field.name, original };
    return { change, property };
  });
}
