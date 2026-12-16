import { readSteps } from './parse.ts';
import type { CallIndex, ObserveStep } from './parse.ts';
import { metadataIndex, namedTransform, readFlow } from './resolve.ts';
import { attributes, children, descendants, displayName, displayTag, expressionPolicy, readFields, tag } from './xml.ts';
import type { ExplorerModel, Field, Property, SafeText, Step, Workspace } from './types.ts';
import { readAnnotations, readCase, readSql } from './transformXml.ts';
import type { Annotation, CaseDetail, OutputSchema, SqlDetail } from './transformXml.ts';
import { readVariableBindings } from './jobVariables.ts';
import type { JobVariable } from './jobVariables.ts';

export interface Statement { kind: string; text: SafeText; variables: string[]; functions: string[] }
export interface ScriptDetail {
  source: string | null;
  statements: Statement[];
  parameters: Field[];
  variables: Field[];
  returnType: string | null;
}
export interface ObjectDetail {
  title: string;
  transform?: string;
  tag: string;
  properties: Property[];
  childTags: string[];
  withheld: number;
  conditions: SafeText[];
  script?: ScriptDetail;
  sql?: SqlDetail;
  caseDetail?: CaseDetail;
  schemas: OutputSchema[];
}
type Policy = ReturnType<typeof expressionPolicy>;

const protectedScriptNames = /\b(?:password|passwd|credentials?|secret|token|endpoint|connection|exec|execute|system|file_exists|ftp|smtp|print_error)\b|(?:^|[_$])(?:password|passwd|secret|token|credentials?)(?:[_\W]|$)/iu;
const unsupportedScript = /--|\/\*|\/\/|[^\p{L}\p{M}\p{N}_$\s().,+*;:<>=!%&|'-]/u;
const sqlText = /\b(?:select\b[\s\S]*\bfrom|insert\s+into|delete\s+from|update\s+\S+\s+set|(?:drop|alter|create|truncate)\s+table)\b/i;

function code(value: string | null, policy: Policy): SafeText {
  const shown = policy(value?.length && value.length > 40_000 ? null : value);
  if (value === null) return shown;
  // Nonempty literals and comments can contain arbitrary business or connection data.
  if (shown.state !== 'visible' || protectedScriptNames.test(value) || /\bsql\b/i.test(value) || unsupportedScript.test(value) || sqlText.test(value) || /['"]/.test(value.replace(/''/g, ''))) return { state: 'protected' };
  return shown;
}

function structuredPreview(raw: string | null, policy: Policy): string | undefined {
  if (!raw || raw.length > 40_000 || raw.includes('\0')) return;
  const lines = (text: string) => text.match(/\r\n|\r|\n/g)?.join('') ?? '';
  const token = /'(?:[^'\\]|''|\\')*'|"(?:[^"\\]|""|\\")*"|\/\*[\s\S]*?\*\/|(?:#|--|\/\/)[^\r\n]*/y;
  type Redaction = { start: number; end: number; text: string };
  const normalized: string[] = [];
  const masked: string[] = [];
  const redactions: Redaction[] = [];
  for (let i = 0; i < raw.length;) {
    const char = raw[i]!;
    const literal = char === "'" || char === '"';
    const comment = char === '#' || raw.startsWith('--', i) || raw.startsWith('//', i) || raw.startsWith('/*', i);
    if (!literal && !comment) {
      if (char === '\\') return;
      normalized.push(char);
      masked.push(char);
      i++;
      continue;
    }
    token.lastIndex = i;
    const part = token.exec(raw)?.[0];
    if (!part || part.startsWith('/*') && part.slice(2, -2).includes('/*')) return;
    // Only remove quote-escape notation inside a recognized literal. Check all
    // original payloads against the working document's sensitive-value policy.
    normalized.push(literal ? part.replace(/\\(['"])/g, '$1$1') : part);
    const mask = part.replace(/[^\r\n]/g, ' ');
    masked.push(literal ? '\0' + mask.slice(1) : mask);
    redactions.push({ start: i, end: i + part.length, text: (literal ? 'WITHHELD_LITERAL' : 'WITHHELD_COMMENT') + lines(part) });
    i += part.length;
  }
  // Remove exact two-literal SQL calls before checking the remaining source.
  // A protected datastore inside an omitted call must not hide other statements.
  const lexed = masked.join('');
  const originalChecked = normalized.join('');
  const sql = Array.from(lexed.matchAll(/(^|[;\r\n])([ \t]*)sql\s*\(\s*\x00\s*,\s*\x00\s*\)(?:[ \t]*;|\s*$)/gi), match => {
    const start = match.index + match[1]!.length + match[2]!.length;
    const end = match.index + match[0].length;
    const terminator = match[0].endsWith(';') ? ';' : '';
    return { start, end, text: 'WITHHELD_SQL_CALL' + terminator + lines(raw.slice(start, end)) };
  });
  function apply(source: string, ranges: Redaction[]) {
    let cursor = 0;
    const parts: string[] = [];
    for (const range of ranges) {
      if (range.start < cursor) continue;
      parts.push(source.slice(cursor, range.start), range.text);
      cursor = range.end;
    }
    return parts.join('') + source.slice(cursor);
  }
  const ranges = [...sql, ...redactions].sort((a, b) => a.start - b.start);
  const checked = apply(originalChecked, sql);
  const preview = apply(raw, ranges);
  const meaningful = /[\p{L}\p{N}_]/u.test(preview.replace(/WITHHELD_(?:LITERAL|COMMENT)/g, ''));
  if (preview !== raw && meaningful && policy(checked).state === 'visible'
    && !protectedScriptNames.test(checked) && code(preview, policy).state === 'visible') return preview;
}

function name(value: string | null, policy: Policy) {
  return value && value.length <= 160 && displayName(value) && code(value, policy).state === 'visible' ? value : null;
}
function displayAttribute(element: Element, key: string) {
  const matches = ['DIUIOptions', 'DIOptions', 'DIAttributes'].flatMap(container => attributes(element, container))
    .filter(attribute => attribute.getAttribute('name') === key);
  return matches.length === 1 ? matches[0]!.getAttribute('value') : null;
}
function safeFields(elements: Element[], policy: Policy) {
  return readFields(elements).map((field, index) => ({
    ...field, name: name(elements[index]!.getAttribute('name'), policy) ?? `Field ${index + 1} (unavailable)`,
    datatype: name(field.datatype, policy), parameter: name(field.parameter ?? null, policy),
  }));
}
function scriptDetail(element: Element, policy: Policy): ScriptDetail {
  const nested = children(element, 'DIScript');
  const body = nested.length === 1 ? nested[0]! : element;
  // The local, read-only Script inspector renders this value as text.
  const source = displayAttribute(body, 'ui_script_text') ?? (body === element ? null : displayAttribute(element, 'ui_script_text'));
  const statements = Array.from(body.children).flatMap(statement => {
    const kind = tag(statement);
    if (!['DIAssignmentStep', 'DIFunctionCallStep', 'DIExpression'].includes(kind)) return [];
    const expressions = kind === 'DIExpression' ? [statement] : children(statement, 'DIExpression');
    const variables = descendants(statement, 'VARIABLE_REFERENCE').flatMap(ref => name(ref.getAttribute('name'), policy) ?? []);
    const functions = descendants(statement, 'FUNCTION_CALL').flatMap(ref => name(ref.getAttribute('name'), policy) ?? []);
    const target = kind === 'DIAssignmentStep' ? name(statement.getAttribute('variable'), policy) : null;
    return (expressions.length ? expressions : [null]).map(expression => {
      const rawExpression = expression?.getAttribute('expr') ?? null;
      const exact = code(rawExpression, policy);
      const redacted = exact.state === 'protected' ? structuredPreview(rawExpression, policy) : undefined;
      const text: SafeText = redacted ? { state: 'visible', text: redacted } : exact;
      return { kind: kind === 'DIAssignmentStep' ? 'Assignment' : kind === 'DIFunctionCallStep' ? 'Function call' : 'Expression',
        text: target && text.state === 'visible' ? { state: 'visible', text: `${target} = ${text.text}` } as const : text,
        variables: [...new Set(target ? [target, ...variables] : variables)], functions: [...new Set(functions)] };
    });
  });
  const variables = safeFields(children(element, 'DIVariables').flatMap(block => children(block, 'DIElement')), policy);
  const param = (field: Field) => /^(?:in|out|inout|parameter)$/i.test(field.parameter ?? '');
  const types = [...new Set(['returnDatatype', 'returnType'].flatMap(attribute => {
    const value = element.getAttribute(attribute);
    return value && /^[a-z][a-z0-9_ ]{0,39}(?:\(\d{1,8}(?:, ?\d{1,8})?\))?$/i.test(value)
      && code(value, policy).state === 'visible' ? [value] : [];
  }))];
  return { source, statements,
    parameters: [...safeFields(children(element, 'DIParameters').flatMap(block => children(block, 'DIElement')), policy), ...variables.filter(param)],
    variables: variables.filter(field => !param(field)), returnType: types.length === 1 ? types[0]! : null };
}

const settingValues = new Map<string, RegExp>([
  ['typeId', /^\d{1,8}$/], ['typeID', /^\d{1,8}$/],
  ['case_sensitive', /^(?:yes|no|true|false|0|1)$/i], ['preserve_order', /^(?:yes|no|true|false|0|1)$/i],
]);
const identifiers = /^(?:[\p{L}_][\p{L}\p{N}_]*)(?:,\s*[\p{L}_][\p{L}\p{N}_]*)*$/u;
const operation = /^(?:normal|insert|update|delete|discard|reject)$/i;
const transformSettings = new Map<string, Map<string, RegExp>>([
  ['Pivot', new Map([['pivot_columns', identifiers], ['non_pivot_columns', identifiers]])],
  ['Case Operation', new Map([['default_output', identifiers]])],
  ['Map Operation', new Map([['input_operation', operation], ['output_operation', operation]])],
  ['Table Comparison', new Map([['compare_columns', identifiers], ['key_columns', identifiers]])],
  ['Key Generation', new Map([['start_value', /^-?\d{1,12}$/], ['increment', /^-?\d{1,12}$/], ['generated_key_column', identifiers]])],
  ['Map CDC Operation', new Map([['operation_column', identifiers]])],
]);

function detail(element: Element, title: string, policy: Policy): ObjectDetail {
  const properties: Property[] = [];
  let withheld = 0;
  const options = [...Array.from(element.attributes).map(a => [a.name, a.value] as const),
    ...['DIAttributes', 'DIUIOptions', 'DIOptions'].flatMap(container => attributes(element, container))
      .map(a => [a.getAttribute('name') ?? '', a.getAttribute('value') ?? ''] as const)];
  for (const [key, value] of options) {
    if (settingValues.get(key)?.test(value) && policy(value).state === 'visible') properties.push({ name: key, value });
    else if (value.length <= 512 && transformSettings.get(title)?.get(key)?.test(value)
      && code(value, policy).state === 'visible') properties.push({ name: key, value });
    else if (namedTransform(element) && ['tableName', 'ownerName', 'datastoreName'].includes(key) && name(value, policy)) properties.push({ name: key, value });
    else if (key !== 'name' && key !== 'ui_display_name' && key !== 'ui_script_text') withheld++;
  }
  const containers = Array.from(element.children).filter(child => ['DISchema', 'DIOutputView'].includes(tag(child)));
  const schemas = containers.map((schema, i) => ({
    label: name(schema.getAttribute('name'), policy) ?? `Output ${i + 1}`,
    fields: safeFields([...children(schema, 'DIElement'), ...children(schema, 'DISchema').flatMap(nested => children(nested, 'DIElement'))], policy),
  }));
  const expressions = namedTransform(element) ? descendants(element, 'DIExpression') : [...children(element, 'DIExpression'), ...children(element, 'DICondition').flatMap(condition => [
    ...children(condition, 'DIExpression'), ...(condition.hasAttribute('expr') ? [condition] : []),
  ])];
  return { title, tag: displayTag(element, 'Unrecognized XML element'), properties, withheld, schemas,
    conditions: expressions.map(expr => code(expr.getAttribute('expr'), policy)),
    childTags: [...new Set(Array.from(element.children, child => displayTag(child, 'Unrecognized child')).filter(t => policy(t).state === 'visible'))],
    script: ['DIScript', 'DIScriptFunction'].includes(tag(element)) ? scriptDetail(element, policy) : undefined };
}

// The enriched model is only consumed by the standalone working viewer.
export function inspectWorking(workspace: Workspace, model: ExplorerModel = workspace.model) {
  const root = workspace.document.documentElement;
  const policy = expressionPolicy(root, true);
  const details = new Map<string, ObjectDetail>();
  const annotations = new Map<string, readonly Annotation[]>();
  const variables = new Map<string, readonly JobVariable[]>();
  const showVariable = expressionPolicy(root);
  const rebuiltFlows = new Set<string>();
  const flowDiagnostics: ExplorerModel['diagnostics'][number][] = [];
  const index: CallIndex = new Map([['workflow', new Map()], ['dataflow', new Map()]]);
  const entries = model.definitions.map((def, i) => {
    const element = root.children[i]!;
    if (def.kind === 'workflow' || def.kind === 'dataflow') {
      const raw = element.getAttribute('name');
      const names = index.get(def.kind)!;
      if (raw) names.set(raw, [...names.get(raw) ?? [], def.id]);
    }
    return { id: def.id, kind: def.kind, element };
  });
  const metadata = metadataIndex(entries);
  const report = () => {};
  function observe(depth: number): ObserveStep {
    return (step, element) => {
      const kind = tag(element);
      const parallel = kind === 'DIParallelStep';
      const conditional = kind === 'DIIfStep';
      const branch = step.kind === 'unknown' && depth > 0 && children(element, 'DISteps').length > 0;
      const title = parallel ? 'Parallel' : conditional ? 'If' : 'label' in step
        ? name(displayAttribute(element, 'ui_display_name'), policy) ?? name(step.label, policy) ?? 'Step'
        : step.kind === 'try' ? 'Try' : 'Catch';
      details.set(step.id, detail(element, title, policy));
      if ('label' in step) step.label = title;
      if ((parallel || conditional || branch) && depth < 16) {
        step.structure = parallel ? 'parallel' : conditional ? 'conditional' : 'branch';
        const direct = children(element, 'DISteps');
        const lanes = direct.length ? direct : Array.from(element.children).filter(child => children(child, 'DISteps').length);
        step.nested = lanes.flatMap<Step>((lane, i) => {
          const items = readSteps(lane, `${step.id}-branch-${i + 1}`, index, [], report, observe(depth + 1));
          if (tag(lane) === 'DISteps' && (parallel || conditional)) return items.map(child => ({ ...child, block: undefined }));
          const id = `${step.id}-lane-${i + 1}`;
          const label = displayTag(lane, 'Branch');
          details.set(id, detail(lane, label, policy));
          return [{ id, kind: 'unknown', label, structure: 'branch', nested: items }];
        });
      }
    };
  }
  const definitions = model.definitions.map((def, i) => {
    const element = entries[i]!.element;
    if (def.kind === 'scriptFunction' || def.kind === 'unknown') details.set(def.id, detail(element, def.label, policy));
    if (def.kind === 'job' || def.kind === 'workflow') {
      variables.set(def.id, readVariableBindings(element, showVariable).map(binding => binding.variable));
      return { ...def, steps: readSteps(element, def.id, index, [], report, observe(0)) };
    }
    if (def.kind !== 'dataflow') return def;
    const notes = readAnnotations(element, def.id, policy);
    if (notes.length) annotations.set(def.id, notes);
    const transforms = children(element, 'DITransforms').flatMap(block => Array.from(block.children));
    const extended = transforms.some(el => namedTransform(el) && namedTransform(el) !== 'Merge');
    if (extended) rebuiltFlows.add(def.id);
    const projection = extended ? readFlow(element, def.id, metadata, policy, (code, message, definitionId, nodeId) => {
      flowDiagnostics.push({ code, message, definitionId, nodeId });
    }, true) : def;
    const nodes = [...projection.nodes];
    for (const [n, node] of projection.nodes.entries()) {
      if (node.kind === 'query') continue;
      const el = transforms[n]!;
      const transform = namedTransform(el);
      const data = detail(el, transform ?? node.label, policy);
      data.transform = transform;
      if (transform === 'SQL') {
        data.sql = readSql(el, policy);
        // Only declared, display-safe SQL fields enter the working graph.
        nodes[n] = { ...node, fields: data.schemas.flatMap(schema => schema.fields) };
      }
      if (transform === 'Case Operation') data.caseDetail = readCase(el, policy);
      details.set(node.id, data);
    }
    return extended ? { ...def, nodes: nodes.map((node, n) => ({ ...node, query: def.nodes[n]?.query })), edges: projection.edges } : def;
  });
  const diagnostics = [...model.diagnostics.filter(item => !item.definitionId || !rebuiltFlows.has(item.definitionId)), ...flowDiagnostics];
  return { model: { ...model, definitions, diagnostics, definitionsById: new Map(definitions.map(def => [def.id, def])) }, details, annotations, variables };
}
