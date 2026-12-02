// Phone routes (ux-v2 plan S6p, spec §11): the two phone destinations that have no desktop page of their own.
// router.ts imports this table in ONE marked block (same pattern as S5's pages/routes.ts). Pure functions.
//   #/walk       3D walkthrough of the open project (opens its "Massing and roof" part in the phone viewer)
//   #/comments   comments of the open project (honest empty state + Share until a comment model exists)
// What each phone destination covers (navKey) and which pages are desktop-only (phoneScreen) are decided here too, so
// the rules are unit-tested without a DOM.

export type PhoneRoute = { page: 'walk' } | { page: 'comments' };

/** Parse the phone routes from decoded path parts; undefined = not a phone route. */
export function parsePhoneRoute(parts: string[]): { route: PhoneRoute } | undefined {
  if (parts.length !== 1) return undefined;
  if (parts[0] === 'walk') return { route: { page: 'walk' } };
  if (parts[0] === 'comments') return { route: { page: 'comments' } };
  return undefined;
}

/** Canonical hash of a phone route; undefined for any other route. */
export function formatPhoneRoute(r: { page: string }): string | undefined {
  return r.page === 'walk' || r.page === 'comments' ? `#/${r.page}` : undefined;
}

export const RPh = {
  walk: (): PhoneRoute => ({ page: 'walk' }),
  comments: (): PhoneRoute => ({ page: 'comments' }),
};

/** The building model type: its part is the 3D view the walkthrough opens. */
export const MODEL_TYPE = 'myhouse.model';
export const SURVEY_TYPE = 'myhouse.survey';
const bare = (typeId: string) => typeId.replace(/^myhouse\./, '');

/** The four phone destinations (spec §11, E27-F01-S01) – exactly these, in this order. */
export type PhoneNavKey = 'project' | 'measure' | 'walk' | 'comments';
export const PHONE_NAV: PhoneNavKey[] = ['project', 'measure', 'walk', 'comments'];

/** Minimal route shape the phone rules need (structurally compatible with router.ts Route). */
export type RouteLike = { page: string; tab?: string; ws?: string; id?: string };

/** Which destination a route belongs to; `typeOf` gives the type of an opened part (component route). */
export function navKey(route: RouteLike, typeOf: (id: string) => string | undefined): PhoneNavKey | undefined {
  switch (route.page) {
    case 'capture': return 'measure';
    case 'walk': return 'walk';
    case 'comments': return 'comments';
    case 'component': return route.id && bare(typeOf(route.id) ?? '') === bare(MODEL_TYPE) ? 'walk' : 'project';
    case 'home': case 'projects': case 'browse': case 'workspace': return 'project';
    default: return undefined;
  }
}

/** What the phone shows for a route: one of its own screens, the page itself, or "Open on a computer to edit". */
export type PhoneScreen = 'projects' | 'overview' | 'viewer' | 'measure' | 'walk' | 'comments' | 'page' | 'desktop-only';
export function phoneScreen(route: RouteLike): PhoneScreen {
  switch (route.page) {
    case 'home': case 'projects': case 'browse': case 'approvals': return 'projects';
    case 'workspace': return route.tab === 'components' ? 'overview' : 'desktop-only';
    case 'component': return 'viewer';
    case 'capture': return 'measure';
    case 'walk': return 'walk';
    case 'comments': return 'comments';
    case 'help': case 'notfound': return 'page';
    // catalog, settings, data sources, new part, …: editing work for a computer
    default: return 'desktop-only';
  }
}

/** The text key naming what a desktop-only route is for ("The catalog", "Project settings", …). */
export function desktopOnlyWhat(route: RouteLike): string {
  if (route.page === 'workspace') {
    if (route.tab === 'deps' || route.tab === 'connections') return 'ph.what.deps';
    if (route.tab === 'history' || route.tab === 'changes' || route.tab === 'recycle') return 'ph.what.history';
    if (route.tab === 'members') return 'ph.what.people';
    return 'ph.what.projectSettings';
  }
  if (route.page === 'catalog' || route.page === 'library') return 'ph.what.catalog';
  if (route.page === 'create') return 'ph.what.newPart';
  if (route.page === 'settings' || route.page === 'sources') return 'ph.what.settings';
  return 'ph.what.page';
}
