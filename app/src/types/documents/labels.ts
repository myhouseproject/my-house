// Document kind labels – editor only, kept out of model.ts (boot chunk).
import type { Kind } from './model';

export const KIND_LABEL: Record<Kind, { pl: string; en: string }> = {
  drawing: { pl: 'Rysunek / projekt', en: 'Drawing' }, photo: { pl: 'Zdjęcie', en: 'Photo' }, scan: { pl: 'Skan / szkic', en: 'Scan' },
  offer: { pl: 'Oferta / wycena', en: 'Quote' }, 'price-list': { pl: 'Cennik', en: 'Price list' }, invoice: { pl: 'Faktura / zamówienie', en: 'Invoice' },
  datasheet: { pl: 'Karta techniczna', en: 'Datasheet' }, model: { pl: 'Model 3D', en: '3D model' }, other: { pl: 'Inny', en: 'Other' },
};
