import type { Parts } from '../../sdk';
import { readPart } from '../../sdk';
import { LEVELS, OPENINGS, ROOMS, WALLS, type LevelsPart, type OpeningsPart, type PlanData, type RoomsPart, type WallsPart } from './model';

/** The active level: settings.level if it names one, else the first. */
export function planData(parts: Readonly<Parts>, settings: Record<string, unknown> = {}): PlanData {
  const levels = readPart<LevelsPart>(parts, LEVELS).levels;
  const level = levels.find(l => l.id === settings.level) ?? levels[0];
  const w = readPart<WallsPart>(parts, WALLS);
  return { level, walls: w.walls, frozen: w.frozen_walls, openings: readPart<OpeningsPart>(parts, OPENINGS).openings, rooms: readPart<RoomsPart>(parts, ROOMS).rooms };
}
