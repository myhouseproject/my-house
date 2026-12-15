// Plan + wall (#826) and Unfolded room (#827): the 2D wall views beside / instead of the plan. Both draw with the
// room sheet's own unfolding (sdk/drawing unfoldRoom over the room type's placedSurfaces), so there is one
// unfolding in the app. Openings come with the wall surfaces; tiles, fittings and units come from the open item's
// own outputs (finish layouts, service points, placements). A lazy chunk: Plan never loads it, and it never loads
// the 3D engine.
import { useMemo } from 'react';
import type { ComponentId } from '../../core/model';
import type { ResolvedInputs } from '../../sdk/plugin';
import { drawingPage, pageToSvg, unfoldRoom, type P } from '../../sdk/drawing';
import { placedSurfaces } from '../../types/room/compute';
import { Button } from '../../sdk/ui/kit';
import { useShell } from '../context';
import { ViewModeSwitch } from './ViewModeSwitch';
import { faceOfWall, frag, roomWalls, roomsFor, selectedRoom, stepWall, surfacesFor, topWall, wallsFor } from '../wallViews';

const feed = (port: string, payload: unknown) => ({ connectorId: `vm-${port}`, payload });

/** What the open item draws on walls: any of its outputs shaped like a finish layout, service points or placements. */
function layersOf(out: Record<string, unknown> | undefined): Partial<ResolvedInputs> {
  const r: Partial<ResolvedInputs> = {};
  for (const v of Object.values(out ?? {})) {
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    const port = Array.isArray(o.finishes) ? 'finishes' : Array.isArray(o.points) ? 'services' : Array.isArray(o.placements) ? 'placements' : null;
    if (port) (r[port] ??= []).push(feed(port, v));
  }
  return r;
}

export default function WallViewsPane({ ws, item, mode, sel, onSelect }: { ws: string; item: ComponentId; mode: 'plan-wall' | 'unfolded'; sel: readonly string[]; onSelect(urns: string[]): void }) {
  const { snap, t, locale } = useShell();
  const st = snap.current!, outputs = snap.outputs ?? {};
  const surfaces = surfacesFor(st, outputs, item);
  const rooms = roomsFor(st, outputs, item);
  const face = surfaces ? faceOfWall(wallsFor(st, outputs, item), surfaces, sel) : undefined;
  const room = selectedRoom(rooms, sel, face);
  const walls = surfaces && room ? roomWalls(surfaces, room.urn) : [];
  const picked = face && room && walls.find(w => frag(w.urn) === frag(face.urn) && frag(w.room) === frag(room.urn));
  const at = picked ? walls.indexOf(picked) : walls.find(w => sel.some(u => frag(u) === frag(w.urn))) ? walls.findIndex(w => sel.some(u => frag(u) === frag(w.urn))) : topWall(walls);

  const svg = useMemo(() => {
    if (!room || !walls.length) return '';
    const inputs: ResolvedInputs = { surfaces: [feed('surfaces', { surfaces })], ...layersOf(outputs[item]) } as ResolvedInputs;
    const placed = placedSurfaces(room.urn, inputs);
    const label = room.name || frag(room.urn);
    const d = mode === 'unfolded'
      ? unfoldRoom({ urn: room.urn, label, floor: room.polygon as P[], walls: placed.walls, ...(placed.floor ? { floorSurface: placed.floor } : {}), ...(placed.ceiling ? { ceiling: placed.ceiling } : {}) }, { layout: 'cross', unit: 'cm', detail: 'overview', locale })
      : unfoldRoom({ urn: room.urn, label, floor: room.polygon as P[], walls: [placed.walls[at]].filter(Boolean) }, { layout: 'strip', unit: 'cm', detail: 'room', locale });
    return d.items.length ? pageToSvg(drawingPage(d, mode === 'unfolded' ? 50 : 25), { picks: true, idPrefix: `vm${mode}` }) : '';
  }, [room, walls, surfaces, outputs, item, mode, at, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!surfaces) return <div className="sh-vmode-none" data-testid="vm-no-model"><p>{t('vm.noSurfaces')}</p></div>;
  if (!room) return <div className="sh-vmode-none" data-testid="vm-pick-room"><p>{t(mode === 'unfolded' ? 'vm.pickRoom' : 'vm.pickWall')}</p></div>;
  if (!walls.length) return <div className="sh-vmode-none" data-testid="vm-no-walls"><p>{t('vm.noWalls')}</p></div>;
  const go = (dir: 1 | -1) => onSelect([room.urn, walls[stepWall(walls.length, at, dir)].urn]);
  return (
    <div className="sh-wallview" data-testid={`vm-pane-${mode}`}>
      {mode === 'unfolded' && (
        // the plan (and its ribbon with the switcher) is hidden while the unfolding fills the pane
        <div className="sh-wallview__bar"><ViewModeSwitch ws={ws} item={item} sel={sel} /><span>{room.name || frag(room.urn)}</span></div>
      )}
      {mode === 'plan-wall' && (
        <div className="sh-wallview__bar">
          <Button size="sm" data-testid="vm-prev" onClick={() => go(-1)}>{t('vm.prev')}</Button>
          <span data-testid="vm-wall">{room.name || frag(room.urn)} · {frag(walls[at].urn).split('.').pop()} ({at + 1}/{walls.length})</span>
          <Button size="sm" data-testid="vm-next" onClick={() => go(1)}>{t('vm.next')}</Button>
        </div>
      )}
      <div className="sh-wallview__draw" role="img" aria-label={t(mode === 'unfolded' ? 'vm.unfolded' : 'vm.plan-wall')} dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
}
