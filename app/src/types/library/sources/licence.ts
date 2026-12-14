// Catalogue sources (ProductRef 1.3): the six ways an entry gets into the Library, and what each entry's licence lets
// the app do with its files. Editor-only (never in the boot chunk).
//   store  the entry's files (pictures, textures, 3D models, sheets) may be copied into the project;
//   share  they may leave the project: catalogue export, a shared catalogue, a share link.
// The facts about a product (name, sizes, price, the page link) are always kept and shared; the licence only governs
// files. When it forbids storing, a picture stays a remote link (`source.image`) that is shown but never copied.
import type { ExportParts, Parts } from '../../../sdk';
import { readPart } from '../../../sdk';
import { LIBRARY, type LibraryPart, type Product } from '../model';

export type Channel = NonNullable<NonNullable<Product['source']>['channel']>;
export type Licence = NonNullable<NonNullable<Product['source']>['licence']>;

export const CHANNEL_LABEL: Record<Channel, string> = {
  generic: 'Generic shape', open: 'Open library', link: 'Product link', bim: 'BIM portal', upload: 'Your file', drawn: 'Your own design',
};

export const LICENCES = {
  own: { id: 'own', name: 'my-house generic library', store: true, share: true },
  user: { id: 'user', name: 'Your own work', store: true, share: true },
  cc0: { id: 'CC0-1.0', name: 'CC0 1.0 (public domain)', url: 'https://creativecommons.org/publicdomain/zero/1.0/', store: true, share: true },
  /** A shop or producer page: facts and the link are kept, the photos are not copied (they belong to the shop). */
  shop: { id: 'shop-page', name: 'Shop or producer page – photos stay on the page', store: false, share: false },
  /** BIM portal downloads: free for use in your own projects, no redistribution (BIMobject, bimstore and similar). */
  bim: { id: 'bim-portal', name: 'BIM portal – use in your own project, do not redistribute', store: true, share: false },
  /** A file the user brought without saying where it comes from: kept in the project, not shared until confirmed. */
  file: { id: 'unknown', name: 'Licence not stated – kept in this project only', store: true, share: false },
} satisfies Record<string, Licence>;

/** The licence that applies to a product: recorded, or the default of its channel; hand-made and basic-catalogue
 *  entries are the user's own. */
export function licenceOf(p: Pick<Product, 'source'>): Licence {
  const s = p.source;
  if (s?.licence) return s.licence;
  switch (s?.channel) {
    case 'generic': return LICENCES.own;
    case 'open': return LICENCES.cc0;
    case 'link': return LICENCES.shop;
    case 'bim': return LICENCES.bim;
    case 'upload': return LICENCES.file;
    default: return LICENCES.user;
  }
}

/** Files of a product (asset blobs, texture, 3D model and its levels of detail). */
export function filesOf(p: Product): string[] {
  return [...p.assets.map(a => a.blob), ...(p.texture ? [p.texture.blob] : []), ...(p.geometry ? [p.geometry.blob, ...(p.geometry.lods ?? []).flatMap(l => (l.blob ? [l.blob] : []))] : [])];
}

/** A product as it may leave the project (export, shared catalogue): files whose licence forbids sharing are left
 *  out, the facts and the link stay. Returns the product unchanged when nothing has to go. */
export function shareable(p: Product): { product: Product; withheld: number } {
  const lic = licenceOf(p);
  if (lic.share) return { product: p, withheld: 0 };
  const withheld = filesOf(p).length;
  if (!withheld) return { product: p, withheld: 0 };
  const { texture: _t, geometry: _g, ...rest } = p;
  return { product: { ...rest, assets: [] }, withheld };
}

/** The Catalog's parts as they leave the project in a full workspace export (ComponentTypePlugin.forExport,
 *  LIB-SRC-007): every product through `shareable`; null when nothing has to go. */
export function forExport(parts: Readonly<Parts>): ExportParts | null {
  const lib = readPart<LibraryPart>(parts, LIBRARY);
  if (!lib?.products) return null;
  let withheld = 0;
  const products = lib.products.map(p => { const r = shareable(p); withheld += r.withheld; return r.product; });
  return withheld ? { parts: { ...parts, [LIBRARY]: { ...lib, products } as never }, withheld } : null;
}

/** One line for Properties: where the entry came from and what its licence allows. */
export function licenceLine(p: Product): string {
  const lic = licenceOf(p);
  const rights = lic.store ? (lic.share ? 'files kept and shared' : 'files kept in this project, not shared') : 'files not copied, shown from the page';
  return `Licence: ${lic.name ?? lic.id} (${rights}).${lic.attribution ? ` Credit: ${lic.attribution}.` : ''}`;
}
