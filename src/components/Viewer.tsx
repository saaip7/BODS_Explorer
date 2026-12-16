import { useSource } from '../source/navigation.tsx';
import { AlertTriangle, ArrowLeft, ChevronRight, FileCode2, PanelLeft, PanelRight, Search, X } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { definitionLabels, nodeLabels } from '../bods/types.ts';
import type { Definition, ExplorerModel, FlowNode, Step } from '../bods/types.ts';
import type { ObjectDetail } from '../bods/inspection.ts';
import type { JobVariable } from '../bods/jobVariables.ts';
import type { Annotation } from '../bods/transformXml.ts';
import { makeDiagram } from '../layout.ts';
import { ExtendedInspector } from './ExtendedInspector.tsx';
import { FlowCanvas } from './FlowCanvas.tsx';
import type { CanvasView } from './FlowCanvas.tsx';
import { DefinitionInspector, Fields, NodeInspector, QueryInspector, StepInspector } from './Inspectors.tsx';
import { useMappings } from './MappingEditor.tsx';
import { JobVariables } from './JobVariables.tsx';
import { ObjectExplorer } from './ObjectExplorer.tsx';
import type { Selection } from './ObjectExplorer.tsx';

interface Tab { id: string; from?: string; field?: number; revision?: number }
interface SearchHit { id: string; label: string; context: string; field?: number }

function items(model: ExplorerModel, annotations?: ReadonlyMap<string, readonly Annotation[]>) {
  const nodes = new Map<string, { node: FlowNode; flow: Definition }>();
  const steps = new Map<string, { step: Step; flow: Definition }>();
  const notes = new Map<string, { annotation: Annotation; flow: Definition }>();
  const hits: SearchHit[] = [];
  for (const definition of model.definitions) {
    hits.push({ id: definition.id, label: definition.label, context: definitionLabels[definition.kind] });
    for (const node of definition.nodes) {
      nodes.set(node.id, { node, flow: definition });
      hits.push({ id: node.id, label: node.label, context: definition.label });
      node.query?.fields.forEach(({ name }, field) => hits.push({ id: node.id, label: name, context: node.label, field }));
    }
    for (const { name } of definition.fields) hits.push({ id: definition.id, label: name, context: definition.label });
    for (const annotation of annotations?.get(definition.id) ?? []) {
      notes.set(annotation.id, { annotation, flow: definition });
      hits.push({ id: annotation.id, label: annotation.label, context: definition.label });
    }
    const blocks = [definition.steps];
    for (const block of blocks) for (const step of block) {
      steps.set(step.id, { step, flow: definition });
      if (step.kind === 'try' || step.kind === 'catch') blocks.push(step.steps);
      if (step.nested) blocks.push(step.nested);
    }
  }
  return { nodes, steps, notes, hits };
}

function AnnotationInspector({ annotation }: { annotation: Annotation }) {
  return <div className="annotation-inspector">
    <p className="object-type">Annotation · Read-only</p>
    <h3>{annotation.label}</h3>
    {annotation.text.state === 'visible' ? <p className="annotation-text">{annotation.text.text}</p>
      : <p className="muted">{annotation.text.state === 'protected' ? 'Annotation text withheld.' : 'Annotation text unavailable.'}</p>}
  </div>;
}

function ResizeHandle({ side, width, resize }: { side: 'left' | 'right'; width: number; resize: (width: number) => void }) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const direction = side === 'left' ? 1 : -1;
  return <div className="resize-handle" role="separator" aria-orientation="vertical" aria-valuemin={175} aria-valuemax={530}
    aria-valuenow={width} aria-label={`Resize ${side === 'left' ? 'object explorer' : 'inspector'}`} tabIndex={0}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      start.current = { x: event.clientX, width };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }}
    onPointerMove={(event) => { if (start.current) resize(start.current.width + direction * (event.clientX - start.current.x)); }}
    onPointerUp={() => { start.current = null; }} onPointerCancel={() => { start.current = null; }}
    onKeyDown={(event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      resize(width + (event.key === 'ArrowRight' ? 1 : -1) * direction * 16);
    }} />;
}

function SearchBox({ hits, open }: { hits: SearchHit[]; open: (id: string, field?: number) => void }) {
  const [term, setTerm] = useState('');
  const search = term.trim().toLocaleLowerCase();
  const matches = search ? hits.filter(({ label }) => label.toLocaleLowerCase().includes(search)) : [];
  const jump = ({ id, field }: SearchHit) => { open(id, field); setTerm(''); };
  return <div className="search-box">
    <Search size={15} aria-hidden="true" />
    <input aria-label="Search objects and fields" placeholder="Search objects and fields" value={term}
      onChange={(event) => setTerm(event.target.value)} onKeyDown={(event) => {
        if (event.key === 'Escape') setTerm('');
        if (event.key === 'Enter' && matches[0]) jump(matches[0]);
      }} />
    {term && <button className="icon-button" aria-label="Clear search" onClick={() => setTerm('')}><X size={14} /></button>}
    {search && <div className="search-results" aria-label="Search results">
      {!matches.length && <p className="muted">No matching objects or fields.</p>}
      {matches.slice(0, 40).map((hit, index) => <button key={index} onClick={() => jump(hit)}><strong>{hit.label}</strong><small>{hit.context}</small></button>)}
      {matches.length > 40 && <p className="muted">Showing 40 of {matches.length} matches. Refine the search to narrow results.</p>}
    </div>}
  </div>;
}

export function Viewer({ filename, model, details, annotations, variables }: {
  filename: string; model: ExplorerModel; details?: ReadonlyMap<string, ObjectDetail>;
  annotations?: ReadonlyMap<string, readonly Annotation[]>;
  variables?: ReadonlyMap<string, readonly JobVariable[]>;
}) {
  const session = useMappings();
  const source = useSource();
  const compact = source && window.innerWidth < 960;
  const cursor = source?.cursor;
  const [views] = useState(() => source ? new Map<string, CanvasView>() : undefined);
  const index = useMemo(() => items(model, annotations), [model, annotations]);
  const first = model.definitions.find(({ kind }) => kind === 'job') ?? model.definitions.find(({ kind }) => kind === 'workflow')
    ?? model.definitions.find(({ kind }) => kind === 'dataflow') ?? model.definitions.find(({ kind }) => kind === 'datastore') ?? model.definitions[0];
  const [tabs, setTabs] = useState<Tab[]>(first ? [{ id: first.id }] : []);
  const [active, setActive] = useState(first?.id ?? 'file');
  const [focused, setFocused] = useState<string>();
  const [variablesOpen, setVariablesOpen] = useState<string>();
  const [treeKey, setTreeKey] = useState(first?.id ?? 'file');
  const [leftOpen, setLeftOpen] = useState(!compact);
  const [rightOpen, setRightOpen] = useState(!compact);
  const [leftWidth, setLeftWidth] = useState(244);
  const [rightWidth, setRightWidth] = useState(268);
  const openSequence = useRef(0);
  const canvasSelections = useRef(new Map<string, string>());

  const describe = (id: string) => {
    const definition = model.definitionsById.get(id);
    const found = index.nodes.get(id);
    const step = index.steps.get(id)?.step;
    const note = index.notes.get(id);
    const detail = details?.get(id);
    if (definition) return { label: definition.label, type: definitionLabels[definition.kind] };
    if (found) return { label: found.node.label, type: detail?.transform ?? nodeLabels[found.node.kind] };
    if (step && detail) return { label: detail.title, type: step.kind === 'script' ? 'Script' : 'Control step' };
    if (note) return { label: note.annotation.label, type: 'Annotation' };
    return { label: filename, type: 'XML export' };
  };

  function activate(id: string, restoreSelection = true) {
    setActive(id);
    setTreeKey(id);
    setFocused(restoreSelection ? canvasSelections.current.get(id) : undefined);
  }

  function open(id: string, field?: number, parent?: string, fromCursor = false) {
    if (source && !fromCursor) {
      const part = index.nodes.get(id)?.node.query ? 'Mapping' : 'Column';
      source.reveal(field === undefined ? { id } : { id, field, part });
    }
    if (id === 'file') { activate(id); return; }
    const from = parent ?? index.nodes.get(id)?.flow.id ?? index.steps.get(id)?.flow.id ?? index.notes.get(id)?.flow.id
      ?? (active !== id && active !== 'file' ? active : undefined);
    const revision = field === undefined ? undefined : ++openSequence.current;
    setTabs((current) => {
      const existing = current.find((tab) => tab.id === id);
      if (existing && field === undefined) return current;
      return existing
        ? current.map((tab) => tab.id === id ? { ...tab, field, revision } : tab)
        : [...current, { id, from, field, revision }];
    });
    activate(id, !fromCursor);
  }

  useLayoutEffect(() => {
    if (!cursor) return;
    const { id, field, part } = cursor;
    const owner = source?.owner(id);
    if (owner && !part && active === id) return;
    if (variables?.has(id) && (part === 'Variable' || part === 'Job default')) {
      open(id, undefined, undefined, true);
      setVariablesOpen(id);
    } else if (owner && !part) {
      open(owner, undefined, undefined, true);
      if (variablesOpen === owner) setVariablesOpen(undefined);
      canvasSelections.current.set(owner, id);
      setFocused(id);
      setTreeKey(owner + '/' + id);
      const detail = details?.get(id);
      if (index.notes.has(id) || detail?.sql || detail?.caseDetail) {
        setRightOpen(true);
        if (compact) setLeftOpen(false);
      }
    } else {
      open(id, field, owner, true);
    }
  }, [cursor]);

  function dismiss(id: string) {
    const position = tabs.findIndex((tab) => tab.id === id);
    const rest = tabs.filter((tab) => tab.id !== id);
    if (variablesOpen === id) setVariablesOpen(undefined);
    setTabs(rest);
    if (active === id) activate(rest[Math.min(position, rest.length - 1)]?.id ?? 'file');
  }

  function selectTree(entry: Selection) {
    const id = entry.callId ?? entry.itemId ?? entry.definitionId;
    if (id) source?.reveal({ id });
    if (variablesOpen && id && source?.owner(id) === variablesOpen) setVariablesOpen(undefined);
    setTreeKey(entry.key);
    setFocused(source && entry.callId ? entry.callId : entry.itemId ?? entry.definitionId);
    if (entry.definitionId && (!compact || (id && details?.has(id)))) {
      setRightOpen(true);
    }
  }

  function openTree(entry: Selection) {
    if (entry.key === 'file') open('file');
    else if (entry.canOpen && entry.definitionId) open(entry.itemId ?? entry.definitionId, undefined, undefined, !!source && !!entry.callId);
  }

  const descriptor = describe(active);
  const definition = model.definitionsById.get(active);
  const nodeView = index.nodes.get(active);
  const stepView = index.steps.get(active);
  const annotationView = index.notes.get(active);
  const activeDetail = details?.get(active);
  const currentTab = tabs.find((tab) => tab.id === active);
  const parent = currentTab?.from;
  const definitionGraph = definition?.kind === 'job' || definition?.kind === 'workflow' || definition?.kind === 'dataflow' ? definition : undefined;
  const diagram = useMemo(() => definitionGraph && makeDiagram(definitionGraph, model.definitionsById, details), [definitionGraph, model.definitionsById, details]);
  const declarations = variables?.get(active);
  const showingVariables = !!declarations && variablesOpen === active;
  const selectedNode = focused ? index.nodes.get(focused)?.node : nodeView?.node;
  const selectedStep = focused ? index.steps.get(focused)?.step : undefined;
  const selectedNote = focused ? index.notes.get(focused) : undefined;
  const selectedDefinition = focused ? model.definitionsById.get(focused) : definition;
  const focusedDetail = focused ? details?.get(focused) : undefined;
  const focusedFlow = focused ? index.nodes.get(focused)?.flow : undefined;
  const diagnosticOwner = focused
    ? index.nodes.get(focused)?.flow.id ?? index.steps.get(focused)?.flow.id ?? selectedNote?.flow.id ?? selectedDefinition?.id
    : nodeView?.flow.id ?? annotationView?.flow.id ?? definition?.id;
  const warnings = diagnosticOwner ? model.diagnostics.filter((item) => item.definitionId === diagnosticOwner &&
    (!selectedNode || !item.nodeId || item.nodeId === selectedNode.id)) : model.diagnostics;
  const clamp = (width: number) => Math.min(530, Math.max(175, width));

  return <>
    <div className="workspace-tools">
      <button className="icon-button" aria-label={leftOpen ? 'Hide Object Explorer' : 'Show Object Explorer'} title="Toggle object explorer" onClick={() => { setLeftOpen(!leftOpen); if (compact) setRightOpen(false); }}><PanelLeft size={17} /></button>
      <button className="file-link" onClick={() => open('file')}><FileCode2 size={15} />{filename}</button>
      <SearchBox hits={index.hits} open={open} />
      <button className="icon-button inspector-toggle" aria-label={rightOpen ? 'Hide Inspector' : 'Show Inspector'} title="Toggle inspector" onClick={() => { setRightOpen(!rightOpen); if (compact) setLeftOpen(false); }}><PanelRight size={17} /></button>
    </div>
    <div className="viewer-grid" style={{ gridTemplateColumns: `${leftOpen ? `minmax(0, min(${leftWidth}px, 34vw)) 5px ` : ''}minmax(0, 1fr)${rightOpen ? ` 5px minmax(0, min(${rightWidth}px, 34vw))` : ''}` }}>
      {leftOpen && <>
        <aside className="explorer-panel" aria-labelledby="explorer-title">
          <h2 id="explorer-title" className="pane-heading">Object Explorer</h2>
          <div className="tree-scroll"><ObjectExplorer filename={filename} model={model} selectedKey={treeKey} onSelect={selectTree} onOpen={openTree} inspectSteps={!!details} /></div>
        </aside>
        <ResizeHandle side="left" width={leftWidth} resize={(width) => setLeftWidth(clamp(width))} />
      </>}
      <main className="main-panel">
        <nav className="tabs" aria-label="Open objects">
          <button className="tab-file" aria-current={active === 'file' ? 'page' : undefined} onClick={() => activate('file')} title="XML export"><FileCode2 size={16} /><span className="visually-hidden">XML export</span></button>
          {tabs.map(({ id }) => <div className="object-tab" key={id} data-active={id === active}>
            <button aria-current={id === active ? 'page' : undefined} onClick={() => { activate(id); source?.reveal({ id }); }}>{describe(id).label}{session?.changes.some(c => c.query === id) && ' · modified'}</button>
            <button className="tab-close" aria-label={`Close tab ${describe(id).label}`} onClick={() => dismiss(id)}><X size={14} /></button>
          </div>)}
        </nav>
        <header className="object-header">
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            {parent && <button className="icon-button" aria-label="Back to parent object" onClick={() => open(parent)}><ArrowLeft size={15} /></button>}
            <button onClick={() => activate('file')}>{filename}</button>
            {parent && <><ChevronRight size={13} /><button onClick={() => open(parent)}>{describe(parent).label}</button></>}
            {active !== 'file' && <><ChevronRight size={13} /><span>{descriptor.type}</span></>}
          </nav>
          <div className="object-heading"><h2>{descriptor.label}</h2>
            {definitionGraph?.kind === 'dataflow' && <span>{definitionGraph.nodes.length} nodes · {definitionGraph.edges.length} edges</span>}
            {nodeView?.node.query && <span>{nodeView.node.query.fields.length} output fields</span>}
          </div>
        </header>
        {declarations && <div className="clause-tabs" aria-label="Job or Workflow view">
          <button aria-pressed={!showingVariables} onClick={() => setVariablesOpen(undefined)}>Control Flow</button>
          <button aria-pressed={showingVariables} onClick={() => setVariablesOpen(active)}>Variables &amp; Parameters ({declarations.length})</button>
        </div>}
        {showingVariables && <JobVariables key={active} owner={active} variables={declarations} />}
        {diagram && !showingVariables && <FlowCanvas key={active} diagram={diagram} views={views} flowId={active} selectedId={focused} annotations={annotations?.get(active)} select={(id) => {
          source?.reveal({ id });
          canvasSelections.current.set(active, id);
          setFocused(id);
          if (!compact || details?.has(id) || index.notes.has(id)) {
            setRightOpen(true);
            if (compact) setLeftOpen(false);
          }
        }}
          open={(id) => open(id, undefined, active, !!source && definitionGraph?.kind !== 'dataflow' && !index.steps.has(id))} />}
        {nodeView?.node.query && <QueryInspector key={`${active}/${currentTab?.revision ?? 0}`} node={nodeView.node}
          flow={nodeView.flow} definitions={model.definitionsById} initialField={currentTab?.field} open={(id) => open(id)} />}
        {nodeView && !nodeView.node.query && <div className="detail-content detail-scroll">
          {!activeDetail?.sql && !activeDetail?.caseDetail && <NodeInspector node={nodeView.node} definitions={model.definitionsById} open={open} transform={activeDetail?.transform} />}
          {activeDetail && <ExtendedInspector data={activeDetail} allDetails={details} node={nodeView.node} flow={nodeView.flow} definitions={model.definitionsById} open={open} />}
        </div>}
        {annotationView && <div className="detail-content detail-scroll"><AnnotationInspector annotation={annotationView.annotation} /></div>}
        {stepView && activeDetail && <div className="detail-content detail-scroll">
          {!activeDetail.script && <StepInspector step={stepView.step} open={open} extended />}
          <ExtendedInspector data={activeDetail} definitions={model.definitionsById} open={open} />
        </div>}
        {definition && !definitionGraph && <div className="detail-scroll">
          {!activeDetail?.script && <DefinitionInspector definition={definition} definitions={model.definitionsById} open={open} />}
          {activeDetail && <div className="detail-content"><ExtendedInspector data={activeDetail} definitions={model.definitionsById} open={open} /></div>}
        </div>}
        {active === 'file' && <div className="detail-content detail-scroll">
          <p className="muted">Repository {model.repositoryVersion ?? 'unknown'} · Product {model.productVersion ?? 'unknown'}</p>
          <h3>Export contents</h3>
          {!model.definitions.length && <p>No object definitions in this export.</p>}
          <ul className="definition-list">{model.definitions.map((entry) => <li key={entry.id}><button className="inline-link" onClick={() => open(entry.id)}>
            {entry.label}</button><small>{definitionLabels[entry.kind]}</small></li>)}</ul>
        </div>}
      </main>
      {rightOpen && <>
        <ResizeHandle side="right" width={rightWidth} resize={(width) => setRightWidth(clamp(width))} />
        <aside className="inspector-panel" aria-label="Object Inspector">
          <h2 className="pane-heading">Inspector</h2>
          <div className="inspector-scroll">
            {selectedNote && <AnnotationInspector annotation={selectedNote.annotation} />}
            {selectedNode && !(focusedDetail ?? activeDetail)?.sql && !(focusedDetail ?? activeDetail)?.caseDetail && <NodeInspector node={selectedNode} definitions={model.definitionsById} open={open} transform={(focusedDetail ?? activeDetail)?.transform} />}
            {selectedStep && <StepInspector step={selectedStep} open={open} extended={!!focusedDetail} />}
            {focusedDetail && <ExtendedInspector data={focusedDetail} allDetails={details} node={selectedNode} flow={focusedFlow} definitions={model.definitionsById} open={open} />}
            {selectedDefinition && <><p className="object-type">{definitionLabels[selectedDefinition.kind]}</p><h3 className="inspector-title">{selectedDefinition.label}</h3>
              {selectedDefinition.id !== active && <button className="inline-link" onClick={() => open(selectedDefinition.id)}>Open object</button>}
              {variables?.has(selectedDefinition.id) ? <button className="inline-link" onClick={() => {
                open(selectedDefinition.id);
                setVariablesOpen(selectedDefinition.id);
              }}>Variables &amp; Parameters</button> : (selectedDefinition.kind === 'job' || selectedDefinition.kind === 'workflow') && <>
                <h4>Declared variables</h4>{selectedDefinition.fields.length
                  ? <Fields fields={selectedDefinition.fields} /> : <p className="muted">No variable declarations in this export.</p>}
              </>}
              {focused && selectedDefinition.id !== active && ['datastore', 'table', 'fileFormat', 'scriptFunction', 'unknown'].includes(selectedDefinition.kind)
                && <DefinitionInspector definition={selectedDefinition} definitions={model.definitionsById} open={(id) => open(id)} />}
            </>}
            {!selectedNode && !selectedStep && !selectedNote && !annotationView && !selectedDefinition && <p className="muted">Select an object to inspect it.</p>}
            {warnings.length > 0 && <details className="warning-list" open>
              <summary><AlertTriangle size={15} /> Warnings ({warnings.length})</summary>
              <ul>{warnings.map(({ code, message, definitionId, nodeId }, indexInList) =>
                <li key={indexInList}><small>{code}</small>{!diagnosticOwner && (nodeId || definitionId) && <strong>{describe(nodeId ?? definitionId!).label}</strong>}{message}</li>)}</ul>
            </details>}
          </div>
        </aside>
      </>}
    </div>
    <footer className="status-bar"><span title={session?.editor?.fileIssue}>Local XML · {session?.editor?.previewOnly ? 'Mapping preview only' : session?.active ? 'Experimental mapping editor'
      : session?.editor?.fileIssue ? 'Read-only' : 'View mode'}</span><span>{descriptor.label}</span>
      <button onClick={() => setRightOpen(true)}>{warnings.length ? `${warnings.length} viewer warnings` : 'No viewer warnings'}</button>
    </footer>
  </>;
}
