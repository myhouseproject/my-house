// Display labels of survey methods, quantities and datums – editor only, kept out of model.ts (boot chunk).
import type { Method, Quantity } from './model';

export const METHOD_LABEL: Record<Method, { pl: string; en: string }> = {
  laser: { pl: 'dalmierz', en: 'laser' },
  tape: { pl: 'taśma', en: 'tape' },
  drawing: { pl: 'z rysunku', en: 'from drawing' },
  lidar: { pl: 'LiDAR', en: 'LiDAR' },
};

export const QUANTITY_LABEL: Record<Quantity, { pl: string; en: string }> = {
  length: { pl: 'długość', en: 'length' },
  thickness: { pl: 'grubość', en: 'thickness' },
  width: { pl: 'szerokość', en: 'width' },
  offset: { pl: 'od narożnika', en: 'from corner' },
  sill: { pl: 'parapet', en: 'sill' },
  head: { pl: 'nadproże', en: 'head' },
  height: { pl: 'wysokość w świetle', en: 'clear height' },
  diagonal: { pl: 'przekątna', en: 'diagonal' },
  other: { pl: 'inny', en: 'other' },
};

export const DATUM_LABEL: Record<string, { pl: string; en: string }> = {
  finished: { pl: 'na gotowo', en: 'finished' },
  core: { pl: 'surowy (rdzeń)', en: 'core' },
  centerline: { pl: 'oś', en: 'centreline' },
  floor: { pl: 'od posadzki', en: 'from floor' },
  world: { pl: 'globalnie', en: 'world' },
};
