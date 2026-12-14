import { attributes, children, displayName, tag } from './xml.ts';
import type { Field, Property, SafeText } from './types.ts';

type Show = (value: string | null) => SafeText;

export interface Annotation {
  id: string;
  label: string;
  text: SafeText;
  position?: { x: number; y: number };
}

export interface SqlDetail {
  configurations: readonly { databaseType?: string; databaseVersion?: string; statement: SafeText }[];
  properties: readonly Property[];
}

export interface ConditionTree { label: string; children: ConditionTree[] }
export interface CaseBranch {
  label: string;
  output: string | null;
  isDefault: boolean | null;
  condition: SafeText;
  tree?: ConditionTree;
  uiCondition: SafeText;
  discrepancy: boolean;
  multipleExpressions: boolean;
}
export interface CaseDetail { branches: readonly CaseBranch[]; properties: readonly Property[] }
export interface OutputSchema { label: string; fields: Field[] }

function readValue(elements: readonly Element[], name: string) {
  const matches = elements.filter(element => element.getAttribute('name') === name);
  return matches.length === 1 ? matches[0]!.getAttribute('value') : null;
}

function safeLabel(raw: string | null, show: Show) {
  return raw && raw.length <= 160 && displayName(raw) && show(raw).state === 'visible' ? raw : null;
}

export function annotationElements(flow: Element) {
  return children(flow, 'DIUIOptions').flatMap(options => children(options, 'DIAnnotation'));
}

export function readAnnotations(flow: Element, id: string, show: Show): Annotation[] {
  return annotationElements(flow).map((element, i) => {
    const x = element.getAttribute('x');
    const y = element.getAttribute('y');
    const coordinate = /^-?\d{1,5}(?:\.\d{1,3})?$/;
    return {
      id: `${id}-annotation-${i + 1}`,
      label: safeLabel(element.getAttribute('name'), show) ?? `Annotation ${i + 1}`,
      text: show(readValue(children(element, 'DIAttribute'), 'ObjectDesc')),
      position: x !== null && y !== null && coordinate.test(x) && coordinate.test(y) ? { x: Number(x), y: Number(y) } : undefined,
    };
  });
}

const bool = /^(?:yes|no|true|false|0|1)$/i;
const sqlSettings = new Map([
  ['sql_transform_configuration_enabled', bool], ['array_fetch_size', /^\d{1,12}$/], ['cache', bool], ['table_weight', /^-?\d{1,12}$/],
]);
const caseSettings = new Map([['Mutually_Exclusive', bool], ['Preserve_Expression_Order', bool]]);

function properties(options: Element[], settings: ReadonlyMap<string, RegExp>, show: Show): Property[] {
  const result: Property[] = [];
  for (const [name, pattern] of settings) {
    const value = readValue(options, name);
    if (value !== null && pattern.test(value) && show(value).state === 'visible') result.push({ name, value });
  }
  return result;
}

export function sqlConfigurationElements(node: Element) {
  return attributes(node).filter(option => option.getAttribute('name') === 'sql_transform_configurations')
    .flatMap(option => children(option, 'SQLTexts')).flatMap(group => children(group, 'SQLText'));
}

export function readSql(node: Element, show: Show): SqlDetail {
  const options = attributes(node);
  const props = properties(options, sqlSettings, show);
  const datastore = safeLabel(readValue(options, 'database_datastore'), show);
  if (datastore) props.unshift({ name: 'Datastore', value: datastore });
  return { properties: props, configurations: sqlConfigurationElements(node).map(config => {
    const statements = children(config, 'sql_text');
    const statement = statements.length === 1 && !statements[0]!.children.length ? statements[0]!.textContent : null;
    const version = config.getAttribute('database_version');
    return {
      databaseType: safeLabel(config.getAttribute('database_type'), show) ?? undefined,
      databaseVersion: version && /^[\w. -]{1,40}$/.test(version) && show(version).state === 'visible' ? version : undefined,
      statement: show(statement),
    };
  }) };
}

export function caseSwitches(node: Element) {
  const groups = children(node, 'DICase');
  return groups.length ? groups.flatMap(group => children(group, 'DISwitch')) : undefined;
}

function conditionTree(element: Element, show: Show, remaining: number): ConditionTree {
  if (!remaining) return { label: 'Nested expression unavailable', children: [] };
  const kind = tag(element);
  const identifier = (key: string) => safeLabel(element.getAttribute(key), show);
  let label: string;
  switch (kind) {
    case 'LOGICAL_OP':
    case 'COMPARE_OP': {
      const operator = element.getAttribute('op');
      label = operator && /^(?:[A-Z_]{1,32}|[<>=!]{1,3})$/.test(operator) && show(operator).state === 'visible' ? operator : 'Operator unavailable';
      break;
    }
    case 'FUNCTION_CALL': label = `Function · ${identifier('name') ?? 'Unavailable'}`; break;
    case 'COLUMN_REFERENCE': label = `Column · ${[identifier('qualifier1'), identifier('column') ?? 'Unavailable'].filter(Boolean).join('.')}`; break;
    case 'VARIABLE_REFERENCE': label = `Variable · ${identifier('name') ?? 'Unavailable'}`; break;
    case 'CONSTANT_NULL': label = 'NULL'; break;
    case 'CONSTANT': {
      const value = show(element.getAttribute('value'));
      label = value.state === 'visible' ? `Constant · ${value.text}` : 'Constant value unavailable';
      break;
    }
    default: return { label: 'Unsupported expression element', children: [] };
  }
  return { label, children: Array.from(element.children, child => conditionTree(child, show, remaining - 1)) };
}

export function readCase(node: Element, show: Show): CaseDetail {
  const ui = attributes(node, 'DIUIOptions');
  const branches = (caseSwitches(node) ?? []).map((element, i): CaseBranch => {
    const expressions = children(element, 'DIExpression');
    const expression = expressions.length === 1 ? expressions[0] : undefined;
    const raw = expression?.getAttribute('expr') ?? null;
    const output = element.getAttribute('outputView');
    const uiRaw = output ? readValue(ui, output) : null;
    const flag = element.getAttribute('isDefault');
    const isDefault = flag && bool.test(flag) ? /^(?:yes|true|1)$/i.test(flag) : null;
    const compare = (source: string) => source.replace(/\r\n?/g, '\n').trim();
    const condition = show(raw);
    const tree = expression?.children.length === 1 && condition.state !== 'protected'
      ? conditionTree(expression.children[0]!, show, 32) : undefined;
    return {
      label: safeLabel(element.getAttribute('label'), show) ?? `Branch ${i + 1}`,
      output: safeLabel(output, show), isDefault, condition, tree, uiCondition: show(uiRaw),
      discrepancy: raw !== null && uiRaw !== null && compare(raw) !== compare(uiRaw),
      multipleExpressions: expressions.length > 1,
    };
  });
  return { branches, properties: properties(attributes(node), caseSettings, show) };
}
