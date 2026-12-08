// Furniture category labels – editor only, kept out of model.ts (boot chunk).
import type { Category } from './model';

export const CATEGORY_LABEL: Record<Category, { pl: string; en: string }> = {
  sanitary: { pl: 'Sanitariaty', en: 'Sanitary' }, kitchen: { pl: 'Kuchnia', en: 'Kitchen' }, storage: { pl: 'Szafy i zabudowy', en: 'Storage' },
  bed: { pl: 'Łóżka', en: 'Beds' }, seating: { pl: 'Siedziska', en: 'Seating' }, table: { pl: 'Stoły i biurka', en: 'Tables' },
  appliance: { pl: 'AGD i RTV', en: 'Appliances' }, decor: { pl: 'Dekoracje', en: 'Decor' }, other: { pl: 'Inne', en: 'Other' },
};
