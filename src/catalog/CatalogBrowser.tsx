import { useEffect, useMemo, useState } from 'react';
import { makeDiagram } from '../layout.ts';
import { FlowCanvas } from '../components/FlowCanvas.tsx';
import { DefinitionInspector, Fields, NodeInspector, QueryInspector, StepInspector } from '../components/Inspectors.tsx';
import { catalogView, referenceName, resolutionLabels } from './browse.ts';
import type { Link } from './browse.ts';
import { catalogKinds, catalogLabels, qualified } from './types.ts';
import type { Snapshot } from './types.ts';

const PAGE = 50;
interface Selection { id: string; child?: string; field?: number }

export function CatalogBrowser({ snapshot, remove, locked, target }: {
  snapshot: Snapshot; remove: (key: string) => void; locked: boolean; target?: { id: string; sequence: number };
}) {
  const view = useMemo(() => catalogView(snapshot), [snapshot]);
  const [selection, setSelection] = useState<Selection>();
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState('all');
  const [owner, setOwner] = useState('');
  const [scope, setScope] = useState('definitions');
  const [page, setPage] = useState(0);
  const [sequence, setSequence] = useState(0);
  const [focused, setFocused] = useState<string>();
  useEffect(() => {
    if (target) {
      setSelection({ id: target.id });
      setFocused(undefined);
    }
  }, [target]);
  const open = (id: string) => { setSelection({ id }); setFocused(undefined); };
  const choose = (hit: Selection) => { setSelection(hit); setFocused(undefined); setSequence(i => i + 1); };
  const active = selection && view.definitions.get(selection.id);
  const record = selection && view.entries.get(selection.id);
  const conflict = selection && view.conflicts.get(selection.id);
  const node = active?.nodes.find(n => n.id === selection?.child);
  const graph = active && !node && (active.kind === 'job' || active.kind === 'workflow' || active.kind === 'dataflow') ? active : undefined;
  const diagram = useMemo(() => graph && makeDiagram(graph, view.definitions), [graph, view.definitions]);
  const selectedNode = active?.nodes.find(n => n.id === focused);
  const selectedStep = useMemo(() => {
    if (!graph || !focused) return;
    const blocks = [graph.steps];
    for (const block of blocks) for (const step of block) {
      if (step.id === focused) return step;
      if (step.kind === 'try' || step.kind === 'catch') blocks.push(step.steps);
    }
  }, [graph, focused]);
  const owners = useMemo(() => [...new Set(snapshot.records.flatMap(entry => entry.content.table?.owner ?? []))].sort(), [snapshot]);
  const search = term.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    const contains = (value: string) => !search || value.toLocaleLowerCase().includes(search);
    const ownerMatches = (id: string) => !owner || view.entries.get(id)?.content.table?.owner === owner;
    if (scope === 'references') return [...view.links.values()].flat().filter(link =>
      (!search || contains(`${referenceName(link.reference)} ${link.label} ${link.reference?.kind ?? ''}`))
      && (filter === 'all' || link.reference?.kind === filter)
      && (!owner || link.reference?.kind === 'table' && link.reference.owner === owner))
      .map((link, index) => ({ key: String(index), link }));
    if (scope === 'conflicts') return snapshot.conflicts.flatMap(group => {
      const parts = JSON.parse(group.key) as (string | null)[];
      const label = parts.slice(1).map(p => p ?? 'Unknown').join(' / ');
      const groupOwner = parts[0] === 'table' ? parts[2] : null;
      return contains(label) && (filter === 'all' || parts[0] === filter) && (!owner || owner === groupOwner)
        ? [{ key: group.key, hit: { id: group.key, label, context: group.ambiguous ? 'Ambiguous identity' : 'Conflict' } }] : [];
    });
    return view.hits.filter(hit => hit.search.includes(search) && (search || hit.field === undefined && (!hit.child || filter === 'query'))
      && (filter === 'all' || hit.kind === filter) && ownerMatches(hit.id))
      .map((hit, index) => ({ key: String(index), hit }));
  }, [filter, owner, scope, search, snapshot.conflicts, view]);
  const pages = Math.max(1, Math.ceil(matches.length / PAGE));
  const currentPage = Math.min(page, pages - 1);
  const label = record ? qualified(record.content) : selection ? (JSON.parse(selection.id) as string[]).at(-1) : null;
  const related = active ? view.links.get(active.id) ?? [] : [];
  const follow = (link: Link) => open(link.resolution.status === 'available' ? link.resolution.id : link.ownerId);
  return <div className="catalog-grid">
    <aside className="catalog-list" aria-label="Catalog objects">
      <label>Search catalog objects and columns<input value={term} onChange={e => { setTerm(e.target.value); setPage(0); }}
        onKeyDown={e => {
          const first = matches[0];
          if (e.key === 'Enter' && first) {
            if ('hit' in first) choose(first.hit);
            else follow(first.link);
          }
        }} placeholder="Object, table, or column name" /></label>
      <div className="catalog-filters">
        <label>Records<select value={scope} onChange={e => { setScope(e.target.value); setPage(0); }}>
          <option value="definitions">Definitions</option><option value="references">References</option><option value="conflicts">Conflicts</option>
        </select></label>
        <label>Kind<select value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }}>
          <option value="all">All kinds</option><option value="query">Query</option>
          {catalogKinds.map(kind => <option value={kind} key={kind}>{catalogLabels[kind]}</option>)}
        </select></label>
        <label>Owner / schema<select value={owner} onChange={e => { setOwner(e.target.value); setPage(0); }}>
          <option value="">All owners</option>{owners.map(name => <option key={name}>{name}</option>)}
        </select></label>
      </div>
      <p role="status" className="muted">{matches.length} {search ? 'matches' : scope}</p>
      <ul className="catalog-results">
        {matches.slice(currentPage * PAGE, (currentPage + 1) * PAGE).map(row => 'hit' in row
          ? <li key={row.key}><button className="tree-row" aria-current={selection?.id === row.hit.id && selection.child === ('child' in row.hit ? row.hit.child : undefined) || undefined}
              onClick={() => choose(row.hit)}><strong>{row.hit.label}</strong><small>{row.hit.context}</small></button></li>
          : <li key={row.key}><button className="tree-row" onClick={() => follow(row.link)}>
              <strong>{referenceName(row.link.reference)}</strong><small>{row.link.label} · {resolutionLabels[row.link.resolution.status]}</small>
            </button></li>)}
      </ul>
      {pages > 1 && <div className="catalog-pagination">
        <button className="tool-button" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span>{currentPage + 1} / {pages}</span>
        <button className="tool-button" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next</button>
      </div>}
    </aside>
    <main className="catalog-object main-panel">
      {!selection || !active && !conflict ? <div className="detail-content">
        <h2>Catalog contents</h2>
        <p>{snapshot.records.length ? 'Select a definition or search for an object or column.' : 'Import approved XML exports to add definitions to this profile.'}</p>
      </div> : <>
        <header className="object-header">
          {node && active && <button className="inline-link" onClick={() => open(active.id)}>Back to {active.label}</button>}
          <div className="object-heading"><h2>{node?.label ?? label}</h2>
            <span>{node?.query ? 'Query' : record ? catalogLabels[record.content.kind] : 'Conflict'} · Read-only</span>
          </div>
        </header>
        {conflict && <p className="catalog-banner" role="status">{conflict.ambiguous ? 'Ambiguous identity' : 'Conflicting versions'}.
          Dependency links are paused for this definition. {conflict.alternatives.length} alternative fingerprint(s) retained.</p>}
        {diagram && <FlowCanvas key={graph!.id} diagram={diagram} selectedId={focused} select={setFocused}
          open={id => view.definitions.has(id) ? open(id) : choose({ id: graph!.id, child: id })} />}
        {node?.query && active && <QueryInspector key={`${node.id}/${sequence}`} node={node} flow={active} definitions={view.definitions}
          initialField={selection.field} open={id => view.definitions.has(id) ? open(id) : choose({ id: active.id, child: id })} />}
        {node && !node.query && <div className="detail-content"><NodeInspector node={node} definitions={view.definitions} open={open} />
          {selection.field !== undefined && <p>Selected column · {node.fields[selection.field]?.name}</p>}</div>}
        {record && active && !graph && !node && (record.content.kind === 'project'
          ? <div className="detail-content"><h3>Project membership</h3><p>{related.length
              ? `${related.length} explicit job reference(s). Membership identity is unavailable in the supported parser.`
              : 'No supported job membership is available in this definition.'}</p></div>
          : <DefinitionInspector definition={active} definitions={view.definitions} open={open} />)}
        {selection.field !== undefined && !node && active?.fields[selection.field] && <div className="detail-content">
          <h3>Selected column</h3><Fields fields={[active.fields[selection.field]!]} /></div>}
        <details className="catalog-detail" open={!diagram && !node}>
          <summary>References, coverage and provenance</summary>
          <div className="detail-content">
            {selectedNode && <NodeInspector node={selectedNode} definitions={view.definitions} open={id =>
              view.definitions.has(id) ? open(id) : choose({ id: active!.id, child: id })} />}
            {selectedStep && <StepInspector step={selectedStep} open={open} />}
            {!!graph?.fields.length && <><h3>Declared variables</h3><Fields fields={graph.fields} /></>}
            {!!related.length && <><h3>Direct dependencies</h3><ul className="definition-list">
              {related.map((link, i) => <li key={i}>
                {link.resolution.status === 'available'
                  ? <button className="inline-link" onClick={() => follow(link)}>{referenceName(link.reference)}</button>
                  : <span>{referenceName(link.reference)}</span>}
                <small>{link.label} · {resolutionLabels[link.resolution.status]}{link.resolution.status !== 'available' ? ' · Reference only' : ''}</small>
              </li>)}</ul></>}
            {record && <><h3>Available metadata</h3><p>{record.content.tag} · {record.content.table?.databaseWithheld && 'Database discriminator withheld · '}
              {Object.entries(record.content.coverage).map(([part, value]) => `${part} ${value}`).join(' · ')}</p>
              <h3>Approved sources</h3><ul className="definition-list">{record.sources.map(source => <li key={source.importId}>
                <span>{source.sourceLabel}</span><small>{source.importedAt} · Product {source.productVersion ?? 'unknown'}</small>
              </li>)}</ul></>}
            {conflict && <ul className="definition-list">{conflict.alternatives.map(alt => <li key={alt.fingerprint}>
              <code>{alt.fingerprint.slice(0, 12)}</code><small>{alt.sources.map(source => source.sourceLabel).join(', ')}</small>
            </li>)}</ul>}
            <button className="button secondary" disabled={locked} onClick={() => remove(selection.id)}>Remove Object</button>
          </div>
        </details>
      </>}
    </main>
  </div>;
}
