// Connections canvas – the signature screen (ux.md §4.5, §4.7, E05). Nodes = component cards (category stripe,
// status, inputs left / outputs right with data-type glyphs); wires coloured by data type with state glyphs.
// Lineage mode: read-only auto layout, selection highlights upstream/downstream and dims the rest to 30 %.
// Wire mode: drag from an output port – compatible inputs glow, incompatible fade; release on a port connects,
// on a node opens a port picker, on empty space opens quick-add. Keyboard alternative: "Connect to…" list.
import { bindUndo } from '../undoBind';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { ComponentId } from '../../core/model';
import { connectReason, errorText, type ConnectRequest, type ImpactReport } from '../../core/runtime';
import {
  Banner, Button, DATA_TYPES, Dialog, EmptyState, FRESHNESS, I, Icon, IconButton, Menu, Pane, Pill, PortGlyph, Segmented, Skeleton, StatusPill,
  categoryToken, cx, dataTypeOf, useElementSize, useToast,
} from '../../sdk/ui/kit';
import { useShell } from '../context';
import { connectOneStep } from '../connect';
import { problemLine, PortLabel, TypeIcon } from '../common';
import { R, type CanvasMode } from '../router';
import { fmtRelative } from '../format';
import { ext } from '../rt';
import { COMPONENT_JSON_MIME, COMPONENT_MIME, explorerTargets, type ComponentDrag } from '../explorerHost';
import { RP } from '../pages/routes';
// S5: the canvas lives inside Project › Dependencies as "Edit connections" (view=edit); its own navigation stays there.
const editRoute = (ws: string, sel?: string, mode?: CanvasMode, canvas?: string) => RP.deps(ws, { view: 'edit', sel, mode, canvas }) as never;
import { explainRefusal, keyboardOrder, nodeDescription } from './keyboard';
import { DEFAULT_CANVAS, canvasOps, readCanvases, visibleOn, withCanvases, type SavedCanvas } from './canvases';
import {
  autoLayout, buildGraph, compatibleInputs, contractsCompatible, fitView, lineageSets, nearestInDirection, portPoint, wireMid, wirePath, zoomAt,
  type Box, type GraphEdge, type GraphNode, type View,
} from './graph';

type Sel = { kind: 'node'; id: string } | { kind: 'edge'; id: string } | null;
interface Drag { source: { component: string; port: string; contract: string }; x: number; y: number; ok: Set<string> }
const portKey = (c: string, p: string) => `${c}::${p}`;
const POS_KEY = (ws: string) => `myhouse.canvas.${ws}.positions`;

export function ConnectionsCanvas({ focus, mode, canvas: canvasId }: { focus?: ComponentId; mode: CanvasMode; canvas?: string }) {
  const s = useShell();
  const { t, snap, registry, runtime, navigate, L, locale, isPhone, overlays } = s;
  const toast = useToast();
  const ws = snap.current!.workspace;
  // E05-F01-S02: library items / components of other workspaces are ghost cards labelled with their workspace
  const rxc = ext(runtime);
  const extList = rxc.externalComponents?.() ?? [];
  const extKey = extList.map(e => `${e.ref}:${Object.values(e.hashes).join(',')}`).join('|');
  const extByRef = useMemo(() => new Map(extList.map(e => [e.ref, e])), [extKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const fullGraph = useMemo(() => buildGraph(snap.current, snap.statuses, registry, ref => {
    const e = extByRef.get(ref);
    return e ? { name: e.name, typeId: e.typeId, pinnedBehind: (port, pin) => !!pin && !!e.hashes[port] && e.hashes[port] !== pin } : undefined;
  }), [snap.current, snap.statuses, registry, extByRef]);
  // E05-F03-S01: saved canvases store positions and visibility only; the wiring is the same everywhere
  const saved = useMemo(() => readCanvases(ws), [ws]);
  const cur = saved.find(c => c.id === canvasId);
  const graph = useMemo(() => {
    if (!cur?.nodes) return fullGraph;
    const own = visibleOn(cur, fullGraph.nodes.filter(n => !n.external).map(n => n.id));
    const edges = fullGraph.edges.filter(e => own.has(e.target.component) && (own.has(e.source.component) || fullGraph.nodes.find(n => n.id === e.source.component)?.external));
    const ext = new Set(edges.map(e => e.source.component));
    return { nodes: fullGraph.nodes.filter(n => own.has(n.id) || (n.external && ext.has(n.id))), edges };
  }, [fullGraph, cur]);
  const commitCanvases = (list: SavedCanvas[], label: string) => {
    try { runtime.dispatch({ type: 'core.updateWorkspace', target: `${ws.id}/`, payload: { patch: { settings: withCanvases(ws, list) } } as never, label }); }
    catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); }
  };
  const auto = useMemo(() => autoLayout(graph), [graph]);
  const localPositions = () => { try { return JSON.parse(localStorage.getItem(POS_KEY(ws.id)) ?? '{}'); } catch { return {}; } };
  const [overrides, setOverrides] = useState<Record<string, { x: number; y: number }>>(() => cur ? cur.positions : localPositions());
  useEffect(() => { setOverrides(cur ? cur.positions : localPositions()); }, [canvasId, cur?.positions]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (cur) return; try { localStorage.setItem(POS_KEY(ws.id), JSON.stringify(overrides)); } catch { /* quota */ } }, [overrides, ws.id, cur]);
  const boxes = useMemo(() => {
    if (mode === 'lineage') return auto.boxes;
    const b: Record<string, Box> = {};
    for (const [id, box] of Object.entries(auto.boxes)) b[id] = overrides[id] ? { ...box, ...overrides[id] } : box;
    return b;
  }, [auto, overrides, mode]);

  const [ref, size] = useElementSize<HTMLDivElement>();
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const fitted = useRef(false);
  const fit = useCallback(() => setView(fitView(Object.values(boxes), size.width, size.height)), [boxes, size.width, size.height]);
  useEffect(() => { if (!fitted.current && size.width > 0 && graph.nodes.length) { fit(); fitted.current = true; } }, [size.width, graph.nodes.length, fit]);
  useEffect(() => { if (size.width > 0) fit(); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const [sel, setSel] = useState<Sel>(focus ? { kind: 'node', id: focus } : null);
  useEffect(() => { if (focus) setSel({ kind: 'node', id: focus }); }, [focus]);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** E05-F02-S03: dragging the end of a selected wire re-targets it; dropping on empty space removes it. */
  const [retarget, setRetarget] = useState<{ edge: GraphEdge; x: number; y: number } | null>(null);
  const [findQ, setFindQ] = useState('');
  const [retargetDialog, setRetargetDialog] = useState<GraphEdge | null>(null);
  const [chain, setChain] = useState(false);
  const [needsUpdate, setNeedsUpdate] = useState(false);
  const [picker, setPicker] = useState<{ node: string; source: Drag['source']; sx: number; sy: number } | null>(null);
  const [quick, setQuick] = useState<{ source?: Drag['source']; wx: number; wy: number; sx: number; sy: number } | null>(null);
  const [connectFrom, setConnectFrom] = useState<{ component: string; port?: string } | null>(null);
  const [cycle, setCycle] = useState<{ path: string[]; reason: string } | null>(null);
  /** H-01: components of the highlighted workflow task (others dimmed). */
  const taskHi = null as Set<string> | null;   // S5: workflow task groups are no longer drawn on the canvas
  /** E05-F02-S07: explanation after an incompatible drop, with one-click create of a type that accepts the data. */
  const [refusal, setRefusal] = useState<{ node: string; source: Drag['source']; text: string; suggestions: string[]; sx: number; sy: number; wx: number; wy: number } | null>(null);
  const [focusNode, setFocusNode] = useState<string | undefined>(focus);
  const gesture = useRef<{ kind: 'pan' | 'node'; id?: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);

  const nodeById = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph]);
  const order = useMemo(() => keyboardOrder(graph, boxes), [graph, boxes]);
  const orderIdx = useMemo(() => new Map(order.map((o, i) => [o.id, { ...o, i }])), [order]);
  /** E01-F01-S06: a component dropped from the Object Explorer is shown on the current canvas and selected. */
  const addFromExplorer = (d: ComponentDrag, at?: { x: number; y: number }) => {
    if (d.ws !== ws.id) { toast({ text: locale === 'pl' ? `„${d.name}” jest w innym obszarze roboczym – pojawi się jako karta-cień po połączeniu z wejściem (Wejścia i wyjścia → Połącz).` : `“${d.name}” is in another workspace – it appears as a ghost card once connected to an input.` }); return; }
    if (!fullGraph.nodes.some(n => n.id === d.id)) return;
    const pos = at ?? { x: (size.width / 2 - view.x) / view.k, y: (size.height / 2 - view.y) / view.k };
    setOverrides(o => ({ ...o, [d.id]: { x: pos.x, y: pos.y } }));
    if (cur) commitCanvases(canvasOps.move(canvasOps.show(saved, cur.id, d.id, true, fullGraph.nodes.filter(n => !n.external).map(n => n.id)), cur.id, d.id, pos), t('cv.canvasShown'));
    setSel({ kind: 'node', id: d.id }); setFocusNode(d.id);
  };
  useEffect(() => { explorerTargets.addToCanvas = d => addFromExplorer(d); return () => { explorerTargets.addToCanvas = null; }; });
  /** Own nodes open the editor; ghost cards open the source read-only (its saved version). */
  const openNode = (id: string) => {
    const n = nodeById.get(id); if (!n) return;
    if (!n.external) { navigate(R.component(ws.id, id)); return; }
    const e = extByRef.get(id), [w, cid] = [id.slice(0, id.indexOf('/')), id.slice(id.indexOf('/') + 1)];
    navigate(R.component(w, cid, e ? { at: e.commit } : {}));
  };
  const describe = (id: string) => nodeDescription(graph, id, { locale, L, typeName: s.typeName, status: f => (f ? FRESHNESS[f].label[locale] : '—') });
  const name = (id: string) => nodeById.get(id)?.name ?? id;
  const lineage = sel?.kind === 'node' ? lineageSets(graph.edges, sel.id) : null;
  const cycleSet = new Set(cycle?.path ?? []);
  const relSet = (mode === 'lineage' || chain) && lineage && sel?.kind === 'node' ? new Set([sel.id, ...lineage.up, ...lineage.down]) : null;
  const chainOn = (mode === 'lineage' || chain) && lineage && sel?.kind === 'node';
  const dimmed = (id: string) => (chainOn && id !== (sel as { id: string }).id && !lineage!.up.has(id) && !lineage!.down.has(id))
    || (needsUpdate && !['stale', 'pinned-behind', 'blocked', 'error'].includes(nodeById.get(id)?.freshness ?? ''))
    || (!!taskHi && !taskHi.has(id));

  const toWorld = (cx0: number, cy0: number) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (cx0 - r.left - view.x) / view.k, y: (cy0 - r.top - view.y) / view.k, sx: cx0 - r.left, sy: cy0 - r.top };
  };

  // ---------- connect ----------
  const tryConnect = (req: ConnectRequest) => {
    const chk = runtime.canConnect(req);
    if (!chk.ok) {
      if (chk.cyclePath?.length) setCycle({ path: chk.cyclePath, reason: connectReason(chk, locale) });
      else toast({ text: `${t('cv.refused')}: ${connectReason(chk, locale)}`, tone: 'danger' });
      return false;
    }
    // ux-v2 S6e: connect (and pin) as one undo step – the toast's Undo removes the connection
    void connectOneStep(runtime, req).then(
      () => toast({ text: t('cv.connected', { src: name(String(req.source.component)), dst: name(req.target.component) }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }),
      e => toast({ text: (e as Error).message, tone: 'danger' }));
    return true;
  };

  const quickCreate = (type: string, source: Drag['source'] | undefined, wx: number, wy: number) => {
    const pl = registry.get(type); if (!pl) return;
    const base = L(pl.manifest.name);
    const taken = new Set(graph.nodes.map(n => n.name)); let nm = base, i = 2; while (taken.has(nm)) nm = `${base} ${i++}`;
    // E05-F02-S02: creation and wire are ONE changeset / one undo step (runtime.createComponent with connect)
    const port = source ? pl.manifest.ports.inputs.find(p => contractsCompatible(source.contract, p.contract)) : undefined;
    let id: string;
    try {
      id = runtime.createComponent({ type, name: nm, ...(source && port ? { connect: [{ target: { component: '', port: port.name }, source: { component: source.component, port: source.port } }] } : {}) });
    } catch (e) { toast({ text: `${t('cv.refused')}: ${errorText(e, locale)}`, tone: 'danger' }); return; }
    setOverrides(o => ({ ...o, [id]: { x: wx, y: wy - 20 } }));
    if (cur) commitCanvases(canvasOps.move(cur.nodes ? canvasOps.show(saved, cur.id, id, true, [...fullGraph.nodes.map(n => n.id), id]) : saved, cur.id, id, { x: wx, y: wy - 20 }), t('cv.canvasMoved'));
    setSel({ kind: 'node', id });
    toast({ text: t('new.created', { name: nm }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
  };

  // ---------- pointer handling ----------
  const onBgPointerDown = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement;
    if (el.closest('[data-node]') || el.closest('[data-edge]') || el.closest('.sh-cv__popover')) return;
    setPicker(null); setQuick(null);
    gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onNodePointerDown = (e: RPointerEvent, id: string) => {
    if (e.button !== 0 || (mode === 'wire' && (e.target as HTMLElement).closest('[data-port-out]')) || (e.target as HTMLElement).closest('button,a')) return;
    e.stopPropagation();
    const b = boxes[id];
    gesture.current = { kind: 'node', id, sx: e.clientX, sy: e.clientY, ox: b.x, oy: b.y, moved: false };
    ref.current?.setPointerCapture(e.pointerId);
  };
  const onPortDown = (e: RPointerEvent, n: GraphNode, port: string, contract: string) => {
    if (mode !== 'wire' || e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const { ok } = compatibleInputs(graph, { component: n.id, port });
    const w = toWorld(e.clientX, e.clientY);
    setDrag({ source: { component: n.id, port, contract }, x: w.x, y: w.y, ok: new Set(ok.map(o => portKey(o.component, o.port))) });
    setPicker(null); setQuick(null);
    ref.current?.setPointerCapture(e.pointerId);
  };
  const onRetargetDown = (e: RPointerEvent, edge: GraphEdge) => {
    if (mode !== 'wire' || e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    const w = toWorld(e.clientX, e.clientY);
    setRetarget({ edge, x: w.x, y: w.y });
    ref.current?.setPointerCapture(e.pointerId);
  };
  const retargetTo = (edge: GraphEdge, target: { component: string; port: string } | null) => {
    const k = snap.current!.components[edge.target.component]?.component.connectors.find(x => x.id === edge.connectorId);
    if (!k) return;
    if (!target) {
      try { runtime.disconnect(edge.target.component, edge.connectorId); setSel(null); toast({ text: t('cv.removed'), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); }
      catch (err) { toast({ text: (err as Error).message, tone: 'danger' }); }
      return;
    }
    if (target.component === edge.target.component && target.port === edge.target.port) return;
    const tPlugin = registry.get(snap.current!.components[target.component]?.component.type.id ?? '');
    const inPort = tPlugin?.manifest.ports.inputs.find(p => p.name === target.port);
    const used = new Set(snap.current!.components[target.component]?.component.connectors.map(x => x.id) ?? []);
    let id = `c-${target.port}`; for (let i = 2; used.has(id) && !(target.component === edge.target.component && id === k.id); i++) id = `c-${target.port}-${i}`;
    const next = { id, target: { port: target.port }, source: k.source, policy: inPort?.defaultPolicy ?? k.policy, ...(k.filter ? { filter: k.filter } : {}) };
    try {
      // same validation as a new connect: the bus re-checks contracts, cardinality and cycles inside the transaction
      runtime.transact(t('cv.retargeted'), [
        { type: 'core.disconnect', target: `${ws.id}/${edge.target.component}`, payload: { connectorId: k.id } },
        { type: 'core.connect', target: `${ws.id}/${target.component}`, payload: { connector: next as never } },
      ]);
      setSel(null);
      toast({ text: t('cv.retargetedTo', { name: name(target.component) }), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
    } catch (err) {
      const m = (err as Error).message;
      if (/cycle/i.test(m)) setCycle({ path: [], reason: m }); else toast({ text: `${t('cv.refused')}: ${m}`, tone: 'danger' });
    }
  };
  const onPointerMove = (e: RPointerEvent) => {
    if (retarget) { const w = toWorld(e.clientX, e.clientY); setRetarget({ ...retarget, x: w.x, y: w.y }); return; }
    if (drag) { const w = toWorld(e.clientX, e.clientY); setDrag({ ...drag, x: w.x, y: w.y }); return; }
    const g = gesture.current; if (!g) return;
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) g.moved = true;
    if (g.kind === 'pan') setView(v => ({ ...v, x: g.ox + dx, y: g.oy + dy }));
    else if (g.kind === 'node' && mode === 'wire' && g.moved) setOverrides(o => ({ ...o, [g.id!]: { x: g.ox + dx / view.k, y: g.oy + dy / view.k } }));
  };
  const onPointerUp = (e: RPointerEvent) => {
    if (retarget) {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const inPort = el?.closest<HTMLElement>('[data-port-in]');
      const node = el?.closest<HTMLElement>('[data-node]');
      const edge = retarget.edge;
      setRetarget(null);
      if (inPort) { const [component, port] = inPort.dataset.portIn!.split('::'); retargetTo(edge, { component, port }); }
      else if (!node) retargetTo(edge, null);
      return;
    }
    if (drag) {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const inPort = el?.closest<HTMLElement>('[data-port-in]');
      const node = el?.closest<HTMLElement>('[data-node]');
      const w = toWorld(e.clientX, e.clientY);
      if (inPort) {
        const [component, port] = inPort.dataset.portIn!.split('::');
        if (drag.ok.has(portKey(component, port))) tryConnect({ target: { component, port }, source: { component: drag.source.component, port: drag.source.port } });
        else refuse(component, w);
      } else if (node && node.dataset.node !== drag.source.component) {
        const tn = nodeById.get(node.dataset.node!);
        if (tn && !tn.external && !tn.inputs.some(p => contractsCompatible(drag.source.contract, p.contract))) refuse(tn.id, w);
        else setPicker({ node: node.dataset.node!, source: drag.source, sx: w.sx, sy: w.sy });
      }
      else if (!node) setQuick({ source: drag.source, wx: w.x, wy: w.y, sx: w.sx, sy: w.sy });
      setDrag(null);
      return;
    }
    const g = gesture.current; gesture.current = null;
    if (!g) return;
    if (g.moved && g.kind === 'node' && cur && overrides[g.id!]) commitCanvases(canvasOps.move(saved, cur.id, g.id!, overrides[g.id!]), t('cv.canvasMoved'));
    if (!g.moved) {
      if (g.kind === 'node') { setSel({ kind: 'node', id: g.id! }); setFocusNode(g.id); ref.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(g.id!)}"]`)?.focus({ preventScroll: true }); }
      else setSel(null);
    }
  };
  const refuse = (component: string, w: { x: number; y: number; sx: number; sy: number }) => {
    const tn = nodeById.get(component); if (!tn || !drag) return;
    const r = explainRefusal(registry, tn.typeId, drag.source.contract, locale);
    setRefusal({ node: component, source: drag.source, ...r, sx: w.sx, sy: w.sy, wx: w.x + 40, wy: w.y + 60 });
  };
  const onWheel = (e: React.WheelEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setView(v => zoomAt(v, e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top));
  };
  // keep wheel from scrolling the page
  useEffect(() => { const el = ref.current; if (!el) return; const h = (e: WheelEvent) => e.preventDefault(); el.addEventListener('wheel', h, { passive: false }); return () => el.removeEventListener('wheel', h); }, [ref]);

  const onDoubleClick = (e: React.MouseEvent) => {
    if (mode !== 'wire' || (e.target as HTMLElement).closest('[data-node],[data-edge],.sh-cv__popover')) return;
    const w = toWorld(e.clientX, e.clientY);
    setQuick({ wx: w.x, wy: w.y, sx: w.sx, sy: w.sy });
  };

  // ---------- keyboard ----------
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === 'Escape') { if (drag) setDrag(null); else if (picker || quick) { setPicker(null); setQuick(null); } else setSel(null); return; }
    const cur = focusNode ?? (sel?.kind === 'node' ? sel.id : undefined);
    const dir = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const)[e.key as 'ArrowLeft'];
    const go = (n: string | undefined) => { if (!n) return; setFocusNode(n); setSel({ kind: 'node', id: n }); ref.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(n)}"]`)?.focus(); };
    if (dir && cur) { e.preventDefault(); go(nearestInDirection(boxes, cur, dir)); return; }
    // E05-F01-S03: Tab / Shift+Tab walk the DFS order (Fabric); at either end Tab leaves the canvas normally
    if (e.key === 'Tab' && cur && (e.target as HTMLElement).closest('[data-node]')) {
      const i = order.findIndex(o => o.id === cur), j = i + (e.shiftKey ? -1 : 1);
      if (i >= 0 && j >= 0 && j < order.length) { e.preventDefault(); go(order[j].id); }
      return;
    }
    if (e.key === 'Home' && order.length) { e.preventDefault(); go(order[0].id); return; }
    if (e.key === 'End' && order.length) { e.preventDefault(); go(order[order.length - 1].id); return; }
    if ((e.key === 'i' || e.key === 'I') && cur && !nodeById.get(cur)?.external) { e.preventDefault(); navigate(R.component(ws.id, cur, { details: 'overview' })); return; }
    if (e.key === 'Enter' && cur) { openNode(cur); return; }
    if ((e.key === 'c' || e.key === 'C') && cur && mode === 'wire' && nodeById.get(cur)?.outputs.length) { e.preventDefault(); setConnectFrom({ component: cur }); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel?.kind === 'edge') {
      const ed = graph.edges.find(x => x.id === sel.id); if (!ed) return;
      runtime.disconnect(ed.target.component, ed.connectorId); setSel(null);
      toast({ text: t('k.disconnected'), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } });
    }
  };

  if (snap.loading) return <div className="sh-page"><Skeleton rows={5} height={60} /></div>;
  const selNode = sel?.kind === 'node' ? nodeById.get(sel.id) : undefined;
  const selEdge = sel?.kind === 'edge' ? graph.edges.find(e => e.id === sel.id) : undefined;
  const stale = graph.nodes.filter(n => n.freshness === 'stale' || n.freshness === 'pinned-behind').length;

  const pane = (
    <Pane title={selEdge ? t('k.title') : selNode ? selNode.name : t('cv.summary')} width={isPhone ? undefined : 340} className="sh-cv__pane">
      {selEdge ? <ConnectorPane edge={selEdge} graph={graph} onClose={() => setSel(null)} />
        : selNode ? <NodePane node={selNode} graph={graph} mode={mode} onConnect={port => setConnectFrom({ component: selNode.id, port })} />
          : (
            <div className="sh-cv__summary">
              <dl className="sh-stats">
                <div><dt>{t('cv.countComponents')}</dt><dd className="ds-num">{graph.nodes.filter(n => !n.external).length}</dd></div>
                <div><dt>{t('cv.countConnections')}</dt><dd className="ds-num">{graph.edges.length}</dd></div>
                <div><dt>{t('cv.countBroken')}</dt><dd className="ds-num">{graph.edges.filter(e => e.state === 'broken').length}</dd></div>
                <div><dt>{t('cv.countStale')}</dt><dd className="ds-num">{stale}</dd></div>
              </dl>
              <p className="ds-hint">{mode === 'lineage' ? t('cv.hintLineage') : t('cv.hintWire')}</p>
              <Legend />
            </div>
          )}
    </Pane>
  );

  return (
    <div className="sh-cv">
      <div className="sh-cv__toolbar" role="toolbar" aria-label={t('cv.label')}>
        {!isPhone && <Segmented label={t('cv.mode')} value={mode} onChange={m => navigate(editRoute(ws.id, sel?.kind === 'node' ? sel.id : undefined, m), { replace: true })}
          options={[{ value: 'wire', label: t('cv.wire'), icon: I.link }, { value: 'lineage', label: t('cv.lineage'), icon: I.connections }]} />}
        {mode === 'wire' && <Button icon={I.create} onClick={() => { const c = { wx: (size.width / 2 - view.x) / view.k, wy: (size.height / 2 - view.y) / view.k }; setQuick({ ...c, sx: size.width / 2 - 140, sy: 60 }); }}>{t('cv.add')}</Button>}
        {mode === 'wire' && <Button variant="ghost" icon={I.layout} onClick={() => { setOverrides({}); if (cur) commitCanvases(saved.map(c => (c.id === cur.id ? { ...c, positions: {} } : c)), t('cv.autoLayout')); setTimeout(fit, 0); }}>{t('cv.autoLayout')}</Button>}
        <CanvasSelector saved={saved} current={cur?.id ?? DEFAULT_CANVAS} selected={sel?.kind === 'node' ? sel.id : undefined}
          onSelect={id => navigate(editRoute(ws.id, undefined, mode, id === DEFAULT_CANVAS ? undefined : id), { replace: true })}
          onCreate={(name, withSel) => { const r = canvasOps.create(saved, name, withSel && sel?.kind === 'node' ? [sel.id, ...[...(lineage?.up ?? []), ...(lineage?.down ?? [])].filter(x => !nodeById.get(x)?.external)] : undefined, cur ? cur.positions : overrides); commitCanvases(r.list, t('cv.canvasCreated', { name })); navigate(editRoute(ws.id, undefined, mode, r.id), { replace: true }); }}
          onRename={name => cur && commitCanvases(canvasOps.rename(saved, cur.id, name), t('cv.canvasRenamed'))}
          onDelete={() => { if (!cur) return; commitCanvases(canvasOps.remove(saved, cur.id), t('cv.canvasDeleted', { name: cur.name })); navigate(editRoute(ws.id, undefined, mode), { replace: true }); }}
          onHide={id => cur && commitCanvases(canvasOps.show(saved, cur.id, id, false, fullGraph.nodes.filter(n => !n.external).map(n => n.id)), t('cv.canvasHidden'))}
          onShow={ids => cur && commitCanvases(ids.reduce((l, id) => canvasOps.show(l, cur.id, id, true, fullGraph.nodes.filter(n => !n.external).map(n => n.id)), saved), t('cv.canvasShown'))}
          hidden={cur ? fullGraph.nodes.filter(n => !n.external && !graph.nodes.some(g => g.id === n.id)).map(n => ({ id: n.id, name: n.name })) : []} />
        {!isPhone && (
          <form className="sh-cv__find" role="search" onSubmit={e => {
            e.preventDefault();
            const q = findQ.trim().toLowerCase(); if (!q) return;
            const hit = graph.nodes.find(n => n.name.toLowerCase().includes(q) || n.id.includes(q));
            if (!hit) { toast({ text: t('cv.findNone', { q: findQ }) }); return; }
            setSel({ kind: 'node', id: hit.id }); setFocusNode(hit.id);
            const b = boxes[hit.id]; if (b) setView(v => ({ ...v, x: size.width / 2 - (b.x + b.w / 2) * v.k, y: size.height / 2 - (b.y + b.h / 2) * v.k }));
            ref.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(hit.id)}"]`)?.focus({ preventScroll: true });
          }}>
            <input className="sh-cv__qinput" value={findQ} onChange={e => setFindQ(e.target.value)} placeholder={t('cv.find')} aria-label={t('cv.find')} />
          </form>
        )}
        {mode === 'wire' && <Button variant={chain ? 'primary' : 'ghost'} size="sm" aria-pressed={chain} disabled={sel?.kind !== 'node'} onClick={() => setChain(c => !c)}>{t('cv.chain')}</Button>}
        <Button variant={needsUpdate ? 'primary' : 'ghost'} size="sm" aria-pressed={needsUpdate} onClick={() => setNeedsUpdate(v => !v)}>⚠ {t('cv.needsUpdate')}</Button>
        <span className="ds-grow" />
        <span id="sh-cv-keys" className="ds-sr">{locale === 'pl' ? 'Tab – następny składnik w kolejności zależności, strzałki – sąsiad w kierunku, Enter – otwórz, C – połącz, I – szczegóły, Home/End – pierwszy/ostatni, Esc – odznacz.' : 'Tab – next component in dependency order, arrows – neighbour in that direction, Enter – open, C – connect, I – details, Home/End – first/last, Esc – clear.'}</span>
        {!isPhone && <span className="ds-hint sh-cv__hint">{mode === 'lineage' ? t('cv.hintLineage') : t('cv.hintWire')}</span>}
      </div>
      <div className="sh-cv__body">
        <div ref={ref} className={cx('sh-cv__canvas', drag && 'is-dragging', mode === 'lineage' && 'is-lineage')} tabIndex={-1}
          role="application" aria-label={t('cv.label')} aria-roledescription={t('cv.label')}
          onPointerDown={onBgPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onWheel={onWheel} onDoubleClick={onDoubleClick} onKeyDown={onKeyDown}
          onDragOver={e => { if (e.dataTransfer.types.includes(COMPONENT_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
          onDrop={e => {
            const json = e.dataTransfer.getData(COMPONENT_JSON_MIME), raw = e.dataTransfer.getData(COMPONENT_MIME);
            if (!json && !raw) return;
            e.preventDefault();
            const d: ComponentDrag = json ? JSON.parse(json) as ComponentDrag : raw.includes('/') ? { ws: raw.slice(0, raw.indexOf('/')), id: raw.slice(raw.indexOf('/') + 1), type: '', name: raw } : { ws: ws.id, id: raw, type: '', name: nodeById.get(raw)?.name ?? raw };
            addFromExplorer(d, toWorld(e.clientX, e.clientY));
          }}
          style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.k}px ${24 * view.k}px` }}>
          {!graph.nodes.length && <div className="sh-cv__empty"><EmptyState text={t('cv.empty')} primary={<Button variant="primary" icon={I.create} onClick={() => overlays.openNew({ ws: ws.id })}>{t('wsp.newComponent')}</Button>} /></div>}
          <div className="sh-cv__world" role="tree" aria-label={t('cv.label')} aria-describedby="sh-cv-keys" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
            <svg className="sh-cv__wires" width={Math.max(auto.width, 4000)} height={Math.max(auto.height, 3000)} aria-hidden="true">
              {graph.edges.map(e => <Wire key={e.id} edge={e} graph={graph} boxes={boxes} selected={sel?.kind === 'edge' && sel.id === e.id}
                dim={!!relSet && !(relSet.has(e.source.component) && relSet.has(e.target.component))}
                highlight={lineage && sel?.kind === 'node' ? (e.target.component === sel.id || lineage.up.has(e.target.component) ? 'up' : e.source.component === sel.id || lineage.down.has(e.source.component) ? 'down' : undefined) : undefined}
                onSelect={() => setSel({ kind: 'edge', id: e.id })} />)}
              {retarget && (() => {
                const e = retarget.edge, sn = nodeById.get(e.source.component);
                if (!sn || !boxes[sn.id]) return null;
                const a = portPoint(boxes[sn.id], 'out', Math.max(0, sn.outputs.findIndex(p => p.name === e.source.port)));
                return <path d={wirePath(a, { x: retarget.x, y: retarget.y })} className="sh-wire__temp" stroke={DATA_TYPES.find(d => d.id === e.dataType)?.color} />;
              })()}
              {drag && boxes[drag.source.component] && (() => {
                const n = nodeById.get(drag.source.component)!; const idx = n.outputs.findIndex(o => o.name === drag.source.port);
                const a = portPoint(boxes[n.id], 'out', idx);
                return <path d={wirePath(a, { x: drag.x, y: drag.y })} className="sh-wire__temp" stroke={dataTypeOf(drag.source.contract).color} />;
              })()}
            </svg>
            {mode === 'wire' && selEdge && !retarget && (() => {
              const tn = nodeById.get(selEdge.target.component), tb = tn && boxes[tn.id];
              if (!tn || !tb) return null;
              const pt = portPoint(tb, 'in', Math.max(0, tn.inputs.findIndex(p => p.name === selEdge.target.port)));
              return <button type="button" className="sh-wire__end" style={{ left: pt.x - 9, top: pt.y - 9 }} aria-label={t('cv.retargetHandle')} title={t('cv.retargetHandle')}
                onPointerDown={e => onRetargetDown(e, selEdge)} onClick={e => { e.stopPropagation(); setRetargetDialog(selEdge); }} />;
            })()}
            {graph.nodes.map(n => boxes[n.id] && (
              <NodeCard key={n.id} node={n} box={boxes[n.id]} mode={mode} selected={sel?.kind === 'node' && sel.id === n.id}
                dim={!!dimmed(n.id)} cycle={cycleSet.has(n.id)} shake={refusal?.node === n.id} focusable={(focusNode ?? order[0]?.id) === n.id}
                aria={{ level: orderIdx.get(n.id)?.level ?? 1, pos: (orderIdx.get(n.id)?.i ?? 0) + 1, size: order.length, label: describe(n.id) }}
                rel={lineage && sel?.kind === 'node' ? (lineage.up.has(n.id) ? 'up' : lineage.down.has(n.id) ? 'down' : undefined) : undefined}
                drag={drag} onPointerDown={e => onNodePointerDown(e, n.id)} onPortDown={onPortDown}
                onOpen={() => openNode(n.id)} onConnectMenu={port => setConnectFrom({ component: n.id, port })}
                onFocus={() => setFocusNode(n.id)} />
            ))}
          </div>
          {drag && <div className="sh-cv__dragtip" style={{ left: drag.x * view.k + view.x + 14, top: drag.y * view.k + view.y + 14 }}>{t('cv.dragHint', { port: dataTypeOf(drag.source.contract).label[locale] })}</div>}
          {refusal && (
            <div className="sh-cv__popover sh-refusal" role="alertdialog" aria-labelledby="sh-refusal-t" style={{ left: Math.max(8, Math.min(refusal.sx, size.width - 340)), top: Math.max(8, Math.min(refusal.sy, size.height - 200)) }}
              onKeyDown={e => { if (e.key === 'Escape') setRefusal(null); }}>
              <p id="sh-refusal-t">{refusal.text}</p>
              <div className="ds-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                {refusal.suggestions.map((id, i) => <Button key={id} size="sm" variant={i === 0 ? 'primary' : 'secondary'} icon={I.create} autoFocus={i === 0}
                  onClick={() => { quickCreate(id, refusal.source, refusal.wx, refusal.wy); setRefusal(null); }}>{locale === 'pl' ? 'Utwórz: ' : 'Create '}{L(registry.get(id)!.manifest.name)}</Button>)}
                <Button size="sm" variant="ghost" onClick={() => setRefusal(null)} autoFocus={!refusal.suggestions.length}>{t('c.close')}</Button>
              </div>
            </div>
          )}
          {picker && <PortPicker picker={{ ...picker, sx: Math.min(picker.sx, size.width - 316), sy: Math.min(picker.sy, size.height - 240) }} graph={graph} onClose={() => setPicker(null)} onConnect={port => { tryConnect({ target: { component: picker.node, port }, source: { component: picker.source.component, port: picker.source.port } }); setPicker(null); }} />}
          {quick && <QuickAdd quick={{ ...quick, sx: Math.min(quick.sx, size.width - 316), sy: Math.min(quick.sy, size.height - 420) }} onClose={() => setQuick(null)} onPick={type => { quickCreate(type, quick.source, quick.wx, quick.wy); setQuick(null); }}
            onMore={() => { const q = quick; setQuick(null); overlays.openNew({ ws: ws.id, source: q.source }); }} />}
          <div className="sh-cv__zoom">
            <IconButton icon={I.zoomOut} label={t('cv.zoomOut')} onClick={() => setView(v => zoomAt(v, 1 / 1.2, size.width / 2, size.height / 2))} tipSide="top" />
            <span className="ds-num sh-cv__pct">{Math.round(view.k * 100)}%</span>
            <IconButton icon={I.zoomIn} label={t('cv.zoomIn')} onClick={() => setView(v => zoomAt(v, 1.2, size.width / 2, size.height / 2))} tipSide="top" />
            <IconButton icon={I.fit} label={t('cv.fit')} onClick={fit} tipSide="top" />
          </div>
        </div>
        {pane}
      </div>
      {retargetDialog && (() => {
        const e = retargetDialog;
        const { ok } = compatibleInputs(graph, { component: e.source.component, port: e.source.port });
        const opts = [...ok, ...graph.nodes.filter(n => n.id === e.target.component).flatMap(n => n.inputs.filter(p => p.name === e.target.port).map(p => ({ component: n.id, port: p.name, label: p.label, contract: p.contract, occupied: true })))];
        return (
          <Dialog open onClose={() => setRetargetDialog(null)} title={t('cv.retargetTitle')} closeLabel={t('c.close')} footer={<>
            <Button variant="danger" onClick={() => { retargetTo(e, null); setRetargetDialog(null); }}>{t('k.disconnect')}</Button><span className="ds-grow" />
            <Button onClick={() => setRetargetDialog(null)}>{t('c.cancel')}</Button></>}>
            <div className="sh-targetlist">{opts.filter((o, i, a) => a.findIndex(x => x.component === o.component && x.port === o.port) === i).map(o => (
              <button key={o.component + o.port} type="button" className="sh-cv__qitem" disabled={o.component === e.target.component && o.port === e.target.port}
                onClick={() => { retargetTo(e, { component: o.component, port: o.port }); setRetargetDialog(null); }}>
                <span className="ds-grow"><strong>{name(o.component)}</strong> · {L(o.label)}</span>
              </button>
            ))}</div>
          </Dialog>
        );
      })()}
      {connectFrom && <ConnectDialog from={connectFrom} graph={graph} onClose={() => setConnectFrom(null)}
        onConnect={(req) => { if (tryConnect(req)) setConnectFrom(null); }}
        onCreate={src => { setConnectFrom(null); overlays.openNew({ ws: ws.id, source: src }); }} />}
      <Dialog open={!!cycle} onClose={() => setCycle(null)} title={t('cv.refused')} closeLabel={t('c.close')} footer={<Button variant="primary" onClick={() => setCycle(null)}>{t('c.close')}</Button>}>
        <Banner tone="danger" glyph="↻">{t('cv.cycle')}</Banner>
        <ol className="sh-cyclepath" aria-label={t('cv.cycle')}>{cycle?.path.map((id, i) => <li key={i}><Pill tone={i === 0 || i === cycle.path.length - 1 ? 'danger' : 'neutral'}>{name(id)}</Pill>{i < cycle.path.length - 1 && <span aria-hidden="true"> → </span>}</li>)}</ol>
        <p className="ds-hint" style={{ margin: 0 }}>{t('cv.focusPath')}</p>
      </Dialog>
    </div>
  );
}

// ---------- node card ----------
function NodeCard({ node: n, box, mode, selected, dim, cycle, shake, rel, drag, onPointerDown, onPortDown, onOpen, onFocus, focusable, onConnectMenu, aria }: {
  node: GraphNode; box: Box; mode: CanvasMode; selected: boolean; dim: boolean; cycle: boolean; shake?: boolean; rel?: 'up' | 'down'; drag: Drag | null; focusable: boolean; onConnectMenu?(port: string): void;
  aria?: { level: number; pos: number; size: number; label: string };
  onPointerDown(e: RPointerEvent): void; onPortDown(e: RPointerEvent, n: GraphNode, port: string, contract: string): void; onOpen(): void; onFocus(): void;
}) {
  const { t, L, locale, typeName } = useShell();
  const cat = categoryToken(n.category);
  const status = n.freshness ? FRESHNESS[n.freshness].label[locale] : '—';
  return (
    <div data-node={n.id} role="treeitem" tabIndex={focusable ? 0 : -1} aria-selected={selected}
      aria-level={aria?.level} aria-posinset={aria?.pos} aria-setsize={aria?.size} aria-keyshortcuts="Enter C I ArrowLeft ArrowRight ArrowUp ArrowDown Tab Home End"
      aria-label={aria?.label ?? t('cv.nodeAria', { name: n.name, type: n.external ? n.workspace ?? '' : typeName(n.typeId), status, i: n.inputs.length, o: n.outputs.length })}
      className={cx('sh-node', selected && 'is-selected', dim && 'is-dim', cycle && 'is-cycle', shake && 'is-shake', n.external && 'is-ghost', n.planned && 'is-planned', rel && `is-${rel}`)}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h, borderLeftColor: cat.color }}
      onPointerDown={onPointerDown} onDoubleClick={onOpen} onFocus={onFocus}>
      {mode === 'wire' && !n.external && n.outputs.length > 0 && onConnectMenu && (
        <div className="sh-node__menu" onPointerDown={e => e.stopPropagation()}>
          <Menu size="sm" label={`${t('cv.connectTo')}: ${n.name}`} items={n.outputs.map(o => ({ id: o.name, label: `${t('cv.connectTo')} ${L(o.label)}`, icon: I.link, onSelect: () => onConnectMenu(o.name) }))} />
        </div>
      )}
      <div className="sh-node__head">
        {n.external ? <span className="sh-ticon"><Icon d={I.link} size={16} /></span> : <TypeIcon typeId={n.typeId} tinted size={16} />}
        <div className="ds-grow">
          <div className="sh-node__name" title={n.name}>{n.name}</div>
          <div className="sh-node__status">{n.external ? <span className="ds-muted">↗ {n.workspace}</span> : <StatusPill freshness={n.freshness} locale={locale} />}</div>
        </div>
      </div>
      {n.inputs.map((p, i) => {
        const k = portKey(n.id, p.name);
        const glow = drag ? (drag.ok.has(k) ? 'is-glow' : 'is-fade') : '';
        const dt = dataTypeOf(p.contract);
        return (
          <div key={'i' + p.name} className={cx('sh-port sh-port--in', glow)} style={{ top: 58 + i * 24 }} data-port-in={k} title={`${L(p.label)} · ${dt.label[locale]}`}>
            <span className="sh-port__hit"><PortGlyph glyph={dt.glyph} color={dt.color} fill={p.connected ? 'filled' : p.required ? 'ring' : 'hollow'} size={drag?.ok.has(k) ? 16 : 12} /></span>
            <span className="sh-port__label">{L(p.label)}</span>
          </div>
        );
      })}
      {n.outputs.map((p, i) => {
        const dt = dataTypeOf(p.contract);
        return (
          <div key={'o' + p.name} className={cx('sh-port sh-port--out', mode === 'wire' && 'is-draggable', drag?.source.component === n.id && drag.source.port === p.name && 'is-source')} style={{ top: 58 + i * 24 }}
            data-port-out={portKey(n.id, p.name)} title={`${L(p.label)} · ${dt.label[locale]}`}>
            <span className="sh-port__label">{L(p.label)}</span>
            <span className="sh-port__hit" onPointerDown={e => onPortDown(e, n, p.name, p.contract)}><PortGlyph glyph={dt.glyph} color={dt.color} fill={p.connected ? 'filled' : 'hollow'} /></span>
          </div>
        );
      })}
    </div>
  );
}

// ---------- wire ----------
function Wire({ edge: e, graph, boxes, selected, dim, highlight, onSelect }: { edge: GraphEdge; graph: { nodes: GraphNode[] }; boxes: Record<string, Box>; selected: boolean; dim: boolean; highlight?: 'up' | 'down'; onSelect(): void }) {
  const { t, locale } = useShell();
  const sn = graph.nodes.find(n => n.id === e.source.component), tn = graph.nodes.find(n => n.id === e.target.component);
  const tb = boxes[e.target.component];
  if (!tn || !tb) return null;
  const ti = tn.inputs.findIndex(p => p.name === e.target.port);
  const b = portPoint(tb, 'in', Math.max(0, ti));
  let a: { x: number; y: number };
  if (sn && boxes[sn.id]) a = portPoint(boxes[sn.id], 'out', Math.max(0, sn.outputs.findIndex(p => p.name === e.source.port)));
  else a = { x: b.x - 90, y: b.y };   // broken: source gone – short stub
  const dt = DATA_TYPES.find(d => d.id === e.dataType)!;
  const color = e.state === 'broken' ? '#9B1C1C' : dt.color;
  const d = wirePath(a, b);
  const mid = wireMid(a, b);
  const label = `${dt.label[locale]} · ${t(`k.${e.policy}` as 'k.live')}${e.state === 'broken' ? ' · ✕' : ''}`;
  return (
    <g data-edge={e.id} className={cx('sh-wire', `is-${e.state}`, selected && 'is-selected', dim && 'is-dim', highlight && `is-${highlight}`)} onClick={ev => { ev.stopPropagation(); onSelect(); }} onPointerDown={ev => ev.stopPropagation()}>
      <title>{label}</title>
      <path d={d} className="sh-wire__hit" />
      <path d={d} className="sh-wire__line" stroke={color} strokeDasharray={e.state === 'stale' || e.state === 'pinned-behind' ? '7 5' : undefined} />
      {(e.state === 'stale' || e.state === 'pinned-behind') && <path d={d} className="sh-wire__amber" strokeDasharray="7 5" />}
      {(e.policy === 'pinned') && <g transform={`translate(${mid.x - 9},${mid.y - 9})`} className="sh-wire__badge"><circle cx="9" cy="9" r="9" /><path d="M11.5 4.5l2 2-1.5.5-2 2 .5 2.5-1 1-1.5-2-2.5 2.5M7.5 10l-2-2 .5-1 2.5.5 2-2 .5-1.5" /></g>}
      {e.state === 'broken' && <g transform={`translate(${mid.x - 9},${mid.y - 9})`} className="sh-wire__badge is-broken"><circle cx="9" cy="9" r="9" /><path d="M6 6l6 6M12 6l-6 6" /></g>}
      {e.filtered && e.state !== 'broken' && e.policy !== 'pinned' && <g transform={`translate(${mid.x - 8},${mid.y - 8})`} className="sh-wire__badge is-filter"><circle cx="8" cy="8" r="8" /><path d="M4 5h8l-3 3.5V12l-2-1V8.5z" /></g>}
    </g>
  );
}

// ---------- popovers ----------
function PortPicker({ picker, graph, onClose, onConnect }: { picker: { node: string; source: Drag['source']; sx: number; sy: number }; graph: ReturnType<typeof buildGraph>; onClose(): void; onConnect(port: string): void }) {
  const { t, L, locale } = useShell();
  const n = graph.nodes.find(x => x.id === picker.node)!;
  const ok = n.inputs.filter(p => contractsCompatible(picker.source.contract, p.contract));
  const no = n.inputs.filter(p => !ok.includes(p));
  const [choice, setChoice] = useState(ok[0]?.name ?? '');
  return (
    <div className="sh-cv__popover" style={{ left: picker.sx, top: picker.sy }} role="dialog" aria-label={t('cv.portPicker', { port: dataTypeOf(picker.source.contract).label[locale], name: n.name })}
      onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <h3>{t('cv.portPicker', { port: dataTypeOf(picker.source.contract).label[locale], name: n.name })}</h3>
      {ok.length ? <div role="radiogroup">{ok.map(p => (
        <label key={p.name} className="sh-radio"><input type="radio" name="pp" checked={choice === p.name} onChange={() => setChoice(p.name)} autoFocus={choice === p.name} /><PortLabel contract={p.contract} label={L(p.label)} /></label>
      ))}</div> : <p className="ds-hint">{t('cv.noCompatible')}</p>}
      {no.length > 0 && <p className="ds-hint">{t('cv.incompatible')}: {no.map(p => L(p.label)).join(', ')}</p>}
      <div className="ds-row" style={{ justifyContent: 'flex-end' }}><Button size="sm" onClick={onClose}>{t('c.cancel')}</Button><Button size="sm" variant="primary" disabled={!choice} onClick={() => onConnect(choice)}>{t('cv.connect')}</Button></div>
    </div>
  );
}

function QuickAdd({ quick, onClose, onPick, onMore }: { quick: { source?: Drag['source']; sx: number; sy: number }; onClose(): void; onPick(type: string): void; onMore(): void }) {
  const { t, registry, L, locale } = useShell();
  const [q, setQ] = useState('');
  const list = registry.list().filter(p => (!quick.source || p.manifest.ports.inputs.some(i => contractsCompatible(quick.source!.contract, i.contract))) && (!q || L(p.manifest.name).toLowerCase().includes(q.toLowerCase())));
  const title = quick.source ? t('cv.quickAdd', { port: dataTypeOf(quick.source.contract).label[locale] }) : t('cv.quickAddAny');
  return (
    <div className="sh-cv__popover sh-cv__quick" style={{ left: Math.max(8, quick.sx), top: Math.max(8, quick.sy) }} role="dialog" aria-label={title} onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
      <h3>{title}</h3>
      <input className="sh-cv__qinput" autoFocus placeholder={t('create.searchTypes')} aria-label={t('create.searchTypes')} value={q} onChange={e => setQ(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && list[0]) onPick(list[0].manifest.id); }} />
      <div className="sh-cv__qlist" role="listbox" aria-label={title}>
        {list.map(p => (
          <button key={p.manifest.id} type="button" role="option" aria-selected="false" className="sh-cv__qitem" onClick={() => onPick(p.manifest.id)}>
            <TypeIcon typeId={p.manifest.id} tinted size={16} /><span className="ds-grow">{L(p.manifest.name)}</span>{p.manifest.maturity === 'planned' && <span className="ds-muted sh-small">{t('c.planned')}</span>}
          </button>
        ))}
        {!list.length && <p className="ds-hint" style={{ padding: 8 }}>{t('create.noTypes')}</p>}
      </div>
      <div className="ds-row" style={{ justifyContent: 'space-between' }}><Button size="sm" variant="ghost" onClick={onMore}>{t('cmd.newComponent')}</Button><Button size="sm" onClick={onClose}>{t('c.cancel')}</Button></div>
    </div>
  );
}

/** Keyboard / non-drag alternative to wiring (WCAG 2.5.7): choose an output, then a target from a list. */
function ConnectDialog({ from, graph, onClose, onConnect, onCreate }: {
  from: { component: string; port?: string }; graph: ReturnType<typeof buildGraph>; onClose(): void; onConnect(req: ConnectRequest): void; onCreate(src: Drag['source']): void;
}) {
  const { t, L } = useShell();
  const n = graph.nodes.find(x => x.id === from.component);
  const [port, setPort] = useState(from.port ?? n?.outputs[0]?.name ?? '');
  const out = n?.outputs.find(o => o.name === port);
  const { ok, no } = compatibleInputs(graph, { component: from.component, port });
  const [target, setTarget] = useState('');
  useEffect(() => { setTarget(ok[0] ? portKey(ok[0].component, ok[0].port) : ''); }, [port]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!n || !out) return null;
  const nm = (id: string) => graph.nodes.find(x => x.id === id)?.name ?? id;
  return (
    <Dialog open onClose={onClose} title={t('cv.connectTitle', { port: L(out.label) })} subtitle={n.name} width={720} closeLabel={t('c.close')}
      footer={<><Button variant="ghost" onClick={() => onCreate({ component: n.id, port, contract: out.contract })}>{t('cv.createCompatible')}</Button><span className="ds-grow" />
        <Button onClick={onClose}>{t('c.cancel')}</Button>
        <Button variant="primary" disabled={!target} onClick={() => { const [component, p] = target.split('::'); onConnect({ target: { component, port: p }, source: { component: n.id, port } }); }}>{t('cv.connect')}</Button></>}>
      {n.outputs.length > 1 && (
        <fieldset className="sh-fieldset"><legend className="ds-label">{t('c.output')}</legend>
          <div className="ds-row">{n.outputs.map(o => <label key={o.name} className="sh-radio"><input type="radio" name="out" checked={port === o.name} onChange={() => setPort(o.name)} /><PortLabel contract={o.contract} label={L(o.label)} /></label>)}</div>
        </fieldset>
      )}
      <fieldset className="sh-fieldset"><legend className="ds-label">{t('cv.compatible')}</legend>
        {ok.length ? <div className="sh-targetlist">{[...new Set(ok.map(o => o.component))].map(cid => (
          <div key={cid} role="group" aria-label={nm(cid)} className="sh-targetgroup">
            <p className="sh-targetgroup__name">{nm(cid)}</p>
            {ok.filter(o => o.component === cid).map(o => (
              <label key={portKey(o.component, o.port)} className={cx('sh-radio sh-target', o.occupied && 'is-occupied')}>
                <input type="radio" name="tgt" checked={target === portKey(o.component, o.port)} onChange={() => setTarget(portKey(o.component, o.port))} />
                <span className="ds-grow"><PortLabel contract={o.contract} label={L(o.label)} fill={o.occupied ? 'filled' : 'hollow'} /></span>
                {o.occupied && <span className="ds-muted sh-small">{t('cv.occupied')}</span>}
              </label>
            ))}
          </div>
        ))}</div> : <p className="ds-hint">{t('cv.noCompatible')}</p>}
      </fieldset>
      {no.length > 0 && <p className="ds-hint">{t('cv.incompatible')}: {[...new Set(no.map(o => `${nm(o.component)} · ${L(o.label)}`))].slice(0, 8).join(', ')}{no.length > 8 ? '…' : ''}</p>}
    </Dialog>
  );
}

// ---------- panes ----------
function NodePane({ node: n, graph, mode, onConnect }: { node: GraphNode; graph: ReturnType<typeof buildGraph>; mode: CanvasMode; onConnect(port: string): void }) {
  const { t, L, locale, navigate, snap, typeName } = useShell();
  const ws = snap.current!.workspace.id;
  const nm = (id: string) => graph.nodes.find(x => x.id === id)?.name ?? id;
  return (
    <div className="sh-cv__summary">
      <div className="ds-row">{n.external ? <Pill glyph="↗">{n.workspace}</Pill> : <><TypeIcon typeId={n.typeId} tinted /><span className="sh-dim">{typeName(n.typeId)}</span></>}</div>
      {!n.external && <StatusPill freshness={n.freshness} locale={locale} />}
      {!n.external && <div className="ds-row"><Button variant="primary" icon={I.open} onClick={() => navigate(R.component(ws, n.id))}>{t('c.open')}</Button></div>}
      <h3 className="ds-caps">{t('c.inputs')}</h3>
      {!n.inputs.length && <p className="ds-hint">—</p>}
      <ul className="sh-portlist">{n.inputs.map(p => {
        const es = graph.edges.filter(e => e.target.component === n.id && e.target.port === p.name);
        return <li key={p.name}><PortLabel contract={p.contract} label={L(p.label)} fill={p.connected ? 'filled' : p.required ? 'ring' : 'hollow'} />
          <span className="sh-portlist__meta">{es.length ? es.map(e => `${nm(e.source.component)}${e.state === 'broken' ? ' ✕' : ''}`).join(', ') : p.required ? `${t('cv.notConnected')} · ${t('new.required')}` : t('cv.notConnected')}</span></li>;
      })}</ul>
      <h3 className="ds-caps">{t('c.outputs')}</h3>
      {!n.outputs.length && <p className="ds-hint">—</p>}
      <ul className="sh-portlist">{n.outputs.map(p => {
        const es = graph.edges.filter(e => e.source.component === n.id && e.source.port === p.name);
        return <li key={p.name}><PortLabel contract={p.contract} label={L(p.label)} fill={es.length ? 'filled' : 'hollow'} />
          <span className="sh-portlist__meta">{es.length ? `${t('cv.usedBy', { n: es.length })}: ${es.map(e => nm(e.target.component)).join(', ')}` : t('ed.noConsumers')}</span>
          {mode === 'wire' && !n.external && <Button size="sm" icon={I.link} onClick={() => onConnect(p.name)} aria-keyshortcuts="C">{t('cv.connectTo')}</Button>}</li>;
      })}</ul>
    </div>
  );
}

export function ConnectorPane({ edge, graph, onClose }: { edge: GraphEdge; graph: ReturnType<typeof buildGraph>; onClose?(): void }) {
  const { t, runtime, snap, locale, L } = useShell();
  const toast = useToast();
  const [impact, setImpact] = useState<ImpactReport | null>(null);
  const ws = snap.current!.workspace.id;
  const target = snap.current!.components[edge.target.component]?.component;
  const k = target?.connectors.find(c => c.id === edge.connectorId);
  useEffect(() => {
    let on = true; setImpact(null);
    void runtime.impact([{ type: 'core.disconnect', target: `${ws}/${edge.target.component}`, payload: { connectorId: edge.connectorId } }]).then(r => { if (on) setImpact(r); }, () => { if (on) setImpact({ items: [], problemsAdded: [], problemsRemoved: [] }); });
    return () => { on = false; };
  }, [edge.id, edge.connectorId, snap.current]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!k || !target) return null;
  const dt = DATA_TYPES.find(d => d.id === edge.dataType)!;
  const sn = graph.nodes.find(n => n.id === edge.source.component), tn = graph.nodes.find(n => n.id === edge.target.component);
  const outLabel = sn?.outputs.find(o => o.name === edge.source.port)?.label;
  const inLabel = tn?.inputs.find(i => i.name === edge.target.port)?.label;
  const filterText = !k.filter ? t('k.filterAll') : k.filter.kind === 'elements' ? t('k.filterElements', { n: k.filter.urns.length, list: k.filter.urns.map(u => u.split('#')[1] ?? u).join(', ') }) : t('k.filterQuery', { q: k.filter.expr });
  return (
    <div className="sh-cv__summary">
      <dl className="sh-kv">
        <dt>{t('k.from')}</dt><dd>{sn?.name ?? String(k.source.component)} · {outLabel ? L(outLabel) : edge.source.port}</dd>
        <dt>{t('k.to')}</dt><dd>{tn?.name} · {inLabel ? L(inLabel) : edge.target.port}</dd>
        <dt>{t('k.type')}</dt><dd><span className="sh-portlabel"><PortGlyph glyph={dt.glyph} color={dt.color} />{dt.label[locale]}</span></dd>
        <dt>{t('k.filter')}</dt><dd>{filterText}</dd>
        <dt>{t('k.accepted')}</dt><dd className="ds-num">{k.accepted ? fmtRelative(k.accepted.at, locale) : t('k.never')}{k.pin?.label ? ` · 📌 ${k.pin.label}` : ''}</dd>
      </dl>
      {edge.state === 'broken' && <Banner tone="danger" glyph="✕">{t('k.broken')}</Banner>}
      {edge.state === 'stale' && <Banner tone="warning" glyph="⚠">{FRESHNESS.stale.label[locale]}</Banner>}
      {edge.state === 'pinned-behind' && <Banner tone="warning" glyph="📌">{FRESHNESS['pinned-behind'].label[locale]}</Banner>}
      <div className="ds-field">
        <span className="ds-label">{t('k.policy')}</span>
        <Segmented size="sm" label={t('k.policy')} value={k.policy} onChange={p => runtime.updateConnector(edge.target.component, k.id, { policy: p })}
          options={[{ value: 'live', label: t('k.live'), title: t('k.liveHint') }, { value: 'review', label: t('k.review'), title: t('k.reviewHint') }, { value: 'pinned', label: `📌 ${t('k.pinned')}`, title: t('k.pinnedHint') }]} />
        <span className="ds-hint">{t(`k.${k.policy}Hint` as 'k.liveHint')}</span>
      </div>
      <div className="ds-row">
        {(edge.state === 'stale' || edge.state === 'pinned-behind') && <Button variant="primary" size="sm" icon={I.check} onClick={() => { runtime.refresh(edge.target.component, k.id); toast({ text: t('k.acceptedDone'), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); }}>{t('k.accept')}</Button>}
        {k.policy !== 'pinned' && edge.state !== 'broken' && <Button size="sm" icon={I.pin} onClick={() => { runtime.pin(edge.target.component, k.id); toast({ text: t('k.pinnedDone'), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); }}>{t('k.pin')}</Button>}
        <Button size="sm" variant="danger" icon={I.unplug} onClick={() => { runtime.disconnect(edge.target.component, k.id); onClose?.(); toast({ text: t('k.disconnected'), action: { label: t('c.undo'), onClick: bindUndo(runtime, t) } }); }}>{t('k.disconnect')}</Button>
      </div>
      <h3 className="ds-caps">{t('k.impact')}</h3>
      {!impact ? <Skeleton rows={2} height={20} /> : !impact.items.length && !impact.problemsAdded.length ? <p className="ds-hint">{t('k.impactNone')}</p> : (
        <ul className="sh-impact">
          {impact.items.map(i => <li key={i.component + (i.port ?? '')}><Pill tone={i.change === 'blocked' ? 'danger' : i.change === 'recomputed' ? 'accent' : i.change === 'unchanged' ? 'neutral' : 'warning'}>{t(`k.change.${i.change}` as 'k.change.blocked')}</Pill><span>{graph.nodes.find(n => n.id === i.component)?.name ?? i.component}</span></li>)}
          {impact.problemsAdded.map(p => <li key={p.id}><Pill tone="warning" glyph="⚠">{t('k.newProblem')}</Pill><span>{problemLine(p, locale)}</span></li>)}
        </ul>
      )}
    </div>
  );
}

function Legend() {
  const { locale, t } = useShell();
  return (
    <div className="sh-legend" aria-label={t('k.type')}>
      {DATA_TYPES.filter(d => d.id !== 'other').map(d => <span key={d.id} className="sh-portlabel"><PortGlyph glyph={d.glyph} color={d.color} />{d.label[locale]}</span>)}
      <span className="sh-portlabel"><svg width="28" height="8" aria-hidden="true"><path d="M0 4h28" stroke="#B45309" strokeWidth="2" strokeDasharray="5 4" /></svg>{FRESHNESS.stale.label[locale]}</span>
      <span className="sh-portlabel"><svg width="28" height="8" aria-hidden="true"><path d="M0 4h28" stroke="#9B1C1C" strokeWidth="2" /></svg>✕ {t('k.broken').split(' – ')[0]}</span>
      <span className="sh-portlabel">📌 {t('k.pinned')}</span>
    </div>
  );
}

// ---------- saved canvases selector (E05-F03-S01) ----------
function CanvasSelector({ saved, current, selected, hidden, onSelect, onCreate, onRename, onDelete, onHide, onShow }: {
  saved: SavedCanvas[]; current: string; selected?: string; hidden: { id: string; name: string }[];
  onSelect(id: string): void; onCreate(name: string, withSelection: boolean): void; onRename(name: string): void; onDelete(): void; onHide(id: string): void; onShow(ids: string[]): void;
}) {
  const { t } = useShell();
  const [dlg, setDlg] = useState<null | 'new' | 'rename' | 'show'>(null);
  const [name, setName] = useState('');
  const [withSel, setWithSel] = useState(false);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const cur = saved.find(c => c.id === current);
  const ok = () => {
    if (dlg === 'show') { if (pick.size) onShow([...pick]); setDlg(null); return; }
    const n = name.trim(); if (!n) return;
    if (dlg === 'new') onCreate(n, withSel); else onRename(n);
    setDlg(null);
  };
  return (
    <div className="sh-cvsel">
      <label className="ds-sr" htmlFor="sh-cvsel">{t('cv.canvas')}</label>
      <select id="sh-cvsel" className="sh-cvsel__select" value={current} onChange={e => onSelect(e.target.value)} title={t('cv.canvasHint')}>
        <option value={DEFAULT_CANVAS}>{t('cv.canvasAll')}</option>
        {saved.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <Menu size="sm" label={t('cv.canvas')} items={[
        { id: 'new', label: t('cv.canvasNew'), icon: I.create, onSelect: () => { setName(''); setWithSel(!!selected); setDlg('new'); } },
        ...(cur ? [
          { id: 'show', label: t('cv.canvasAdd'), icon: I.connections, disabled: !hidden.length, onSelect: () => { setPick(new Set()); setDlg('show'); } },
          ...(selected ? [{ id: 'hide', label: t('cv.canvasHide'), icon: I.close, onSelect: () => onHide(selected) }] : []),
          { id: 'ren', label: t('cv.canvasRename'), icon: I.edit, onSelect: () => { setName(cur.name); setDlg('rename'); } },
          { id: 'sep', label: '', separator: true },
          { id: 'del', label: t('cv.canvasDelete'), danger: true, onSelect: onDelete },
        ] : []),
      ]} />
      <Dialog open={!!dlg} onClose={() => setDlg(null)} title={dlg === 'show' ? t('cv.canvasAddTitle', { name: cur?.name ?? '' }) : dlg === 'new' ? t('cv.canvasNewTitle') : t('cv.canvasRename')}
        footer={<><Button onClick={() => setDlg(null)}>{t('c.cancel')}</Button><Button variant="primary" onClick={ok} disabled={dlg === 'show' ? !pick.size : !name.trim()}>{t('c.save')}</Button></>}>
        {dlg === 'show' ? (
          <fieldset className="sh-cvsel__list"><legend className="ds-sr">{t('cv.canvasAdd')}</legend>
            {hidden.map(h => <label key={h.id} className="sh-check"><input type="checkbox" checked={pick.has(h.id)} onChange={e => setPick(p => { const n = new Set(p); if (e.target.checked) n.add(h.id); else n.delete(h.id); return n; })} /> {h.name}</label>)}
          </fieldset>
        ) : <>
          <label className="ds-field"><span className="ds-label">{t('cv.canvasName')}</span>
            <input className="ds-input" autoFocus value={name} maxLength={60} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') ok(); }} /></label>
          {dlg === 'new' && selected && <label className="sh-check"><input type="checkbox" checked={withSel} onChange={e => setWithSel(e.target.checked)} /> {t('cv.canvasWithSel')}</label>}
          <p className="ds-hint">{t('cv.canvasHint')}</p>
        </>}
      </Dialog>
    </div>
  );
}
