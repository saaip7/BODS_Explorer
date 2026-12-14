import type { Field, Property, SafeText } from './types.ts';

export function tag(element: Element): string {
  return element.namespaceURI === null ? element.localName : '';
}

export function children(element: Element, name: string): Element[] {
  return Array.from(element.children).filter((child) => tag(child) === name);
}

export function descendants(element: Element, name: string): Element[] {
  return Array.from(element.getElementsByTagNameNS(null, name));
}

export function displayName(name: string | null): string | null {
  return name && /^[\p{L}\p{M}\p{N}_ &()'$-]+$/u.test(name) && name.trim() ? name : null;
}

export function displayTag(element: Element, fallback: string): string {
  const name = tag(element);
  return /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name) ? name : fallback;
}

export function singleChildName(element: Element, childTag: string): string | null {
  const matches = children(element, childTag);
  return matches.length === 1 ? matches[0]!.getAttribute('name') : null;
}

export function attributes(element: Element, container = 'DIAttributes'): Element[] {
  return children(element, container).flatMap((block) => children(block, 'DIAttribute'));
}

export function uiName(element: Element): string | null {
  const values = attributes(element, 'DIUIOptions').filter((attr) => attr.getAttribute('name') === 'ui_display_name');
  return values.length === 1 ? displayName(values[0]!.getAttribute('value')) : null;
}

const boolean = /^(?:yes|no|true|false|0|1)$/i;
const number = /^-?\d+$/;

function matching(value: string | null, pattern: RegExp): string | null {
  return value !== null && pattern.test(value) ? value : null;
}

export function readFields(elements: readonly Element[]): Field[] {
  return elements.map((column, index) => ({
    name: displayName(column.getAttribute('name')) ?? `Field ${index + 1}`,
    datatype: matching(column.getAttribute('datatype'), /^[a-z][a-z0-9_ ]*$/i),
    size: matching(column.getAttribute('size'), number),
    precision: matching(column.getAttribute('precision'), number),
    scale: matching(column.getAttribute('scale'), number),
    nullable: matching(column.getAttribute('nullable'), boolean),
    key: matching(column.getAttribute('key'), boolean),
    parameter: displayName(column.getAttribute('paramType')),
  }));
}

export function schemaColumns(element: Element): Element[] {
  return children(element, 'DISchema').flatMap((schema) => children(schema, 'DIElement'));
}

const settings = new Map<string, RegExp>([
  ...[
    'distinct_run_as_separate_process', 'group_by_run_as_separate_process',
    'join_run_as_separate_process', 'order_by_run_as_separate_process', 'run_as_separate_process',
    'cache', 'enable_partitioning', 'reader_template_table', 'write_column_header', 'write_bom',
    'loader_auto_correct', 'auto_correct_using_merge', 'loader_drop_and_create_table', 'loader_bulk_load',
  ].map((name): [string, RegExp] => [name, boolean]),
  ...['array_fetch_size', 'package_size', 'loader_xact_size'].map((name): [string, RegExp] => [name, number]),
  ['loader_load_choice', /^(?:append|replace|truncate|0|1|2)$/i],
  ['file_format', /^(?:delimited|fixed(?:_width)?|csv)$/i],
  ['date_format', /^[ymdhs AM:/.'_-]{1,32}$/i],
  ...['column_delimiter', 'row_delimiter', 'text_delimiter']
    .map((name): [string, RegExp] => [name, /^(?:[\t\r\n ,;|"']{0,4}|\\[trn](?:\\[trn])?)$/]),
]);

export function isKnownSetting(name: string, value: string) {
  return settings.get(name)?.test(value) ?? false;
}

const tableSettings = new Map([
  ['Table_Type', /^(?:TABLE|VIEW|SYNONYM)$/i],
  ['Estimated_Row_Count', /^\d+$/],
  ['Loader_Is_Template_Table', /^(?:yes|no|true|false)$/i],
]);

export function isTableSetting(name: string, value: string) {
  return tableSettings.get(name)?.test(value) ?? false;
}

export function readProperties(element: Element): Property[] {
  const properties = attributes(element);
  const verified = properties.flatMap((attr) => {
    const name = attr.getAttribute('name') ?? '';
    const raw = attr.getAttribute('value');
    const value = raw !== null && isKnownSetting(name, raw) ? raw : null;
    return value === null ? [] : [{ name, value }];
  });
  for (const attr of properties) {
    if (attr.getAttribute('name') !== 'ldr_configurations') continue;
    for (const configurations of children(attr, 'LDRConfigurations')) {
      for (const [index, configuration] of children(configurations, 'LDRConfiguration').entries()) {
        for (const option of configuration.children) {
          const name = tag(option);
          const pattern = name.startsWith('loader_') || name === 'auto_correct_using_merge' ? settings.get(name) : undefined;
          const value = pattern ? matching(option.getAttribute('value') ?? option.textContent, pattern) : null;
          if (value !== null) verified.push({ name: `Loader ${index + 1} / ${name}`, value });
        }
      }
    }
  }
  return verified;
}

const protectedAttribute = /password|passwd|credential|account|user(?:name|_id)?$|secret|token|connection|endpoint|server|host|database|repository|(?:^|_)port$|path|location|filename|file_name|root_dir|sql_text/i;

export function expressionPolicy(root: Element, allowSqlDatastoreReferences = false): (text: string | null) => SafeText {
  const protectedValues = new Set<string>();
  const remember = (value: string | null) => {
    if (value && /[\p{L}\p{N}]/u.test(value) && !/^(?:yes|no|true|false|local)$/i.test(value)) protectedValues.add(value.toLowerCase());
  };
  for (const definition of root.children) {
    if (tag(definition) === 'DIDatabaseDatastore' || tag(definition) === 'DITable') {
      for (const attr of definition.attributes) {
        if (protectedAttribute.test(attr.name)) remember(attr.value);
      }
    }
    if (tag(definition) === 'DIDatabaseDatastore') {
      for (const nested of definition.getElementsByTagName('*')) {
        if (protectedAttribute.test(nested.localName)) remember(nested.textContent?.trim() ?? null);
        for (const attr of nested.attributes) {
          if (protectedAttribute.test(attr.name)) remember(attr.value);
        }
      }
    }
  }
  for (const attr of descendants(root, 'DIAttribute')) {
    const name = attr.getAttribute('name') ?? '';
    const container = attr.parentElement;
    const node = container?.parentElement;
    const transforms = node?.parentElement;
    const flow = transforms?.parentElement;
    // A logical reference on a SQL transform is separate from datastore connection settings.
    if (allowSqlDatastoreReferences && name === 'database_datastore' && container && tag(container) === 'DIAttributes'
      && node && tag(node) === 'DITransformCall' && node.getAttribute('name') === 'SQL'
      && transforms && tag(transforms) === 'DITransforms' && flow && tag(flow) === 'DIDataflow' && flow.parentElement === root) continue;
    if (protectedAttribute.test(name)) remember(attr.getAttribute('value'));
  }
  const sensitiveLiteral = /(?:\b(?:https?|ftp|file|jdbc|odbc|ldap|smb):|\\\\|\b[A-Z]:[\\/]|['"](?:\.{0,2}\/|\\)|[\w.-]+@[\w.-]+|\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:password|passwd|pwd|credential|token|secret|api[_-]?key|connection[_-]?string)\s*[:=(]|<\s*\/?(?:script|img|iframe|object)\b)/i;
  return (text) => {
    if (text === null) return { state: 'missing' };
    if (sensitiveLiteral.test(text)) return { state: 'protected' };
    const lower = text.toLowerCase();
    const tokens = lower.match(/[\p{L}\p{N}_-]+|'(?:[^']|'')*'/gu) ?? [];
    if (tokens.some((token) => protectedValues.has(token) || protectedValues.has(token.replace(/^'|'$/g, '')))) {
      return { state: 'protected' };
    }
    return { state: 'visible', text };
  };
}

export type Report = (code: string, message: string, definitionId?: string, nodeId?: string) => void;
