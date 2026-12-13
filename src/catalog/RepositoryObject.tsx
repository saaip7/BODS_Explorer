import { useMemo } from 'react';
import { makeDiagram } from '../layout.ts';
import { FlowCanvas } from '../components/FlowCanvas.tsx';
import { DefinitionInspector, NodeInspector, Properties, QueryInspector, StepInspector } from '../components/Inspectors.tsx';
import { catalogIndexName } from './safety.ts';
import { referenceName, resolutionLabels } from './browse.ts';
import type { CatalogView, Link } from './browse.ts';
import { rowKey, targetInfo } from './hierarchy.ts';
import type { Hierarchy, Target } from './hierarchy.ts';
import type { Snapshot } from './types.ts';

export type Section = 'Columns' | 'Keys' | 'Where Used' | 'Details';
interface Props {
  snapshot: Snapshot;
  view: CatalogView;
  hierarchy: Hierarchy;
  target: Target;
  open: (target: Target, section?: Section) => void;
  section: Section;
  setSection: (section: Section) => void;
  focused?: string;
  select: (child: string) => void;
  importXml: () => void;
}
const definition = (id: string, child?: string): Target => ({ kind: 'definition', id, child });
function follow(link: Link): Target {
  return link.resolution.status === 'available' ? definition(link.resolution.id) : { kind: 'occurrence', id: link.id };
}

function Relationships({ links, open }: { links: readonly Link[]; open: Props['open'] }) {
  return links.length ? <ul className="definition-list">
    {links.map(link => <li key={link.id}><button className="inline-link" onClick={() => open(follow(link))}>{referenceName(link.reference)}</button>
      <small>{link.role} · {resolutionLabels[link.resolution.status]}</small></li>)}
  </ul> : <p className="muted">No supported direct references retained.</p>;
}
function WhereUsed({ view, id, open }: { view: CatalogView; id: string; open: Props['open'] }) {
  const occurrences = view.reverse.get(id) ?? [];
  const unresolved = view.unresolved.get(id) ?? [];
  const owners = new Map<string, Link[]>();
  for (const link of occurrences) {
    const list = owners.get(link.ownerId) ?? [];
    list.push(link);
    owners.set(link.ownerId, list);
  }
  return <section className="detail-content"><h3>Direct Where Used</h3>
    <p>{occurrences.length} resolved occurrences across {owners.size} definitions. Counts cover supported imported metadata in this profile.</p>
    {[...owners].map(([owner, links]) => <details className="table-group" key={owner} open>
      <summary>{view.definitions.get(owner)?.label} · {links.length} occurrences</summary>
      <ul>{links.map(link => <li key={link.id}><button className="inline-link" onClick={() => {
        const node = view.definitions.get(owner)?.nodes.some(node => node.id === link.child);
        open(node ? definition(owner, link.child) : { kind: 'definition', id: owner, focus: link.child });
      }}>{link.role} · {link.label}</button> <small>{link.child?.split('/').at(-1) ?? 'Direct membership'}</small></li>)}</ul>
    </details>)}
    {!!unresolved.length && <><h4>Unresolved candidate occurrences ({unresolved.length})</h4>
      <ul className="definition-list">{unresolved.map(link => <li key={link.id}>
        <button className="inline-link" onClick={() => open({ kind: 'occurrence', id: link.id })}>{view.definitions.get(link.ownerId)?.label} · {link.role}</button>
        <small>{view.conflicts.has(link.ownerId) ? 'Conflicting caller' : resolutionLabels[link.resolution.status]}</small>
      </li>)}</ul></>}
  </section>;
}
function TableColumns({ fields, selected, onlyKeys }: { fields: Snapshot['records'][number]['content']['fields']; selected?: number; onlyKeys?: boolean }) {
  const rows = fields.map((field, index) => ({ field, index })).filter(({ field }) => !onlyKeys || field.key !== null && !/^(false|no|0)$/i.test(field.key));
  return <div className="table-scroll"><table className="field-table repository-columns">
    <thead><tr>{['#','Column','Type','Length','Precision','Scale','Nullable','Key'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody>{rows.map(({ field, index }) => <tr key={index} data-selected={selected === index || undefined}>
      <td>{index + 1}</td><th scope="row">{field.name}</th><td>{field.datatype ?? 'Unknown'}</td><td>{field.size ?? 'Unknown'}</td>
      <td>{field.precision ?? 'Unknown'}</td><td>{field.scale ?? 'Unknown'}</td>
      <td>{field.nullable === null ? 'Unknown' : /^(1|yes|true)$/i.test(field.nullable) ? 'Yes' : 'No'}</td><td>{field.key ?? 'Unknown'}</td>
    </tr>)}</tbody>
  </table>{!rows.length && <p>{onlyKeys ? 'No positive key evidence retained.' : 'No columns retained for this definition.'}</p>}</div>;
}
function GroupTables({ props, datastore, owner }: { props: Props; datastore: string | null; owner?: string | null }) {
  const groups = props.hierarchy.groups.get(datastore) ?? new Map();
  const entries = owner === undefined ? [...groups] : [...groups].filter(([item]) => item === owner);
  return <div className="detail-content">
    {!entries.length && <p>No table definitions are registered under this logical datastore.</p>}
    {entries.map(([schema, data]) => <details className="table-group" key={rowKey(schema)} open={owner !== undefined || entries.length < 5}>
      <summary>{schema ?? 'Owner unknown'} · {data.ids.length} definitions · {data.references.length} unresolved occurrences</summary>
      <ul>{data.ids.map((id: string) => <li key={id}><button className="inline-link" onClick={() => props.open(definition(id))}>{props.view.entries.get(id)?.content.name}</button>
        <small>{props.view.entries.get(id)?.content.fields.length} columns {props.view.conflicts.has(id) ? '· Conflict' : ''}</small></li>)}</ul>
      <Relationships links={data.references} open={props.open} />
    </details>)}
  </div>;
}

export function RepositoryObject(props: Props) {
  const { view, target, open, section, setSection, focused, select } = props;
  const item = targetInfo(view, target);
  const def = target.kind === 'definition' ? view.definitions.get(target.id) : undefined;
  const content = target.kind === 'definition' ? view.entries.get(target.id)?.content : undefined;
  const node = target.kind === 'definition' ? def?.nodes.find(child => child.id === target.child) : undefined;
  const graph = def && !node && ['job','workflow','dataflow'].includes(def.kind) ? def : undefined;
  const diagram = useMemo(() => graph && makeDiagram(graph, view.definitions), [graph, view.definitions]);
  const jump = (id: string) => view.definitions.has(id) ? open(definition(id)) : def && open(definition(def.id, id));
  const link = target.kind === 'occurrence' ? view.occurrences.get(target.id) : undefined;
  const conflict = (target.kind === 'conflict' || target.kind === 'definition') ? view.conflicts.get(target.id) : undefined;
  const recordLinks = def ? view.links.get(def.id) ?? [] : [];
  const tabSections: Section[] = content?.kind === 'table' && !node ? ['Columns','Keys','Where Used','Details'] : ['Details','Where Used'];
  return <section className="repository-object" aria-label="Reference object">
    <header className="object-header">
      <nav className="breadcrumbs" aria-label="Reference breadcrumb">Repository / {props.snapshot.profileLabel} / {item.path}</nav>
      {node && def && <button className="inline-link" onClick={() => open(definition(def.id))}>Back to {def.label}</button>}
      <div className="object-heading"><h2>{item.label}</h2>
        <span>{conflict ? 'Conflict' : content ? 'Registered' : target.kind === 'schema' ? 'Derived schema group' : 'Reference only'} · Read-only
          {content && ` · ${content.coverage.fields} field coverage`}</span></div>
    </header>
    {def && !node && <div className="clause-tabs" aria-label="Reference details">
      {tabSections.map(tab => <button key={tab} aria-pressed={section === tab} onClick={() => setSection(tab)}>{tab}</button>)}
    </div>}
    {conflict && <div className="catalog-banner">Unresolved conflict · {conflict.alternatives.length} alternative fingerprints.
      Dependency lookup is suspended for this identity.</div>}
    {section === 'Where Used' && def ? <div className="detail-scroll"><WhereUsed view={view} id={def.id} open={open} /></div>
      : diagram ? <FlowCanvas key={def!.id} diagram={diagram} selectedId={focused} select={select} open={id => {
        if (view.definitions.has(id) || def?.nodes.some(n => n.id === id)) jump(id);
        else {
          const occurrence = recordLinks.find(link => link.child === id);
          if (occurrence) open(follow(occurrence));
        }
      }} />
      : node?.query && def ? <QueryInspector key={`${node.id}/${target.kind === 'definition' ? target.field ?? '' : ''}`}
          node={node} flow={def} definitions={view.definitions} initialField={target.kind === 'definition' ? target.field : undefined} open={jump} />
      : <div className="detail-scroll">
        {node && <div className="detail-content"><NodeInspector node={node} definitions={view.definitions} open={jump} /></div>}
        {content?.kind === 'table' && !node && target.kind === 'definition' && <div className="detail-content">
          {section === 'Keys' ? <><p>Only explicit key evidence is shown. Missing evidence does not establish that a column has no key.</p>
            <TableColumns fields={content.fields} onlyKeys /><h4>Retained indexes</h4>
            <Properties properties={content.properties.filter(property => catalogIndexName.test(property.name))} /></>
            : section === 'Details' ? <><h3>Definition details</h3><p>{item.path} · XML tag {content.tag}</p><Relationships links={recordLinks} open={open} /></>
            : <TableColumns fields={content.fields} selected={target.field} />}
        </div>}
        {content?.kind === 'project' && <div className="detail-content"><h3>Member Jobs ({content.members.length})</h3>
          <Relationships links={recordLinks} open={open} />
          {content.members.some(member => !member.name) && <p>Some member names were withheld or absent. Reimport the approved source to recover names missing from older snapshots.</p>}
        </div>}
        {content?.kind === 'datastore' && <GroupTables props={props} datastore={content.name} />}
        {target.kind === 'group' && <GroupTables props={props} datastore={target.datastore} />}
        {target.kind === 'schema' && <GroupTables props={props} datastore={target.datastore} owner={target.owner} />}
        {content && def && !node && !['project','datastore','table'].includes(content.kind) &&
          <DefinitionInspector definition={def} definitions={view.definitions} open={jump} />}
        {link && <div className="detail-content"><h3>{link.role} reference</h3>
          <p>{referenceName(link.reference)} · {resolutionLabels[link.resolution.status]}</p>
          <button className="inline-link" onClick={() => open(definition(link.ownerId, view.definitions.get(link.ownerId)?.nodes.some(n => n.id === link.child) ? link.child : undefined))}>Open occurrence owner</button>
          <p>Check the scoped identity or import an approved native export. An absent record does not prove live nonexistence.</p>
          <button className="button secondary" onClick={props.importXml}>Import approved metadata</button>
        </div>}
        {conflict && <div className="detail-content"><h3>Conflict evidence</h3>
          {view.entries.has(conflict.key) && <button className="inline-link" onClick={() => open(definition(conflict.key))}>Inspect retained definition</button>}
          <ul className="definition-list">{conflict.alternatives.map(alt => <li key={alt.fingerprint}>
            <code>{alt.fingerprint.slice(0,12)}</code><small>{alt.sources.map(source => source.sourceLabel).join(', ')}</small>
          </li>)}</ul>
          <button className="button secondary" onClick={props.importXml}>Review approved source</button>
        </div>}
      </div>}
  </section>;
}
export function RepositoryInspector(props: Props & { add: (id: string) => void; reveal: (target: Target) => void; remove: (id: string) => void; locked: boolean }) {
  const { view, target, open, focused } = props;
  const item = targetInfo(view, target);
  const key = target.kind === 'definition' || target.kind === 'conflict' ? target.id : undefined;
  const record = key ? view.entries.get(key) : undefined;
  const def = key ? view.definitions.get(key) : undefined;
  const node = def?.nodes.find(n => n.id === focused || target.kind === 'definition' && n.id === target.child);
  const stepBlocks = def ? [def.steps] : [];
  for (const block of stepBlocks) for (const step of block) if (step.kind === 'try' || step.kind === 'catch') stepBlocks.push(step.steps);
  const selectedStep = stepBlocks.flatMap(block => block).find(s => s.id === focused);
  const links = key ? view.links.get(key) ?? [] : [];
  return <>
    <p className="object-type">Reference repository · r{props.snapshot.revision}</p>
    <h3 className="inspector-title">{item.label}</h3><p className="muted">{item.path}</p>
    {target.kind === 'schema' && <p>Derived owner grouping. This is not a native schema definition.</p>}
    {target.kind === 'group' && <p>Logical grouping only. No approved Datastore definition is registered.</p>}
    {node && <NodeInspector node={node} definitions={view.definitions} open={id => open(view.definitions.has(id) ? definition(id) : definition(key!, id))} />}
    {selectedStep && <StepInspector step={selectedStep} open={id => open(definition(id))} />}
    {focused && !node && links.find(link => link.child === focused) && <Relationships links={links.filter(link => link.child === focused)} open={open} />}
    {record && key && <>
      <h4>Coverage</h4><dl className="properties">{Object.entries(record.content.coverage).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {record.content.table?.databaseWithheld && <p className="muted">Database discriminator withheld.</p>}
      <h4>Approved provenance</h4><ul className="definition-list">{record.sources.map(source => <li key={source.importId}><span>{source.sourceLabel}</span><small>{source.importedAt.slice(0,10)}</small></li>)}</ul>
      <div className="reference-actions">
        <button className="button primary" disabled={view.conflicts.has(key)} onClick={() => props.add(key)}>Add to AI Context</button>
        <button className="tool-button" onClick={() => open(definition(key), 'Where Used')}>Where Used</button>
        <button className="tool-button" disabled={props.locked} onClick={() => props.remove(key)}>Remove Object</button>
      </div>
      <details><summary>Direct dependencies ({links.length})</summary><Relationships links={links} open={open} /></details>
    </>}
    {target.kind === 'conflict' && !record && <button className="tool-button" disabled={props.locked} onClick={() => props.remove(target.id)}>Remove conflict</button>}
    <button className="tool-button" onClick={() => props.reveal(target)}>Reveal in Tree</button>
  </>;
}
