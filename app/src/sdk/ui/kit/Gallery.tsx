// Kit gallery: every component of the one UI kit in its states (E06-F01-S02, ux-v2 plan S1a). Rendered by
// Settings › Design system (lazy chunk – never in the boot path) and snapshotted by kit.test.tsx for visual review.
// Synthetic sample content only.
import { useState } from 'react';
import {
  Banner, Button, Card, Dialog, EmptyState, IconButton, Input, Kbd, MaturityBadge, Menu, Pill, Ribbon, SearchBox, Segmented, Select, Skeleton,
  StatusPill, Table, Tabs, useToast,
} from './components';
import { CATEGORIES, DATA_TYPES, FRESHNESS, type Freshness } from './tokens';
import { I, PortGlyph } from './icons';
import { Checkbox, Disclosure, Field, FieldList, FieldRow, NumberField } from './form';
import { RemarkCard, StateView } from './state';
import { CatalogGrid, ListRows, PageStrip, Toolbar } from './collections';

export default function KitGallery({ locale = 'en', lead }: { locale?: 'pl' | 'en'; lead?: string }) {
  const toast = useToast();
  const [dlg, setDlg] = useState(false);
  const [seg, setSeg] = useState('basic');
  const [tab, setTab] = useState('parts');
  const [q, setQ] = useState('');
  const [chk, setChk] = useState(true);
  const [width, setWidth] = useState<number | null>(900);
  const [row, setRow] = useState<string | null>('r2');
  const [pick, setPick] = useState<string | null>(null);
  const [page, setPage] = useState('a01');
  const [tool, setTool] = useState('select');
  const fresh = Object.keys(FRESHNESS) as Freshness[];
  return (
    <div className="ds-gallery">
      {lead && <p className="ds-hint" style={{ margin: 0 }}>{lead}</p>}
      <Card><h3 className="ds-h3">Button</h3>
        <div className="ds-row"><Button variant="primary" icon={I.create}>Primary</Button><Button>Secondary</Button><Button variant="ghost">Ghost</Button><Button variant="danger" icon={I.trash}>Danger</Button>
          <Button variant="primary" loading>Loading</Button><Button disabled>Disabled</Button><Button size="sm">Small</Button><Button size="lg" variant="primary">Large</Button></div>
        <div className="ds-row"><IconButton icon={I.undo} label="Icon button" /><IconButton icon={I.pin} label="Active" active /><IconButton icon={I.redo} label="Disabled" disabled /><IconButton icon={I.problems} label="Badge" badge={3} />
          <button type="button" className="ds-iconbtn ds-iconbtn--outline" aria-label="Outlined icon button"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d={I.edit} /></svg></button>
          <Menu label="Menu" items={[{ id: 'open', label: 'Open', icon: I.open }, { id: 'dup', label: 'Duplicate', icon: I.copy }, { id: 's', label: '', separator: true }, { id: 'del', label: 'Delete', icon: I.trash, danger: true }]} />
          <Kbd>Ctrl K</Kbd></div>
      </Card>
      <Card><h3 className="ds-h3">Toolbar (roving tabindex)</h3>
        <Toolbar label="Draw" items={[
          { id: 'g-select', label: 'Select', icon: I.check, shortcut: 'V', active: tool === 'select', onClick: () => setTool('select') },
          { id: 'g-wall', label: 'Wall', icon: I.edit, shortcut: 'W', active: tool === 'wall', onClick: () => setTool('wall') },
          { id: 'g-room', label: 'Room', icon: I.layout, shortcut: 'R', active: tool === 'room', onClick: () => setTool('room') },
          { id: 'g-dim', label: 'Dimension', icon: I.fit, disabled: { reason: 'Draw a wall first' }, groupStart: true },
        ]} />
      </Card>
      <Card><h3 className="ds-h3">StatusPill · Pill · Maturity</h3>
        <div className="ds-row">{fresh.map(f => <StatusPill key={f} freshness={f} locale={locale} />)}</div>
        <div className="ds-row"><Pill>Neutral</Pill><Pill tone="accent">Accent</Pill><Pill tone="success" glyph="✓">Success</Pill><Pill tone="warning" glyph="⚠">Warning</Pill><Pill tone="danger" glyph="✕">Danger</Pill><Pill onRemove={() => undefined}>Removable</Pill>
          <MaturityBadge maturity="ready" locale={locale} /><MaturityBadge maturity="basic" locale={locale} /><MaturityBadge maturity="preview" locale={locale} /><MaturityBadge maturity="planned" locale={locale} /></div>
      </Card>
      <Card><h3 className="ds-h3">Data types · port glyphs (filled / hollow / ring / error)</h3>
        <div className="ds-gallery__dt">{DATA_TYPES.map(d => (
          <div key={d.id} className="ds-row"><PortGlyph glyph={d.glyph} color={d.color} size={16} /><PortGlyph glyph={d.glyph} color={d.color} fill="hollow" size={16} /><PortGlyph glyph={d.glyph} color={d.color} fill="ring" size={16} /><PortGlyph glyph={d.glyph} color={d.color} fill="error" size={16} />
            <svg width="40" height="8" aria-hidden="true"><path d="M0 4h40" stroke={d.color} strokeWidth="2" /></svg><span>{d.label[locale]}</span><code>{d.cssVar}</code></div>
        ))}</div>
        <div className="ds-row">{CATEGORIES.map(c => <span key={c.id} className="ds-gallery__cat"><span className="ds-gallery__dot" style={{ background: c.color }} />{c.label[locale]}</span>)}</div>
      </Card>
      <Card><h3 className="ds-h3">Inputs</h3>
        <div className="ds-gallery__inputs">
          <Input label="Input" placeholder="Placeholder" /><Input label="With unit" defaultValue="2680" suffix="mm" /><Input label="Error" defaultValue="12" error="Enter a thickness between 50 and 600 mm" /><Input label="Disabled" disabled defaultValue="—" />
          <Select label="Select" value="a" onChange={() => undefined} options={[{ value: 'a', label: 'Option A' }, { value: 'b', label: 'Option B' }]} />
          <div className="ds-field"><span className="ds-label">SearchBox</span><SearchBox label="Search" placeholder="Search or type a command" value={q} onChange={setQ} kbd="Ctrl K" /></div>
        </div>
        <div className="ds-row"><Segmented label="Mode" value={seg} onChange={setSeg} options={[{ value: 'basic', label: 'Basic' }, { value: 'pro', label: 'Pro' }]} />
          <Segmented size="sm" label="View" value="plan" onChange={() => undefined} options={[{ value: 'plan', label: 'Plan' }, { value: 'terrain', label: 'Terrain 3D' }]} /></div>
        <Tabs label="Tabs" value={tab} onChange={setTab} items={[{ id: 'parts', label: 'Parts', count: 7 }, { id: 'deps', label: 'Dependencies' }, { id: 'history', label: 'History' }]} />
      </Card>
      <Card><h3 className="ds-h3">Field · NumberField · Checkbox · Disclosure</h3>
        <div className="ds-gallery__inputs">
          <Field label="Room name" hint="Shown on the plan and in schedules.">{f => <div className="ds-input"><input {...f} defaultValue="Living room" /></div>}</Field>
          <NumberField label="Width" value={width} unit="cm" min={600} max={3000} onCommit={v => setWidth(v)} hint="Type 90, 90 cm or 900 mm." />
          <NumberField label="Height" value={2650} unit="mm" error="Enter a height between 2200 and 4000 mm." onCommit={() => undefined} />
          <NumberField label="Angle" kind="number" value={null} unit="°" emptyText="— mixed —" onCommit={() => undefined} />
        </div>
        <div className="ds-row"><Checkbox label="Show dimensions" checked={chk} onChange={setChk} /><Checkbox label="Some layers" checked={false} indeterminate onChange={() => undefined} /><Checkbox label="Disabled" checked={false} disabled onChange={() => undefined} /></div>
        <FieldRow label="Net area" value="37.73 m²" />
        <FieldList className="ds-flist" rows={[['Perimeter', '25.6 m'], ['Volume', '100.0 m³']]} />
        <Disclosure marked>
          <FieldRow label="Floor finish" value="Oak boards" />
        </Disclosure>
      </Card>
      <Card><h3 className="ds-h3">StateView</h3>
        <div className="ds-gallery__states">
          <StateView kind="empty" compact icon={I.layout} text="The plan is empty. Draw the first wall, or start from a file." primary={{ label: 'Draw walls', onClick: () => undefined }} secondary={{ label: 'Upload a plan', onClick: () => undefined }} />
          <StateView kind="loading" delayMs={0} text="Opening the 3D model…" skeleton={<Skeleton rows={2} />} />
          <StateView kind="error" compact title="The 3D view could not start" text="The 3D view could not start on this device." primary={{ label: 'Try again', onClick: () => undefined }} secondary={{ label: 'Open the floor plan', onClick: () => undefined }} details="WebGL context lost (synthetic sample)" />
          <StateView kind="nothing-selected" />
        </div>
      </Card>
      <Card><h3 className="ds-h3">RemarkCard</h3>
        <RemarkCard kind="fix" title="Living room: too little daylight" basis="WT 2026 §53 ust. 2" fix={{ label: 'Enlarge window O2 to 180 × 150 cm', onClick: () => undefined }} onShow={() => undefined}>
          Windows give 1/10 of the floor area; at least 1/8 is required.
        </RemarkCard>
        <RemarkCard kind="consider" title="Hall: door swings into the corridor">A sliding door would free 0.8 m² of floor.</RemarkCard>
      </Card>
      <Card><h3 className="ds-h3">ListRows · CatalogGrid · PageStrip</h3>
        <div className="ds-gallery__panes">
          <ListRows label="Elements" selected={row} onSelect={setRow} groups={[
            { id: 'rooms', label: 'Rooms', rows: [{ id: 'r1', label: 'Living room', value: '37.7 m²' }, { id: 'r2', label: 'Kitchen', value: '12.4 m²' }] },
            { id: 'windows', label: 'Windows', rows: [{ id: 'w1', label: 'O1', value: '120 × 150' }] },
          ]} />
          <CatalogGrid label="Catalog" selected={pick} onPick={setPick} query={q} onQuery={setQ} hint="Click a product, then a place on the drawing. Dragging works too."
            chips={[{ value: 'all', label: 'All' }, { value: 'bath', label: 'Bathroom' }]} chip="all" onChip={() => undefined}
            items={[{ id: 'p1', title: 'Washbasin 60', subtitle: '600 × 460 mm' }, { id: 'p2', title: 'Shower tray 90', subtitle: '900 × 900 mm' }].filter(x => !q || x.title.toLowerCase().includes(q.toLowerCase()))} />
          <PageStrip pages={[{ id: 'a01', label: 'A-01 Plan' }, { id: 'a02', label: 'A-02 Sections' }]} value={page} onChange={setPage} />
        </div>
      </Card>
      <Card><h3 className="ds-h3">Ribbon (legacy, replaced in S2)</h3>
        <Ribbon tabs={[{ id: 'h', label: 'Home' }, { id: 'i', label: 'Insert' }]} activeTab="h" groups={[
          { id: 'e', label: 'Edit', commands: [{ id: 'g-undo', label: 'Undo', icon: I.undo }, { id: 'g-redo', label: 'Redo', icon: I.redo, disabled: true }] },
          { id: 't', label: 'Tools', commands: [{ id: 'g-sel', label: 'Select', icon: I.check, active: true }, { id: 'g-draw', label: 'Draw', icon: I.edit }, { id: 'g-move', label: 'Move', icon: I.move, size: 'small' }] },
        ]} />
      </Card>
      <Card><h3 className="ds-h3">Table · Skeleton · Banner · EmptyState</h3>
        <Table label="Parts" rows={[{ id: '1', n: 'Floor plan – ground floor', s: 'fresh' as Freshness }, { id: '2', n: 'Finishes – bathroom', s: 'stale' as Freshness }]} rowKey={r => r.id} selected="2" onRowClick={() => undefined}
          columns={[{ key: 'n', header: 'Name', render: r => r.n }, { key: 's', header: 'State', render: r => <StatusPill freshness={r.s} locale={locale} /> }, { key: 'a', header: 'Area', align: 'right', render: () => <span className="ds-num">5.62 m²</span> }]} />
        <Skeleton rows={2} />
        <Banner tone="warning" glyph="⚠" action={<Button size="sm">Review</Button>}>Two parts need a review.</Banner>
        <EmptyState compact text="One sentence about what belongs here, and one primary action." primary={<Button variant="primary">Action</Button>} />
      </Card>
      <Card><h3 className="ds-h3">Dialog · Toast</h3>
        <div className="ds-row"><Button onClick={() => setDlg(true)}>Dialog</Button><Button onClick={() => toast({ text: '3 walls deleted', action: { label: 'Undo', onClick: () => undefined } })}>Toast</Button></div>
        <Dialog open={dlg} onClose={() => setDlg(false)} title="Dialog" footer={<><Button onClick={() => setDlg(false)}>Cancel</Button><Button variant="primary" onClick={() => setDlg(false)}>Save</Button></>}>
          <Input label="Name" data-autofocus />
        </Dialog>
      </Card>
    </div>
  );
}
