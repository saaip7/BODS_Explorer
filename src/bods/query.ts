import type { Clause, Query, SafeText } from './types.ts';
import { attributes, children, descendants, displayName, readFields, schemaColumns, tag } from './xml.ts';
import type { Report } from './xml.ts';

export type ShowExpression = (value: string | null) => SafeText;

export function queryInputs(query: Element): Element[] {
  return children(query, 'DISelect').flatMap((select) => children(select, 'DIFrom').flatMap((from) =>
    descendants(from, 'DITableSpec').filter((spec) => spec.closest('DISelect') === select),
  ));
}

function clause(containers: Element[], expressionTag: string, show: ShowExpression, sorted = false): Clause {
  const items = containers.flatMap((container) => children(container, expressionTag));
  const entries = items.flatMap((item) => sorted
    ? children(item, 'DIExpression').map((expr) => {
      const direction = item.getAttribute('direction');
      return { text: show(expr.getAttribute('expr')), direction: /^(?:ASC|DESC)$/i.test(direction ?? '') ? direction! : undefined };
    })
    : [{ text: show(item.getAttribute('expr')) }]);
  const unsupported = containers.some((container) => Array.from(container.children).some((child) => tag(child) !== expressionTag))
    || (sorted && items.some((item) => children(item, 'DIExpression').length !== 1))
    || (containers.length > 0 && entries.length === 0);
  return { state: unsupported ? 'unsupported' : containers.length ? 'present' : 'absent', entries };
}

export function readQuery(element: Element, show: ShowExpression, report: Report, flowId: string, nodeId: string): Query {
  const schemas = children(element, 'DISchema');
  const columns = schemaColumns(element);
  const fields = readFields(columns);
  const selects = children(element, 'DISelect');
  const get = (name: string) => selects.flatMap((select) => children(select, name));
  const projections = get('DIProjection');
  const projectionElements = projections.flatMap((projection) => children(projection, 'DIExpression'));
  const projectionClause = clause(projections, 'DIExpression', show);
  const paired = schemas.length === 1 && selects.length === 1 && projections.length === 1
    && columns.length === schemas[0]!.children.length
    && projectionClause.state === 'present' && projectionElements.length === fields.length;
  if (!paired) report('PROJECTION_ALIGNMENT_UNSUPPORTED', 'The Query schema and projection cannot be paired by position.', flowId, nodeId);

  let mismatch = false;
  let missingText = false;
  const mappings = columns.map((column, index) => {
    const attributesForField = attributes(column).filter((attr) => attr.getAttribute('name') === 'ui_mapping_text');
    const uiText = attributesForField.length === 1 ? attributesForField[0]!.getAttribute('value') : null;
    const projectionText = paired ? projectionElements[index]!.getAttribute('expr') : null;
    const inconsistent = attributesForField.length > 1 || (paired && uiText !== null && projectionText !== null && uiText !== projectionText);
    mismatch ||= inconsistent;
    missingText ||= paired && (uiText === null || projectionText === null);
    return { ui: show(uiText), projection: paired ? show(projectionText) : undefined, inconsistent };
  });
  if (mismatch) report('MAPPING_TEXT_MISMATCH', 'At least one field has conflicting or duplicate mapping text.', flowId, nodeId);
  if (missingText) report('MAPPING_TEXT_MISSING', 'At least one field is missing UI mapping text or projection text.', flowId, nodeId);

  const from = get('DIFrom');
  const fromEntries = queryInputs(element).map((spec) => ({ text: show(displayName(spec.getAttribute('name'))) }));
  const unsupportedFrom = from.some((part) => !part.children.length || Array.from(part.children).some((child) =>
    tag(child) !== 'DITableSpec' || child.children.length > 0 || Array.from(child.attributes).some((attr) => attr.name !== 'name' && attr.name !== 'typeId'),
  ));
  const groupCandidate = selects.some((select) => Array.from(select.children).some((child) => /group/i.test(child.localName)))
    || attributes(element, 'DIUIOptions').some((attr) => attr.getAttribute('name') === 'ui_group_by_text' && attr.getAttribute('value')?.trim());
  const clauses = {
    SELECT: projectionClause,
    FROM: { state: unsupportedFrom ? 'unsupported' : from.length ? 'present' : 'absent', entries: fromEntries },
    WHERE: clause(get('DIWhere'), 'DIExpression', show),
    'GROUP BY': { state: groupCandidate ? 'unsupported' : 'absent', entries: [] },
    'ORDER BY': clause(get('DIOrderBys'), 'DIOrderBy', show, true),
  } satisfies Query['clauses'];
  if (Object.values(clauses).some(({ state }) => state === 'unsupported')) {
    report('CLAUSE_UNSUPPORTED', 'At least one Query clause includes a structure that the viewer cannot interpret.', flowId, nodeId);
  }
  return { fields, mappings, paired, clauses };
}
