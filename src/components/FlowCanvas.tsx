import { CircleHelp, Database, FileText, GitBranch, GitMerge, Maximize, Minimize, Minus, Plus, Scan, StickyNote, Workflow } from 'lucide-react';
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { annotationSize, graphNodeSize, layoutAnnotations, layoutDiagram, nodeSize, portHeight } from '../layout.ts';
import type { Connector, Diagram, Point } from '../layout.ts';
import type { Annotation } from '../bods/transformXml.ts';
import { ReferenceIndicator } from '../repository/presentation.tsx';

type Viewport = Point & { zoom: number };
export interface CanvasMemory {
  signature?: string;
  positions?: Map<string, Point>;
  viewport?: Viewport;
  manual?: boolean;
  showAnnotations?: boolean;
}
const initialViewport = { x: 0, y: 0, zoom: 1 };
const noAnnotations: readonly Annotation[] = [];

function pathBetween(from: Point, to: Point, vertical: boolean, shift: number, self: boolean, portOffset?: number) {
  const { width, height } = nodeSize;
  if (self) {
    const x = from.x + width;
    const y = from.y + (portOffset ?? height / 2 + shift);
    return `M${x},${y} C${x + 68},${y} ${x + 68},${from.y - 38} ${x - 25},${from.y - 38} S${from.x},${from.y - 24} ${from.x},${y}`;
  }
  if (vertical) {
    const start = { x: from.x + width / 2 + shift, y: from.y + height };
    const end = { x: to.x + width / 2 + shift, y: to.y };
    const bend = (start.y + end.y) / 2;
    return `M${start.x},${start.y} C${start.x},${bend} ${end.x},${bend} ${end.x},${end.y}`;
  }
  const start = { x: from.x + width, y: from.y + (portOffset ?? height / 2 + shift) };
  const end = { x: to.x, y: to.y + height / 2 + shift };
  const bend = start.x + Math.max(44, (end.x - start.x) / 2);
  return `M${start.x},${start.y} C${bend},${start.y} ${end.x - Math.max(44, (end.x - start.x) / 2)},${end.y} ${end.x},${end.y}`;
}

function edgeLanes(edges: Connector[]): Map<string, number> {
  const grouped = new Map<string, string[]>();
  for (const edge of edges) {
    const key = `${edge.source}:${edge.target}`;
    const group = grouped.get(key) ?? [];
    group.push(edge.id);
    grouped.set(key, group);
  }
  return new Map([...grouped.values()].flatMap((ids) => ids.map((id, index) =>
    [id, (index - (ids.length - 1) / 2) * Math.min(9, 44 / ids.length)] as const,
  )));
}

function iconFor(tone: string) {
  if (tone === 'source' || tone === 'databaseTarget') return Database;
  if (tone === 'fileSource' || tone === 'fileTarget' || tone === 'script') return FileText;
  if (tone === 'merge') return GitMerge;
  if (tone === 'try' || tone === 'catch' || tone === 'case') return GitBranch;
  return tone === 'unknown' ? CircleHelp : Workflow;
}

export function FlowCanvas({ diagram, selectedId, select, open, memory, annotations = noAnnotations }: {
  diagram: Diagram;
  selectedId?: string;
  select: (id: string) => void;
  open: (id: string) => void;
  memory?: CanvasMemory;
  annotations?: readonly Annotation[];
}) {
  const automatic = useMemo(() => layoutDiagram(diagram), [diagram]);
  const lanes = useMemo(() => edgeLanes(diagram.edges), [diagram.edges]);
  const [positions, setPositions] = useState(automatic.positions);
  const [showNotes, setShowNotes] = useState(memory?.showAnnotations ?? true);
  const notesVisible = useRef(showNotes);
  const notePositions = useMemo(() => layoutAnnotations(annotations, diagram, positions), [annotations, diagram, positions]);
  const portOffsets = useMemo(() => new Map(diagram.nodes.flatMap(item => (item.ports ?? []).map((port, index) =>
    [port.id, nodeSize.height + portHeight * (index + 0.5)] as const))), [diagram]);
  const [viewport, setViewport] = useState<Viewport>(initialViewport);
  const [full, setFull] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const nativeFullscreen = useRef(false);
  const fitOnResize = useRef(true);
  const drag = useRef<{ pointer: number; start: Point; origin: Point; nodeId?: string; zoom: number } | null>(null);
  const marker = useId();
  const signature = useMemo(() => JSON.stringify([diagram.nodes.map(n => n.id), diagram.edges.map(e => [e.source, e.target])]), [diagram]);
  const lastFull = useRef(false);

  function fit(layout = positions) {
    const rect = surface.current?.getBoundingClientRect();
    if (!rect) return;
    const size = { width: rect.width || 960, height: rect.height || 560 };
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    function include(point: Point, bounds: { width: number; height: number }) {
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x + bounds.width);
      bottom = Math.max(bottom, point.y + bounds.height);
    }
    for (const item of diagram.nodes) {
      const point = layout.get(item.id);
      if (point) include(point, graphNodeSize(item));
    }
    if (notesVisible.current) for (const point of layoutAnnotations(annotations, diagram, layout).values()) include(point, annotationSize);
    if (!Number.isFinite(left)) return;
    const zoom = Math.min(1.12, Math.max(0.008, Math.min((size.width - 72) / (right - left), (size.height - 68) / (bottom - top))));
    setViewport({ x: (size.width - (left + right) * zoom) / 2, y: (size.height - (top + bottom) * zoom) / 2, zoom });
  }

  useLayoutEffect(() => {
    if (memory?.signature === signature && memory.positions && memory.viewport) {
      setPositions(memory.positions);
      setViewport(memory.viewport);
      fitOnResize.current = !memory.manual;
    } else {
      fitOnResize.current = true;
      setPositions(automatic.positions);
      fit(automatic.positions);
    }
    const element = surface.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => { if (fitOnResize.current) fit(automatic.positions); });
    observer.observe(element);
    return () => observer.disconnect();
  }, [automatic, signature, memory, annotations]);

  useEffect(() => {
    if (memory) Object.assign(memory, { signature, positions, viewport, manual: !fitOnResize.current });
  }, [memory, signature, positions, viewport]);

  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoomAt(event.deltaY < 0 ? 1.14 : 1 / 1.14, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  useLayoutEffect(() => {
    if (lastFull.current !== full) { lastFull.current = full; fit(); }
  }, [full]);
  useEffect(() => {
    if (!full) return;
    const key = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') leaveFullscreen(); };
    const change = () => {
      if (document.fullscreenElement === frame.current) nativeFullscreen.current = true;
      else if (nativeFullscreen.current) {
        nativeFullscreen.current = false;
        setFull(false);
      }
    };
    document.addEventListener('fullscreenchange', change);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('fullscreenchange', change);
      window.removeEventListener('keydown', key);
    };
  }, [full]);

  function leaveFullscreen() {
    setFull(false);
    nativeFullscreen.current = false;
    if (document.fullscreenElement === frame.current) void document.exitFullscreen?.().catch(() => {});
  }

  function toggleFullscreen() {
    if (full) { leaveFullscreen(); return; }
    setFull(true);
    void frame.current?.requestFullscreen?.().catch(() => {});
  }

  function zoomAt(factor: number, point?: Point) {
    const rect = surface.current?.getBoundingClientRect();
    if (!rect) return;
    fitOnResize.current = false;
    const anchor = point ?? { x: (rect.width || 960) / 2, y: (rect.height || 560) / 2 };
    setViewport(({ x, y, zoom }) => {
      const next = Math.max(0.008, Math.min(2.8, zoom * factor));
      return { zoom: next, x: anchor.x - (anchor.x - x) * next / zoom, y: anchor.y - (anchor.y - y) * next / zoom };
    });
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.button !== 1) return;
    if (event.target instanceof Element && event.target.closest('[data-annotation]')) return;
    const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-node]') : null;
    const nodeId = target?.dataset.node;
    const origin = (nodeId && positions.get(nodeId)) || viewport;
    drag.current = { pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin, nodeId, zoom: viewport.zoom };
    (target ?? event.currentTarget).setPointerCapture?.(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    const dx = event.clientX - active.start.x;
    const dy = event.clientY - active.start.y;
    if (Math.abs(dx) + Math.abs(dy) < 3) return;
    fitOnResize.current = false;
    if (active.nodeId) {
      const id = active.nodeId;
      setPositions((current) => new Map(current).set(id, { x: active.origin.x + dx / active.zoom, y: active.origin.y + dy / active.zoom }));
    } else {
      setViewport((current) => ({ ...current, x: active.origin.x + dx, y: active.origin.y + dy }));
    }
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.key === '+' || event.key === '=') zoomAt(1.2);
    else if (event.key === '-') zoomAt(1 / 1.2);
    else if (event.key === '0') fit();
    else return;
    event.preventDefault();
  }

  return <section ref={frame} className={`canvas ${full ? 'canvas-full' : ''}`} aria-label={diagram.vertical ? 'Control flow canvas' : 'Dataflow canvas'}>
    <div className="canvas-tools">
      <button className="icon-button" title="Zoom out" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.2)}><Minus size={15} /></button>
      <span className="zoom-value">{Math.round(viewport.zoom * 100)}%</span>
      <button className="icon-button" title="Zoom in" aria-label="Zoom in" onClick={() => zoomAt(1.2)}><Plus size={15} /></button>
      <button className="tool-button" onClick={() => fit()}><Scan size={15} /> Fit all</button>
      <button className="tool-button" onClick={() => { setPositions(automatic.positions); fitOnResize.current = true; fit(automatic.positions); }}><Workflow size={15} /> Auto layout</button>
      {!!annotations.length && <button className="tool-button" aria-pressed={showNotes} onClick={() => {
        const show = !showNotes;
        notesVisible.current = show;
        if (memory) memory.showAnnotations = show;
        setShowNotes(show);
      }}><StickyNote size={15} /> {showNotes ? 'Hide annotations' : 'Show annotations'}</button>}
      <button className="icon-button" title={full ? 'Exit fullscreen' : 'Fullscreen'} aria-label={full ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFullscreen}>{full ? <Minimize size={16} /> : <Maximize size={16} />}</button>
    </div>
    <div className="canvas-surface" tabIndex={0} aria-label="Graph viewport" ref={surface} onKeyDown={key}
      onPointerDown={start} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {!diagram.nodes.length && <p className="canvas-empty">No graph nodes in this definition.</p>}
      <div className="canvas-plane" style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }}>
        <svg className="canvas-edges" width="1" height="1" aria-hidden="true">
          <defs><marker id={marker} markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" /></marker></defs>
          {diagram.edges.map((edge) => {
            const from = positions.get(edge.source);
            const to = positions.get(edge.target);
            const shift = lanes.get(edge.id) ?? 0;
            return from && to && <Fragment key={edge.id}>
              <path className={edge.branch === 'Catch' ? 'edge-catch' : edge.branch === 'Member' ? 'edge-member' : undefined}
                data-edge={edge.id} data-source={edge.source} data-target={edge.target} data-branch={edge.branch} data-output={edge.outputId}
                d={pathBetween(from, to, diagram.vertical, shift, edge.source === edge.target, portOffsets.get(edge.outputId ?? ''))}
                markerEnd={edge.branch === 'Member' ? undefined : `url(#${marker})`} />
              {edge.label && <text className="edge-port-label" textAnchor="end" x={to.x - 8} y={to.y + nodeSize.height / 2 + shift - 7}>{edge.label}</text>}
            </Fragment>;
          })}
        </svg>
        {diagram.nodes.map((item) => {
          const point = positions.get(item.id);
          const Icon = iconFor(item.tone);
          return point && <button type="button" key={item.id} className={`canvas-node tone-${item.tone}`} data-node={item.id}
            aria-pressed={item.id === selectedId} title={item.label} style={{ left: point.x, top: point.y, ...graphNodeSize(item) }}
            onClick={() => select(item.id)} onDoubleClick={() => { if (item.openId) open(item.openId); }}
            onKeyDown={(event) => { if (event.key === 'Enter' && item.openId) { event.preventDefault(); open(item.openId); } }}>
            <span className="node-icon"><Icon size={20} /></span><span className="node-copy"><small>{item.type}</small><strong>{item.label}</strong></span>
            {item.ports && <span className="canvas-ports" style={{ top: nodeSize.height - 1 }}>
              {item.ports.map(port => <span key={port.id} data-output-port={port.id} title={port.label} style={{ height: portHeight }}>{port.label}</span>)}
            </span>}
            <ReferenceIndicator id={item.id} />
          </button>;
        })}
        {showNotes && annotations.map(note => {
          const point = notePositions.get(note.id)!;
          return <button key={note.id} type="button" className="canvas-annotation" data-annotation={note.id}
            style={{ left: point.x, top: point.y, ...annotationSize }} aria-pressed={note.id === selectedId}
            onClick={() => select(note.id)} onDoubleClick={() => open(note.id)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); open(note.id); } }}>
            <strong><StickyNote size={14} /> {note.label}</strong>
            <span>{note.text.state === 'visible' ? note.text.text : note.text.state === 'protected' ? 'Text withheld' : 'Text unavailable'}</span>
          </button>;
        })}
      </div>
    </div>
    {(automatic.hasCycle || diagram.vertical) && <div className="canvas-note">
      {automatic.hasCycle ? 'Cyclic references use a fallback layout.' : 'Solid arrows show exported step order. Orange marks Catch and dotted links show block membership.'}
    </div>}
  </section>;
}
