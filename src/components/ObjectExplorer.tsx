import { ChevronRight, FileCode2, Folder, GitBranch, Layers3, Workflow } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { definitionLabels, nodeLabels } from '../bods/types.ts';
import type { Definition, ExplorerModel, Step } from '../bods/types.ts';
import { groupBy } from './Inspectors.tsx';
import type { WorkingProject } from '../catalog/hierarchy.ts';

export interface Selection {
  key: string;
  label: string;
  type: string;
  definitionId?: string;
  itemId?: string;
  canOpen?: boolean;
  detail?: string;
}

const callStatusText = {
  missing: 'Missing definition',
  ambiguous: 'Ambiguous definition',
  unsupported: 'Unsupported call type',
  cycle: 'Recursive call',
} as const;

interface TreeState {
  model: ExplorerModel;
  selectedKey: string;
  onSelect: (entry: Selection) => void;
  onOpen: (entry: Selection) => void;
}

interface RowProps {
  entry: Selection;
  tree: TreeState;
  icon?: ReactNode;
  notice?: string;
}

function RowContent({ entry, icon, notice }: RowProps) {
  return (
    <>
      <span className="tree-icon">{icon ?? <Layers3 size={15} />}</span>
      <span className="tree-name">{entry.label}</span>
      {notice && <span className="tree-notice">{notice}</span>}
    </>
  );
}

function Leaf(props: RowProps) {
  const { entry, tree } = props;
  return (
    <li>
      <button className="tree-row tree-leaf" aria-current={tree.selectedKey === entry.key || undefined}
        onClick={() => tree.onSelect(entry)} onDoubleClick={() => tree.onOpen(entry)}
        onKeyDown={(event) => { if (event.key === 'Enter' && entry.canOpen) { event.preventDefault(); tree.onOpen(entry); } }}>
        <RowContent {...props} />
      </button>
    </li>
  );
}

function Branch({ children, initiallyOpen = false, ...props }: RowProps & { children: ReactNode; initiallyOpen?: boolean }) {
  const [expanded, setExpanded] = useState(initiallyOpen);
  const { entry, tree } = props;
  return (
    <li>
      <div className="tree-branch" data-open={expanded}>
        <button className="tree-toggle" aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Expand'} ${entry.label}`}
          onClick={() => setExpanded(!expanded)}><ChevronRight aria-hidden="true" className="tree-chevron" size={14} /></button>
        <button className="tree-row" aria-current={tree.selectedKey === entry.key || undefined}
          onClick={() => { if (!entry.canOpen) setExpanded(!expanded); tree.onSelect(entry); }}
          onDoubleClick={() => tree.onOpen(entry)}
          onKeyDown={(event) => { if (event.key === 'Enter' && entry.canOpen) { event.preventDefault(); tree.onOpen(entry); } }}>
          <RowContent {...props} />
        </button>
      </div>
      {expanded && <ul className="tree-children">{children}</ul>}
    </li>
  );
}

function DefinitionRow({ definition, ancestors, entry, tree }: {
  definition: Definition;
  ancestors: readonly string[];
  entry: Selection;
  tree: TreeState;
}) {
  const icon = definition.kind === 'dataflow' ? <Workflow size={15} /> : <Folder size={15} />;
  if (definition.steps.length === 0 && definition.nodes.length === 0 && definition.tableIds.length === 0) return <Leaf entry={entry} tree={tree} icon={icon} />;
  return (
    <Branch entry={entry} tree={tree} icon={icon}>
      {definition.steps.map((step) => (
        <StepRow key={step.id} step={step} parentKey={entry.key} ancestors={ancestors} tree={tree} />
      ))}
      {definition.nodes.map((node) => (
        <Leaf key={node.id} tree={tree} entry={{
          key: `${entry.key}/${node.id}`,
          label: node.label,
          type: nodeLabels[node.kind],
          definitionId: definition.id,
          itemId: node.id,
          canOpen: true,
          detail: node.queryFields === undefined
            ? `In dataflow ${definition.label}`
            : `${node.queryFields} output ${node.queryFields === 1 ? 'field' : 'fields'}`,
        }} />
      ))}
      {definition.tableIds.length > 0 && <TableRows tables={definition.tableIds.flatMap((id) => tree.model.definitionsById.get(id) ?? [])}
        parent={entry.key} tree={tree} />}
    </Branch>
  );
}

function StepRow({ step, parentKey, ancestors, tree }: {
  step: Step;
  parentKey: string;
  ancestors: readonly string[];
  tree: TreeState;
}) {
  const key = `${parentKey}/${step.id}`;
  const definitionId = ancestors.at(-1);
  if (step.structure) {
    const entry = { key, label: 'label' in step ? step.label : 'Branch', type: 'Control block', definitionId, itemId: step.id, canOpen: true };
    return step.nested?.length ? <Branch entry={entry} tree={tree} icon={<GitBranch size={15} />}>
      {step.nested.map(child => <StepRow key={child.id} step={child} parentKey={key} ancestors={ancestors} tree={tree} />)}
    </Branch> : <Leaf entry={entry} tree={tree} />;
  }
  switch (step.kind) {
    case 'try':
    case 'catch': {
      const label = step.kind === 'try' ? 'Try' : 'Catch';
      const entry = { key, label, type: 'Branch', definitionId, itemId: step.id, canOpen: false };
      const icon = <GitBranch size={15} />;
      if (!step.steps.length) return <Leaf entry={{ ...entry, detail: 'No steps in this branch.' }} tree={tree} icon={icon} />;
      return (
        <Branch entry={entry} tree={tree} icon={icon}>
          {step.steps.map((child) => (
            <StepRow key={child.id} step={child} parentKey={key} ancestors={ancestors} tree={tree} />
          ))}
        </Branch>
      );
    }
    case 'call': {
      const { outcome } = step;
      const type = outcome.status === 'unsupported' ? 'Call' : `${definitionLabels[outcome.targetKind]} call`;
      if (outcome.status === 'resolved') {
        const target = tree.model.definitionsById.get(outcome.targetId)!;
        if (!ancestors.includes(target.id)) {
          const entry = { key, label: target.label, type, definitionId: target.id, canOpen: true };
          return <DefinitionRow definition={target} ancestors={[...ancestors, target.id]} entry={entry} tree={tree} />;
        }
        const notice = callStatusText.cycle;
        return <Leaf entry={{ key, label: target.label, type, definitionId, itemId: step.id, detail: notice }} tree={tree} notice={notice} />;
      }
      const notice = callStatusText[outcome.status];
      return <Leaf entry={{ key, label: step.label, type, definitionId, itemId: step.id, detail: notice, canOpen: true }} tree={tree} notice={notice} />;
    }
    default: {
      const script = step.kind === 'script';
      const type = script ? 'Script' : 'Unsupported step';
      const detail = script ? 'Script content is withheld.' : 'This control step has no supported structure.';
      return <Leaf entry={{ key, label: step.label, type, definitionId, itemId: step.id, detail, canOpen: true }} tree={tree} />;
    }
  }
}

function TableRows({ tables, parent, tree }: { tables: Definition[]; parent: string; tree: TreeState }) {
  const owners = groupBy(tables, (table) => table.owner ?? 'Owner unavailable');
  return [...owners].map(([owner, group]) => {
    const key = `${parent}/${owner}`;
    return <Branch key={key} entry={{ key, label: owner, type: 'Schema / owner' }} tree={tree} initiallyOpen>
      {group.map((table) => <Leaf key={table.id} tree={tree} entry={{
        key: `${key}/${table.id}`, label: table.label, type: 'Table', definitionId: table.id, canOpen: true,
      }} />)}
    </Branch>;
  });
}

export function ObjectExplorer({ filename, projects = [], ...tree }: TreeState & { filename: string; projects?: readonly WorkingProject[] }) {
  const projectIds = new Set(projects.map(project => project.id));
  const labels = { job: 'Jobs', workflow: 'Workflows', dataflow: 'Dataflows', datastore: 'Datastores',
    table: 'Tables', fileFormat: 'File formats', scriptFunction: 'Functions', unknown: 'Unsupported definitions' } as const;
  const groups = Object.entries(labels).map(([kind, name]) => ({
    kind, name, definitions: tree.model.definitions.filter((definition) => definition.kind === kind && !projectIds.has(definition.id)),
  }));
  const root = { key: 'file', label: filename, type: 'XML export', canOpen: true };
  return (
    <ul className="tree">
      <Branch entry={root} tree={tree} initiallyOpen icon={<FileCode2 size={16} />}>
        {!!projects.length && <Branch entry={{ key: 'Working projects', label: 'Projects', type: 'Definition group' }} tree={tree}>
          {projects.map(project => <Branch key={project.id} tree={tree} entry={{ key: project.id, label: project.name,
            type: 'Project', definitionId: project.id, canOpen: true }}>
            {project.members.map((member, i) => <Leaf key={i} tree={tree} notice={member.id ? 'Link' : member.ambiguous ? 'Ambiguous' : 'Reference only'}
              entry={{ key: `${project.id}/member/${i}`, label: member.name, type: 'Job reference', definitionId: member.id, canOpen: !!member.id }} />)}
          </Branch>)}
        </Branch>}
        {groups.map(({ kind, name, definitions }) => definitions.length > 0 && (
          <Branch key={name} entry={{ key: name, label: name, type: 'Definition group' }} tree={tree} initiallyOpen={kind === 'job' || kind === 'workflow' || kind === 'dataflow'} icon={<Folder size={15} />}>
            {kind === 'table' ? [...groupBy(definitions, (table) => table.datastore ?? 'Datastore unavailable')].map(([datastore, tables]) => {
              const key = `tables/${datastore}`;
              return <Branch key={key} entry={{ key, label: datastore, type: 'Datastore group' }} tree={tree} initiallyOpen>
                <TableRows tables={tables} parent={key} tree={tree} />
              </Branch>;
            }) :
            definitions.map((definition) => {
              const entry = { key: definition.id, label: definition.label, type: definitionLabels[definition.kind], definitionId: definition.id, canOpen: true };
              return <DefinitionRow key={definition.id} definition={definition} ancestors={[definition.id]} entry={entry} tree={tree} />;
            })}
          </Branch>
        ))}
        {tree.model.definitions.length === 0 && <li className="tree-empty">No definitions</li>}
      </Branch>
    </ul>
  );
}
