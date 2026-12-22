// Characterization (Building audit, #363): "Save as a wall type" names the number of walls it changes, and saves the
// type and re-points every wall of the old type in one undo step. Pins what the code does today.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement, type ReactNode } from 'react';

const buttons: { text: string; click(): void }[] = [];
vi.mock('../../../sdk/ui/kit', async original => ({
  ...await original<typeof import('../../../sdk/ui/kit')>(),
  Button: (p: { children?: ReactNode; onClick?: () => void }) => {
    buttons.push({ text: [p.children].flat().join(''), click: () => p.onClick?.() });
    return createElement('button', null, p.children);
  },
}));

import { applyCommand } from '../../../sdk';
import floorplan from '../index';
import { demoComponent } from '../fixtures';
import { solvePlanView } from './fromLegacy';
import { PlanProps, type PlanPropsInput } from './PropsPane';
import { WALL_TYPES } from './presets';

type Cmd = { type: string; payload: Record<string, unknown> };

describe('save a wall\'s build-up as a new wall type (#363)', () => {
  const c = demoComponent(floorplan);
  const sol = solvePlanView(c.parts, { level: 'L0' });
  const wall = sol.walls[0];
  const same = sol.walls.filter(w => w.type.replace(/~$/, '') === wall.type.replace(/~$/, ''));
  const groups: { label: string; cmds: Cmd[] }[] = [];
  buttons.length = 0;
  renderToStaticMarkup(createElement(PlanProps, {
    sol, params: new Map(), selection: [wall.id], locale: 'en', mode: 'basic', units: 'mm', readOnly: false,
    types: WALL_TYPES, heights: [], roomMeta: () => ({ use: '' }), north: { deg: 0 },
    emit: () => undefined, send: () => undefined, select: () => undefined,
    group: (label: string, cmds: Cmd[]) => groups.push({ label, cmds }),
  } as unknown as PlanPropsInput));
  const save = buttons.find(b => b.text.startsWith('Save as a wall type'))!;

  it('the button names how many walls it changes', () => {
    expect(same.length).toBeGreaterThan(1);
    expect(save.text).toBe(`Save as a wall type for all ${same.length} walls of this type`);
  });

  it('one undo step adds the type and moves every wall of the old type to it', () => {
    save.click();
    expect(groups).toHaveLength(1);
    const [add, ...switches] = groups[0].cmds;
    expect(add.type).toBe('floorplan.upsertWallType');
    expect(switches.map(s => [s.type, s.payload.wall])).toEqual(same.map(w => ['floorplan.setWallType', w.id]));
    let parts = c.parts;
    for (const cmd of groups[0].cmds) parts = applyCommand(floorplan, { ...c, parts }, cmd.type, cmd.payload as never);
    const id = (add.payload.type as { id: string }).id;
    const after = solvePlanView(parts, { level: 'L0' });
    expect(after.walls.filter(w => w.type.replace(/~$/, '') === id)).toHaveLength(same.length);
  });
});
