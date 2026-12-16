import { expressionPolicy, isKnownSetting, isTableSetting, tag } from './xml.ts';
import { readVariableBindings } from './jobVariables.ts';

// Only recognized reference metadata may travel with a mapping correction.
// A display-safe field alone says nothing about other objects in the file.
const allowed = new Map<string, Set<string>>();
function allow(elements: string, attributes = '') {
  const names = new Set(['typeId', 'typeID', ...attributes.split(' ')]);
  for (const element of elements.split(' ')) allowed.set(element, names);
}

allow('DataIntegratorExport', 'repositoryVersion productVersion');
allow('DIJob DIWorkflow DIDataflow DIFlatFileDatastore DITransformCall DIInputView DIOutputView DISchema DITableSpec', 'name description');
allow('DICallStep', 'name calledObjectType');
allow('DISteps DITryStep DICatch DITransforms DIAttributes DIProperties DIUIOptions DISelect DIProjection DIFrom DIWhere DIOrderBys DIVariables');
allow('DIQuery', 'name');
allow('DIAttribute', 'name value');
allow('DIElement DIColumn', 'name datatype size precision scale nullable key description paramType');
allow('DIExpression', 'expr isString');
allow('DIOrderBy', 'direction');
allow('COLUMN_REFERENCE', 'qualifier1 qualifier2 column');
allow('FUNCTION_CALL', 'name type');
allow('VARIABLE_REFERENCE', 'name');
allow('CONSTANT', 'value datatype size precision scale');
allow('CONSTANT_NULL');
allow('DIFileSource DIFileTarget', 'formatName');
allow('DIDatabaseTableSource DIDatabaseTableTarget', 'tableName datastoreName ownerName bulkLoader');
allow('DITable', 'name owner datastore description');
allow('DIPrimaryKey DIPrimaryKeyColumn DITableIndex DIIndexColumn', 'name unique');
allow('LDRConfigurations LDRConfiguration');
allow('loader_auto_correct auto_correct_using_merge loader_drop_and_create_table loader_load_choice loader_xact_size loader_bulk_load', 'value');

const protectedFile = 'This file contains protected configuration, paths or sensitive content. Open an approved reference-only export.';
const unknownProperty = 'This file has a property outside the export allowlist. Open a reference-only export.';
const sensitive = /(?:password|passwd|credential|connection[_-]?string|server\s*=|user(?:name|_?id)?\s*=|api[_-]?key|(?:secret|token|pwd)\s*[:=]|[\\/]{2}|[A-Za-z]:[\\/]|(?:^|\s)\/[\w.-]+\/)/i;

function propertyAllowed(element: Element) {
  const name = element.getAttribute('name') ?? '';
  const value = element.getAttribute('value') ?? '';
  if (name === 'ui_mapping_text') {
    const block = element.parentElement;
    // bindTables checks the writer, field order and mapping text before export.
    if (block?.tagName === 'DIProperties' && block.parentElement?.tagName === 'DIColumn'
      && block.parentElement.parentElement?.tagName === 'DITable') return true;
    return block?.tagName === 'DIAttributes' && block.parentElement?.tagName === 'DIElement'
      && block.parentElement.parentElement?.parentElement?.tagName === 'DIQuery';
  }
  if (name === 'ui_display_name') return true;
  if (name === 'ldr_configurations') return !value && element.parentElement?.parentElement?.tagName === 'DIDatabaseTableTarget';
  if (element.parentElement?.parentElement?.tagName === 'DITable') return isTableSetting(name, value);
  return isKnownSetting(name, value);
}

export function exportIssue(doc: Document): string | undefined {
  if (doc.getElementsByTagNameNS('*', 'DIDatabaseDatastore').length) {
    return 'This file contains a datastore connection definition. Open an export with logical references only.';
  }
  if (doc.querySelector('DIAttribute[name="connection_port"], DIFileTarget[filename], DIFileSource[filename], DITable[database]')) return protectedFile;
  const show = expressionPolicy(doc.documentElement);
  const variableDefaults = new Map<Element, Set<Element>>();
  const protectedValue = (value: string) => sensitive.test(value) || show(value).state === 'protected';
  // Visit comments and processing instructions outside the root as well.
  const walker = doc.createTreeWalker(doc, 0xffffffff);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 8) {
      if (protectedValue(node.nodeValue ?? '')) return protectedFile;
      continue;
    }
    if (node.nodeType === 3 && (!node.nodeValue?.trim() || node.parentElement?.parentElement?.tagName === 'LDRConfiguration')) continue;
    if (node.nodeType !== 1) return 'This file contains unverified embedded text or processing instructions.';
    const element = node as Element;
    const names = allowed.get(tag(element));
    if (tag(element) === 'DIScript' || tag(element) === 'DIScriptFunction') return 'This file includes a script. Open an approved script-free export.';
    if (!names) return 'This file contains a script, configuration or XML element outside the export allowlist.';
    for (const attribute of element.attributes) {
      if (!names.has(attribute.name)) {
        if (attribute.name === 'filename' || attribute.name === 'database') return protectedFile;
        return 'An attribute on ' + tag(element) + ' is outside the export allowlist.';
      }
      // Dotted BODS versions otherwise resemble network addresses.
      if (element === doc.documentElement && /^(repository|product)Version$/.test(attribute.name)
        && /^\d{1,4}(\.\d{1,4}){2,3}$/.test(attribute.value)) continue;
      if (protectedValue(attribute.value)) return protectedFile;
      if (['size', 'precision', 'scale'].includes(attribute.name) && !/^\d+$/.test(attribute.value)) {
        return 'This file contains unsupported numeric field metadata.';
      }
    }
    if (tag(element) === 'DIAttribute' && !propertyAllowed(element)) {
      const job = element.parentElement?.parentElement;
      if (!job || tag(job) !== 'DIJob' || job.parentElement !== doc.documentElement
        || !element.getAttribute('name')?.startsWith('job_GV_')) return unknownProperty;
      if (!variableDefaults.has(job)) {
        variableDefaults.set(job, new Set(readVariableBindings(job, show).flatMap(binding => binding.property ? [binding.property] : [])));
      }
      if (!variableDefaults.get(job)!.has(element)) return unknownProperty;
    }
    if (element.parentElement?.tagName === 'LDRConfiguration') {
      const value = element.getAttribute('value');
      if (element.childElementCount || (value !== null && element.textContent?.trim())
        || !isKnownSetting(tag(element), value ?? element.textContent ?? '')) return unknownProperty;
    }
  }
}
