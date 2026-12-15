// In-memory ProjectRuntime for the shell demo and tests. Synthetic demo workspace only – no real house data.
// Behaviour is a simplified stand-in for runtime/ + engine/: version counters instead of SHA-256, statuses
// from connector hashes, undo/redo via whole-state snapshots, impact by diffing statuses before/after.
import type {
  Author, Changeset, CommandEnvelope, Component, ComponentId, ComponentStatus, Connector, Freshness, Json, LoadedComponent,
  PortName, Problem, ProjectState, RefreshPolicy, Urn, Workspace, WorkspaceId,
} from '../../core/model';
import type {
  ConnectCheck, ConnectRequest, ImpactItem, ImpactReport, ProjectRuntime, RuntimeSnapshot, WorkspaceSummary,
} from '../../core/runtime';
import type { TypeRegistry } from '../../sdk/plugin';
import { contractsCompatible } from '../canvas/graph';

type Cmd = Omit<CommandEnvelope, 'id' | 'at' | 'author'> & { author?: Author };
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const hashOf = (seed: string) => {
  let h = 2166136261; for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'sha256:' + (h >>> 0).toString(16).padStart(8, '0').repeat(8);
};
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';

export interface FakeRuntimeOptions { now?: () => Date; latencyMs?: number; seed?: 'demo' | 'empty' }

export function createFakeRuntime(registry: TypeRegistry, opts: FakeRuntimeOptions = {}): ProjectRuntime & { debugState(): Record<WorkspaceId, ProjectState> } {
  const now = opts.now ?? (() => new Date());
  const latency = opts.latencyMs ?? 120;
  const iso = () => now().toISOString();
  const projects: Record<WorkspaceId, ProjectState> = opts.seed === 'empty' ? {} : demoProjects(now());
  const revs: Record<string, number> = {};
  const computingUntil: Record<string, number> = {};
  const versions: Record<WorkspaceId, { id: string; message: string; at: string }[]> = {};
  for (const ws of Object.keys(projects)) versions[ws] = demoHistory(now());
  let currentId: WorkspaceId | null = null;
  let undo: { cs: Changeset; before: ProjectState }[] = [];
  let redo: { cs: Changeset; before: ProjectState; after: ProjectState }[] = [];
  let dirty = false, loading = false, error: string | null = null;
  const listeners = new Set<() => void>();
  let snapshot: RuntimeSnapshot = build();
  let seq = 0;

  function current(): ProjectState | null { return currentId ? projects[currentId] ?? null : null; }
  function emit() { snapshot = build(); listeners.forEach(l => l()); }

  // ---------- statuses ----------
  function manifestOf(c: Component) { return registry.get(c.type.id)?.manifest; }
  function srcOf(state: ProjectState, k: Connector): LoadedComponent | undefined {
    const ref = String(k.source.component); const i = ref.indexOf('/');
    if (i < 0) return state.components[ref];
    return projects[ref.slice(0, i)]?.components[ref.slice(i + 1)];
  }
  function outHash(lc: LoadedComponent | undefined, port: PortName) { return lc?.component.state?.outputs[port]?.hash; }

  function statusesOf(state: ProjectState): Record<ComponentId, ComponentStatus> {
    const out: Record<ComponentId, ComponentStatus> = {};
    const t = now().getTime();
    for (const { component: c } of Object.values(state.components)) {
      if (c.lifecycle.deleted) continue;
      const m = manifestOf(c);
      let f: Freshness = 'fresh';
      let problems = 0;
      const broken = c.connectors.some(k => { const s = srcOf(state, k); return !s || !!s.component.lifecycle.deleted; });
      const missing = (m?.ports.inputs ?? []).filter(p => p.required && !c.connectors.some(k => k.target.port === p.name));
      const stale = c.connectors.some(k => k.policy === 'review' && outHash(srcOf(state, k), k.source.port) && k.accepted?.outputHash !== outHash(srcOf(state, k), k.source.port));
      const behind = c.connectors.some(k => k.policy === 'pinned' && k.pin && outHash(srcOf(state, k), k.source.port) && k.pin.outputHash !== outHash(srcOf(state, k), k.source.port));
      if (c.lifecycle.planned || m?.maturity === 'planned') f = 'planned';
      else if (!m) f = 'error';
      else if (c.settings.demoError) f = 'error';
      else if (broken) f = 'blocked';
      else if ((computingUntil[c.id] ?? 0) > t) f = 'computing';
      else if (stale) f = 'stale';
      else if (behind) f = 'pinned-behind';
      else if (c.settings.demoVerify) f = 'to_verify';
      else if (missing.length) f = 'incomplete';
      if (broken) problems++; if (stale || behind) problems++; if (missing.length) problems++; if (c.settings.demoVerify) problems++; if (c.settings.demoError) problems++;
      out[c.id] = { component: c.id, freshness: f, problems, ports: (m?.ports.outputs ?? []).map(p => ({ port: p.name, freshness: f, hash: c.state?.outputs[p.name]?.hash })) };
    }
    return out;
  }

  function problemsOf(state: ProjectState, st: Record<ComponentId, ComponentStatus>): Problem[] {
    const ws = state.workspace.id; const out: Problem[] = [];
    for (const { component: c } of Object.values(state.components)) {
      if (c.lifecycle.deleted) continue;
      const s = st[c.id]; const m = manifestOf(c);
      for (const k of c.connectors) {
        const src = srcOf(state, k);
        if (!src || src.component.lifecycle.deleted) out.push({ id: `${c.id}:broken:${k.id}`, severity: 'error', component: c.id,
          message: `Połączenie „${k.target.port}” wskazuje na usunięty składnik „${src?.component.name ?? k.source.component}”. Przywróć go z kosza albo rozłącz.`,
          fix: { label: 'Rozłącz', command: env({ type: 'core.disconnect', target: `${ws}/${c.id}`, payload: { connectorId: k.id } }) } });
        else if (k.policy === 'review' && k.accepted?.outputHash !== outHash(src, k.source.port)) out.push({ id: `${c.id}:stale:${k.id}`, severity: 'warning', component: c.id,
          message: `„${src.component.name}” zmienił się od ostatniej akceptacji (${k.target.port}).`,
          fix: { label: 'Przyjmij zmiany', command: env({ type: 'core.refresh', target: `${ws}/${c.id}`, payload: { connectorId: k.id } }) } });
        else if (k.policy === 'pinned' && k.pin && k.pin.outputHash !== outHash(src, k.source.port)) out.push({ id: `${c.id}:behind:${k.id}`, severity: 'info', component: c.id,
          message: `Przypięte do starszej wersji „${src.component.name}” (${k.pin.label ?? k.target.port}).` });
      }
      for (const p of (m?.ports.inputs ?? []).filter(p => p.required && !c.connectors.some(k => k.target.port === p.name)))
        if (s?.freshness !== 'planned') out.push({ id: `${c.id}:missing:${p.name}`, severity: 'info', component: c.id, message: `Brak wymaganego wejścia „${p.label.pl}”. Składnik działa, ale bez tych danych.` });
      if (c.settings.demoVerify) out.push({ id: `${c.id}:verify`, severity: 'warning', component: c.id, urn: `${ws}/${c.id}#L14`, message: 'Pomiar L14 różni się od rysunku o 53 mm – sprawdź na budowie.' });
      if (c.settings.demoError) out.push({ id: `${c.id}:error`, severity: 'error', component: c.id, message: 'Obliczenie nie powiodło się: brak zamkniętego obrysu pomieszczenia.' });
    }
    return out;
  }

  function outputsOf(state: ProjectState): Record<ComponentId, Record<PortName, unknown>> {
    const out: Record<ComponentId, Record<PortName, unknown>> = {};
    for (const { component: c } of Object.values(state.components)) {
      if (c.lifecycle.deleted) continue;
      const m = manifestOf(c); out[c.id] = {};
      for (const p of m?.ports.outputs ?? []) out[c.id][p.name] = fakePayload(state.workspace.id, c, p.contract);
    }
    return out;
  }

  function summaries(): WorkspaceSummary[] {
    return Object.values(projects).map(p => {
      const st = statusesOf(p);
      return { id: p.workspace.id, name: p.workspace.name, kind: p.workspace.kind, components: Object.keys(st).length,
        attention: Object.values(st).filter(s => ['stale', 'pinned-behind', 'error', 'blocked', 'to_verify'].includes(s.freshness)).length };
    });
  }

  function build(): RuntimeSnapshot {
    const cur = current();
    const st = cur ? statusesOf(cur) : {};
    return {
      workspaces: summaries(), current: cur, statuses: st, outputs: cur ? outputsOf(cur) : {}, problems: cur ? problemsOf(cur, st) : [],
      undo: undo.map(u => u.cs), redo: redo.map(r => r.cs), dirty, loading, error,
    };
  }

  // ---------- hashing / propagation ----------
  function bump(state: ProjectState, id: ComponentId, seen = new Set<string>()) {
    if (seen.has(id)) return; seen.add(id);
    const lc = state.components[id]; if (!lc) return;
    const c = lc.component; const m = manifestOf(c);
    revs[`${state.workspace.id}/${id}`] = (revs[`${state.workspace.id}/${id}`] ?? 1) + 1;
    const rev = revs[`${state.workspace.id}/${id}`];
    c.state = { definitionHash: hashOf(`${id}#def${rev}`), outputs: Object.fromEntries((m?.ports.outputs ?? []).map(p => [p.name, { hash: hashOf(`${id}/${p.name}#${rev}`), computedWith: hashOf(`${id}#in${rev}`), at: iso() }])) };
    for (const d of Object.values(state.components)) {
      for (const k of d.component.connectors) {
        if (String(k.source.component) !== id || k.policy !== 'live') continue;
        k.accepted = { outputHash: c.state.outputs[k.source.port]?.hash ?? '', at: iso(), by: 'owner' };
        computingUntil[d.component.id] = now().getTime() + 700;
        bump(state, d.component.id, seen);
      }
    }
  }

  function env(cmd: Cmd): CommandEnvelope {
    return { id: `cmd-${Date.now().toString(36)}-${++seq}`, at: iso(), author: cmd.author ?? 'owner', type: cmd.type, target: cmd.target, payload: cmd.payload, label: cmd.label, claim: cmd.claim };
  }

  // ---------- command reducer (mutates the given state) ----------
  function apply(state: ProjectState, cmd: CommandEnvelope): void {
    const p = (cmd.payload ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const tgt = cmd.target.endsWith('/') ? undefined : cmd.target.slice(cmd.target.indexOf('/') + 1);
    const lc = tgt ? state.components[tgt] : undefined;
    const c = lc?.component;
    const touch = () => { if (c) c.lifecycle.modified = { at: cmd.at, by: cmd.author }; };
    switch (cmd.type) {
      case 'core.createComponent': {
        const plug = registry.get(p.type);
        const comp: Component = {
          schema: 'myhouse.component/1', id: p.id, workspace: state.workspace.id, type: { id: p.type, version: plug?.manifest.version ?? '0.0.0' },
          name: p.name, folder: p.folder, parts: [], settings: p.settings ?? {}, connectors: [],
          lifecycle: { created: { at: cmd.at, by: cmd.author }, modified: { at: cmd.at, by: cmd.author }, planned: plug?.manifest.maturity === 'planned' || undefined },
        };
        const parts = plug ? plug.definition.create({ workspace: state.workspace.id, id: p.id, at: cmd.at, author: cmd.author }, p.settings ?? {}) : {};
        comp.parts = Object.keys(parts).map(path => ({ path, schema: path }));
        state.components[p.id] = { component: comp, parts };
        bump(state, p.id);
        return;
      }
      case 'core.rename': if (c) { c.name = p.name; if (p.description !== undefined) c.description = p.description; touch(); } return;
      case 'core.move': if (c) { c.folder = p.folder ?? undefined; touch(); } return;
      case 'core.delete': if (c) { c.lifecycle.deleted = { at: cmd.at, by: cmd.author }; } return;
      case 'core.restore': if (c) { delete c.lifecycle.deleted; touch(); } return;
      case 'core.purge': if (tgt) delete state.components[tgt]; return;
      case 'core.duplicate': {
        if (!c || !lc) return;
        const copy = clone(lc);
        copy.component.id = p.newId; copy.component.name = p.name;
        copy.component.lifecycle = { created: { at: cmd.at, by: cmd.author }, modified: { at: cmd.at, by: cmd.author }, planned: c.lifecycle.planned };
        if (!p.withInputs) copy.component.connectors = [];
        state.components[p.newId] = copy; bump(state, p.newId);
        return;
      }
      case 'core.connect': {
        if (!c) return;
        const src = state.components[String(p.source.component)];
        const h = src ? outHash(src, p.source.port) : outHash(srcOf(state, { source: p.source } as Connector), p.source.port);
        const k: Connector = { id: p.id, target: { port: p.target.port }, source: { component: p.source.component, port: p.source.port }, policy: p.policy, filter: p.filter };
        if (h) { if (p.policy === 'pinned') k.pin = { outputHash: h, at: cmd.at }; k.accepted = { outputHash: h, at: cmd.at, by: cmd.author }; }
        c.connectors.push(k); touch(); bump(state, c.id);
        return;
      }
      case 'core.updateConnector': {
        const k = c?.connectors.find(x => x.id === p.connector); if (!k || !c) return;
        Object.assign(k, p.patch);
        if (p.patch?.policy === 'pinned' && !k.pin) { const h = outHash(srcOf(state, k), k.source.port); if (h) k.pin = { outputHash: h, at: cmd.at }; }
        if (p.patch?.policy && p.patch.policy !== 'pinned') delete k.pin;
        if (p.patch?.policy === 'live') { const h = outHash(srcOf(state, k), k.source.port); if (h) k.accepted = { outputHash: h, at: cmd.at, by: cmd.author }; bump(state, c.id); }
        touch(); return;
      }
      case 'core.disconnect': if (c) { c.connectors = c.connectors.filter(k => k.id !== (p.connectorId ?? p.connector)); touch(); bump(state, c.id); } return;
      case 'core.refresh': {
        if (!c) return;
        for (const k of c.connectors.filter(k => !p.connector || k.id === p.connector)) {
          const h = outHash(srcOf(state, k), k.source.port); if (!h) continue;
          k.accepted = { outputHash: h, at: cmd.at, by: cmd.author };
          if (k.policy === 'pinned') k.pin = { ...k.pin!, outputHash: h, at: cmd.at };
        }
        touch(); bump(state, c.id); return;
      }
      case 'core.pin': {
        const k = c?.connectors.find(x => x.id === p.connector); if (!k || !c) return;
        const h = outHash(srcOf(state, k), k.source.port);
        k.policy = 'pinned'; if (h) k.pin = { outputHash: h, at: cmd.at, label: p.label }; touch(); return;
      }
      default: {
        // plugin command: record as a note part so the demo editor can show it
        if (!lc || !c) return;
        const notes = ((lc.parts['notes.yaml'] as { notes?: Json[] } | undefined)?.notes ?? []) as Json[];
        lc.parts = { ...lc.parts, 'notes.yaml': { notes: [...notes, { type: cmd.type, payload: cmd.payload, at: cmd.at }] } };
        touch(); bump(state, c.id);
      }
    }
  }

  function record(label: string, cmds: CommandEnvelope[]): string {
    const cur = current();
    if (!cur) throw new Error('Brak otwartego obszaru roboczego');
    const before = clone(cur);
    for (const c of cmds) apply(cur, c);
    const cs: Changeset = { id: `cs-${Date.now().toString(36)}-${++seq}`, label, author: 'owner', at: iso(), commands: cmds };
    undo = [...undo, { cs, before }].slice(-200); redo = []; dirty = true;
    emit();
    setTimeout(emit, 800); // let 'computing' settle
    return cs.id;
  }

  const target = (id: ComponentId) => `${currentId}/${id}` as const;
  function uniqueId(base: string): ComponentId {
    const cur = current()!; let id = slug(base).slice(0, 40), i = 2;
    while (cur.components[id]) id = `${slug(base).slice(0, 36)}-${i++}`;
    return id;
  }
  function wouldCycle(state: ProjectState, sourceId: string, targetId: string): string[] | undefined {
    // edge source → target closes a loop if target already reaches source downstream
    const next = (n: string) => Object.values(state.components).filter(d => !d.component.lifecycle.deleted && d.component.connectors.some(k => String(k.source.component) === n)).map(d => d.component.id);
    const prev = new Map<string, string>(); const stack = [targetId]; const seen = new Set([targetId]);
    while (stack.length) {
      const n = stack.pop()!;
      if (n === sourceId) { const path = [n]; let x = n; while (prev.has(x)) { x = prev.get(x)!; path.unshift(x); } return [sourceId, ...path]; }
      for (const m of next(n)) if (!seen.has(m)) { seen.add(m); prev.set(m, n); stack.push(m); }
    }
    return undefined;
  }

  const runtime: ProjectRuntime & { debugState(): Record<WorkspaceId, ProjectState> } = {
    debugState: () => projects,
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    getSnapshot: () => snapshot,
    async listWorkspaces() { return summaries(); },
    async openWorkspace(id) {
      if (currentId === id && !error) return;
      loading = true; error = null; emit();
      await new Promise(r => setTimeout(r, latency));
      loading = false;
      if (!projects[id]) { currentId = null; error = `Nie znaleziono obszaru roboczego „${id}”.`; }
      else { if (currentId !== id) { undo = []; redo = []; dirty = false; } currentId = id; }
      emit();
    },
    async createWorkspace({ name, kind = 'house', description }) {
      let id = slug(name), i = 2; while (projects[id]) id = `${slug(name)}-${i++}`;
      projects[id] = { workspace: { schema: 'myhouse.workspace/1', id, name, description, kind, units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', folders: [], settings: {}, roles: [{ user: 'owner', role: 'owner' }] }, components: {} };
      versions[id] = []; emit(); return id;
    },
    updateWorkspace(id, patch) {
      const p = projects[id]; if (!p) return;
      if (id === currentId) {
        const before = clone(p); Object.assign(p.workspace, patch);
        const cs: Changeset = { id: `cs-${++seq}`, label: 'Zmiana obszaru roboczego', author: 'owner', at: iso(), commands: [env({ type: 'core.updateWorkspace', target: `${id}/`, payload: clone(patch) as Json })] };
        undo = [...undo, { cs, before }]; redo = []; dirty = true;
      } else Object.assign(p.workspace, patch);
      emit();
    },
    async readWorkspace(id) { const st = projects[id]; if (!st) throw new Error(`No workspace ${id}`); return { state: st, outputs: {} }; },
    async idle() { /* the fake computes synchronously */ },
    async deleteWorkspace(id) { delete projects[id]; if (currentId === id) { currentId = null; undo = []; redo = []; dirty = false; } emit(); },

    dispatch(cmd) { const e = env(cmd); return record(cmd.label ?? cmd.type, [e]); },
    transact(label, cmds) { return record(label, cmds.map(env)); },

    createComponent({ type, name, folder, settings, connect }) {
      const id = uniqueId(name);
      const cmds = [env({ type: 'core.createComponent', target: `${currentId}/`, payload: { id, type, name, folder: folder ?? null, settings: (settings ?? {}) as Json } as Json })];
      for (const r of connect ?? []) {
        const req = { ...r, target: { ...r.target, component: r.target.component || id } };
        const plug = registry.get(type);
        const policy = req.policy ?? plug?.manifest.ports.inputs.find(p => p.name === req.target.port)?.defaultPolicy ?? 'live';
        cmds.push(env({ type: 'core.connect', target: target(req.target.component), payload: { id: `c-${req.target.port}-${++seq}`, target: req.target, source: req.source, policy, filter: req.filter ?? null } as unknown as Json }));
      }
      record(`Utworzono „${name}”`, cmds);
      return id;
    },
    renameComponent(id, name, description) { record('Zmiana nazwy', [env({ type: 'core.rename', target: target(id), payload: { name, description: description ?? null } as Json })]); },
    moveComponent(id, folder) { record('Przeniesienie do folderu', [env({ type: 'core.move', target: target(id), payload: { folder: folder ?? null } })]); },
    deleteComponent(id) { record('Usunięcie do kosza', [env({ type: 'core.delete', target: target(id), payload: {} })]); },
    restoreComponent(id) { record('Przywrócenie z kosza', [env({ type: 'core.restore', target: target(id), payload: {} })]); },
    purgeComponent(id) { record('Usunięcie na zawsze', [env({ type: 'core.purge', target: target(id), payload: {} })]); },
    duplicateComponent(id, withInputs) {
      const src = current()?.components[id]; if (!src) throw new Error('Nie ma takiego składnika');
      const name = `${src.component.name} (kopia)`; const newId = uniqueId(name);
      record(withInputs ? 'Duplikat z wejściami' : 'Duplikat', [env({ type: 'core.duplicate', target: target(id), payload: { newId, name, withInputs } })]);
      return newId;
    },
    canConnect(req: ConnectRequest): ConnectCheck {
      const cur = current(); if (!cur) return { ok: false, reason: 'Brak otwartego obszaru roboczego.' };
      const t = cur.components[req.target.component];
      if (!t || t.component.lifecycle.deleted) return { ok: false, reason: 'Nie ma składnika docelowego.' };
      const src = srcOf(cur, { source: req.source } as Connector);
      if (!src || src.component.lifecycle.deleted) return { ok: false, reason: 'Nie ma składnika źródłowego.' };
      if (src.component.id === t.component.id && src.component.workspace === cur.workspace.id) return { ok: false, reason: 'Składnik nie może zasilać sam siebie.', cyclePath: [t.component.id, t.component.id] };
      const inPort = manifestOf(t.component)?.ports.inputs.find(p => p.name === req.target.port);
      const outPort = manifestOf(src.component)?.ports.outputs.find(p => p.name === req.source.port);
      if (!inPort || !outPort) return { ok: false, reason: 'Nie ma takiego wejścia albo wyjścia.' };
      if (!contractsCompatible(outPort.contract, inPort.contract)) return { ok: false, reason: `„${t.component.name}” nie przyjmuje danych „${outPort.label.pl}” na wejściu „${inPort.label.pl}”.` };
      const existing = t.component.connectors.filter(k => k.target.port === req.target.port);
      if (existing.some(k => String(k.source.component) === String(req.source.component) && k.source.port === req.source.port)) return { ok: false, reason: 'To połączenie już istnieje.' };
      if (!inPort.cardinality.endsWith('n') && existing.length) return { ok: false, reason: `Wejście „${inPort.label.pl}” przyjmuje tylko jedno połączenie. Najpierw rozłącz obecne.` };
      if (!String(req.source.component).includes('/')) {
        const cyc = wouldCycle(cur, String(req.source.component), req.target.component);
        if (cyc) return { ok: false, reason: 'Połączenie zamknęłoby pętlę.', cyclePath: cyc };
      }
      return { ok: true };
    },
    connect(req) {
      const chk = runtime.canConnect(req); if (!chk.ok) throw new Error(chk.reason);
      const t = current()!.components[req.target.component].component;
      const policy: RefreshPolicy = req.policy ?? manifestOf(t)?.ports.inputs.find(p => p.name === req.target.port)?.defaultPolicy ?? 'live';
      const id = `c-${req.target.port}-${Date.now().toString(36)}${++seq}`;
      record('Połączenie', [env({ type: 'core.connect', target: target(req.target.component), payload: { id, target: req.target, source: req.source, policy, filter: req.filter ?? null } as unknown as Json })]);
      return id;
    },
    updateConnector(t, connector, patch) { record('Zmiana połączenia', [env({ type: 'core.updateConnector', target: target(t), payload: { connector, patch: patch as Json } })]); },
    disconnect(t, connectorId) { record('Rozłączenie', [env({ type: 'core.disconnect', target: target(t), payload: { connectorId } })]); },
    refresh(t, connector) { record('Przyjęcie zmian źródła', [env({ type: 'core.refresh', target: target(t), payload: { connector: connector ?? null } })]); },
    pin(t, connector, label) { record('Przypięcie wersji', [env({ type: 'core.pin', target: target(t), payload: { connector, label: label ?? null } })]); },

    undo() {
      const cur = current(); const u = undo[undo.length - 1]; if (!cur || !u) return;
      const after = clone(cur); projects[currentId!] = u.before; undo = undo.slice(0, -1); redo = [...redo, { ...u, after }]; dirty = true; emit();
    },
    redo() {
      const r = redo[redo.length - 1]; if (!r || !currentId) return;
      const before = clone(projects[currentId]); projects[currentId] = r.after; redo = redo.slice(0, -1); undo = [...undo, { cs: r.cs, before }]; dirty = true; emit();
    },
    discardDraft() {
      if (!undo.length || !currentId) return;
      projects[currentId] = undo[0].before; undo = []; redo = []; dirty = false; emit();
    },

    async impact(cmds) {
      const cur = current(); if (!cur) return { items: [], problemsAdded: [], problemsRemoved: [] };
      const before = statusesOf(cur); const pBefore = problemsOf(cur, before);
      const fork = clone(cur);
      const savedRevs = { ...revs }; const savedComputing = { ...computingUntil };
      for (const c of cmds) apply(fork, env(c));
      const restore = (target: Record<string, number>, saved: Record<string, number>) => { for (const key of Object.keys(target)) delete target[key]; Object.assign(target, saved); };
      restore(revs, savedRevs); restore(computingUntil, savedComputing);
      const after = statusesOf(fork); const pAfter = problemsOf(fork, after);
      const items: ImpactItem[] = [];
      const touched = new Set(cmds.map(c => c.target.slice(c.target.indexOf('/') + 1)));
      for (const id of Object.keys(after)) {
        const b = before[id]?.freshness, a = after[id].freshness;
        const changedHash = JSON.stringify(cur.components[id]?.component.state?.outputs) !== JSON.stringify(fork.components[id]?.component.state?.outputs);
        if (b === a && !changedHash && !touched.has(id)) continue;
        const change: ImpactItem['change'] = a === 'blocked' || a === 'incomplete' && b !== 'incomplete' ? 'blocked' : a === 'stale' ? 'needs-update' : a === 'pinned-behind' ? 'pinned-behind' : changedHash ? 'recomputed' : 'unchanged';
        const name = fork.components[id].component.name;
        items.push({ component: id, change, summary: a === 'incomplete' && b !== 'incomplete' ? `${name}: brak wymaganego wejścia` : change === 'recomputed' ? `${name}: wyniki przeliczą się` : `${name}: ${a}` });
      }
      const key = (p: Problem) => p.id;
      return { items, problemsAdded: pAfter.filter(p => !pBefore.some(q => key(q) === key(p))), problemsRemoved: pBefore.filter(p => !pAfter.some(q => key(q) === key(p))) } satisfies ImpactReport;
    },

    async stageFile(component, file) { return { path: `workspaces/${currentId}/components/${component}/files/${file.name}`, sha256: hashOf(file.name).slice(7), size: file.size }; },
    blobUrl: path => `about:blank#${encodeURIComponent(path)}`,

    async save(message) {
      if (!currentId) throw new Error('Brak otwartego obszaru roboczego');
      await new Promise(r => setTimeout(r, latency));
      const list = versions[currentId] ?? (versions[currentId] = []);
      const v = { id: `v${list.length + 1}`, message: message || 'Zapis wersji', at: iso() };
      list.push(v); dirty = false; emit();
      return { version: v.id };
    },
    async history(limit = 50) { return [...(currentId ? versions[currentId] ?? [] : [])].reverse().slice(0, limit); },
    async exportBundle(opts?: { workspace?: string }) {
      const files: Record<string, string> = {};
      for (const [id, p] of Object.entries(projects)) if (!opts?.workspace || opts.workspace === id) files[`workspaces/${id}/project.json`] = JSON.stringify(p);
      return new Blob([JSON.stringify({ format: 'myhouse.bundle/1', exportedAt: iso(), files, blobs: {} }, null, 2)], { type: 'application/json' });
    },
    async importBundle(file) {
      const b = JSON.parse(await file.text()) as { format?: string; files?: Record<string, string> };
      if (b.format !== 'myhouse.bundle/1' || !b.files) throw new Error('To nie jest pakiet my-house (.myhouse.json).');
      const ids: string[] = [];
      for (const [path, text] of Object.entries(b.files)) {
        const m = /^workspaces\/([^/]+)\/project\.json$/.exec(path); if (!m) continue;
        projects[m[1]] = JSON.parse(text) as ProjectState; versions[m[1]] ??= []; ids.push(m[1]);
      }
      emit(); return { workspaces: ids };
    },

    component: id => current()?.components[id],
    find(query) {
      const q = query.trim().toLowerCase(); const cur = current(); if (!q || !cur) return [];
      const res: ReturnType<ProjectRuntime['find']> = [];
      for (const { component: c } of Object.values(cur.components)) {
        if (c.lifecycle.deleted) continue;
        if (c.name.toLowerCase().includes(q) || c.id.includes(q)) res.push({ kind: 'component', id: c.id, label: c.name });
        for (const e of demoElements(c)) if (e.id.toLowerCase().startsWith(q) || e.label.toLowerCase().includes(q)) res.push({ kind: 'element', id: e.id, label: `${e.label} · ${c.name}`, urn: `${cur.workspace.id}/${c.id}#${e.id}` as Urn });
      }
      return res.slice(0, 40);
    },
  };
  return runtime;
}

// ---------- synthetic demo data (anonymised, invented) ----------
function demoElements(c: Component): { id: string; label: string }[] {
  const rooms = [['P01', 'Wiatrołap'], ['P02', 'Hol'], ['P03', 'Salon'], ['P04', 'Kuchnia'], ['P05', 'Spiżarnia'], ['P06', 'Sypialnia'], ['P07', 'Łazienka'], ['P08', 'Pom. techniczne']];
  switch (c.type.id) {
    case 'myhouse.model': return rooms.map(([id, n]) => ({ id, label: `${id} · ${n}` }));
    case 'myhouse.floorplan': return Array.from({ length: 16 }, (_, i) => { const id = `W${String(i + 1).padStart(2, '0')}`; return { id, label: `${id} · Ściana` }; })
      .concat([{ id: 'D01', label: 'D01 · Drzwi wejściowe' }, { id: 'D03', label: 'D03 · Drzwi do łazienki' }]);
    case 'myhouse.survey': return Array.from({ length: 20 }, (_, i) => { const id = `L${String(i + 1).padStart(2, '0')}`; return { id, label: `${id} · Pomiar` }; });
    default: return [];
  }
}

function fakePayload(ws: string, c: Component, contract: string): unknown {
  const id = contract.split('@')[0];
  if (id === 'RoomSet') return { rooms: demoElements({ ...c, type: { id: 'myhouse.model', version: '1' } }).map((e, i) => ({ urn: `${ws}/${c.id}#${e.id}`, number: e.id, name: e.label.split(' · ')[1], area_m2: 4 + i * 2.25 })) };
  if (id === 'Measurements') return { readings: demoElements(c).map((e, i) => ({ key: e.id, label: e.label, value_mm: 900 + i * 135, status: i === 13 ? 'to_verify' : 'measured' })) };
  if (id === 'Quantities') return { lines: [{ item: 'Płytka 60×120', unit: 'm2', qty: 18.4 }, { item: 'Klej', unit: 'kg', qty: 96 }] };
  return { summary: `${id} z „${c.name}”` };
}

function demoHistory(now: Date): { id: string; message: string; at: string }[] {
  const d = (days: number) => new Date(now.getTime() - days * 86400000).toISOString();
  return [{ id: 'v1', message: 'Import z pakietu', at: d(12) }, { id: 'v2', message: 'Pomiary parteru po wizycie na budowie', at: d(3) }];
}

function demoProjects(now: Date): Record<WorkspaceId, ProjectState> {
  const ago = (h: number) => ({ at: new Date(now.getTime() - h * 3600000).toISOString(), by: 'owner' as Author });
  const H = (s: string) => hashOf(s);
  const ws = 'dom-demo';
  const comp = (id: string, type: string, name: string, h: number, extra: Partial<Component> = {}, outs: string[] = []): LoadedComponent => ({
    component: {
      schema: 'myhouse.component/1', id, workspace: ws, type: { id: `myhouse.${type}`, version: '1.0.0' }, name, parts: [{ path: 'notes.yaml', schema: 'notes/1' }], settings: {}, connectors: [],
      lifecycle: { created: ago(h + 200), modified: ago(h) }, ...extra,
      state: { definitionHash: H(id + '#def1'), outputs: Object.fromEntries(outs.map(o => [o, { hash: H(`${id}/${o}#1`), computedWith: H(id + '#in1'), at: ago(h).at }])) },
    },
    parts: { 'notes.yaml': { notes: [] } },
  });
  const k = (id: string, port: string, src: string, srcPort: string, policy: RefreshPolicy, o: Partial<Connector> = {}): Connector =>
    ({ id, target: { port }, source: { component: src, port: srcPort }, policy, accepted: { outputHash: H(`${src}/${srcPort}#1`), at: ago(24).at, by: 'owner' }, ...o });

  const house: ProjectState = {
    workspace: {
      schema: 'myhouse.workspace/1', id: ws, name: 'Dom demonstracyjny', description: 'Przykładowy dom do pokazu powłoki (dane wymyślone).', kind: 'house',
      units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', settings: {}, roles: [{ user: 'owner', role: 'owner' }],
      folders: [{ id: 'zrodla', name: 'Źródła' }, { id: 'lazienka', name: 'Łazienka' }],
    },
    components: {},
  };
  const list: LoadedComponent[] = [
    comp('dokumentacja', 'documents', 'Dokumentacja – rzuty archiwalne', 300, { folder: 'zrodla' }, ['files', 'pages']),
    comp('pomiary-parter', 'survey', 'Pomiary – parter', 2, { folder: 'zrodla', settings: { demoVerify: true }, connectors: [k('c-evidence', 'evidence', 'dokumentacja', 'files', 'live')] }, ['measurements']),
    comp('podklad-parter', 'underlay', 'Podkład – rzut parteru', 90, { folder: 'zrodla', lifecycle: { created: ago(300), modified: ago(90), planned: true }, connectors: [k('c-source', 'source', 'dokumentacja', 'pages', 'live')] }, ['underlay']),
    comp('rzut-parter', 'floorplan', 'Rzut – parter', 5, { connectors: [
      k('c-measurements', 'measurements', 'pomiary-parter', 'measurements', 'review', { accepted: { outputHash: H('pomiary-parter/measurements#0'), at: ago(30).at, by: 'owner' } }),
      k('c-underlay', 'underlay', 'podklad-parter', 'underlay', 'live')] }, ['level']),
    comp('rzut-pietro', 'floorplan', 'Rzut – piętro', 70, { connectors: [k('c-measurements', 'measurements', 'pomiary-szkic', 'measurements', 'live')] }, ['level']),
    comp('model', 'model', 'Model budynku', 5, { connectors: [k('c-parter', 'levels', 'rzut-parter', 'level', 'live'), k('c-pietro', 'levels', 'rzut-pietro', 'level', 'live')] }, ['rooms', 'surfaces', 'levelDefs', 'scene']),
    comp('karta-p07', 'room', 'Karta pomieszczenia – Łazienka P07', 20, { folder: 'lazienka', connectors: [
      k('c-rooms', 'rooms', 'model', 'rooms', 'live', { filter: { kind: 'elements', urns: [`${ws}/model#P07`] } }),
      k('c-measurements', 'measurements', 'pomiary-parter', 'measurements', 'live')] }, ['room', 'view']),
    comp('okladziny-p07', 'cladding', 'Okładziny – Łazienka P07', 26, { folder: 'lazienka', connectors: [
      k('c-surfaces', 'surfaces', 'model', 'surfaces', 'live', { filter: { kind: 'elements', urns: [`${ws}/model#P07`] } }),
      k('c-products', 'products', 'biblioteka/plytki', 'products', 'live')] }, ['quantities', 'view']),
    comp('zestawienie', 'schedule', 'Zestawienie powierzchni', 6, { connectors: [k('c-rooms', 'rooms', 'model', 'rooms', 'live'), k('c-q', 'quantities', 'okladziny-p07', 'quantities', 'live')] }, ['table']),
    comp('koszty', 'costs', 'Koszty wykończenia', 48, { lifecycle: { created: ago(120), modified: ago(48), planned: true }, connectors: [k('c-quantities', 'quantities', 'okladziny-p07', 'quantities', 'live')] }, ['budget']),
    comp('arkusze', 'sheet', 'Arkusze dla wykonawcy', 72, { connectors: [
      k('c-view-p07', 'view', 'karta-p07', 'view', 'pinned', { pin: { outputHash: H('karta-p07/view#0'), at: ago(72).at, label: 'wydanie A' } }),
      k('c-view-okl', 'view', 'okladziny-p07', 'view', 'pinned', { pin: { outputHash: H('okladziny-p07/view#1'), at: ago(72).at, label: 'wydanie A' } })] }, ['pdf']),
    comp('dzialka', 'site', 'Działka', 400, {}, ['site']),
    comp('pomiary-szkic', 'survey', 'Pomiary – stary szkic', 80, { folder: 'zrodla', lifecycle: { created: ago(500), modified: ago(80), deleted: ago(72) } }, ['measurements']),
  ];
  for (const c of list) house.components[c.component.id] = c;

  const lib: ProjectState = {
    workspace: { schema: 'myhouse.workspace/1', id: 'biblioteka', name: 'Biblioteka produktów', kind: 'library', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', settings: {}, roles: [{ user: 'owner', role: 'owner' }], folders: [] },
    components: {},
  };
  const plytki = comp('plytki', 'library', 'Płytki – próbki', 200, {}, ['products']); plytki.component.workspace = 'biblioteka';
  lib.components.plytki = plytki;
  const sandbox: ProjectState = {
    workspace: { schema: 'myhouse.workspace/1', id: 'piaskownica', name: 'Piaskownica', description: 'Miejsce na próby.', kind: 'sandbox', units: { length: 'mm', area: 'm2', currency: 'PLN' }, stage: 'concept', settings: {}, roles: [{ user: 'owner', role: 'owner' }], folders: [] },
    components: {},
  };
  return { [ws]: house, biblioteka: lib, piaskownica: sandbox };
}

export type { Workspace };
