// Test helpers for external/ (no network).
export function createTileFetchCount() {
  let n = 0;
  return { fetch: async (_u: string) => { n++; return new Response('ok', { status: 200, headers: { 'cache-control': 'max-age=600' } }); }, count: () => n };
}
