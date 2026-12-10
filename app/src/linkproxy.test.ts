// The link reader Worker (worker/link-proxy): address checks and origin rules, with a mocked upstream fetch.
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { blockedHost, checkTarget } from '../../worker/link-proxy/src/index';

const env = { ALLOWED_ORIGINS: 'https://app.example' };
const call = (path: string, origin = 'https://app.example') => worker.fetch(new Request(`https://reader.example${path}`, { headers: { origin } }), env);
afterEach(() => vi.unstubAllGlobals());

describe('link reader worker', () => {
  it('refuses local, private and odd addresses', () => {
    for (const h of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.169.254', '[::1]', 'intranet', 'nas.local']) expect(blockedHost(h), h).toBe(true);
    expect(blockedHost('www.shop.example')).toBe(false);
    expect(typeof checkTarget('ftp://x.example/a')).toBe('string');
    expect(typeof checkTarget('https://x.example:8080/a')).toBe('string');
    expect(typeof checkTarget('https://u:p@x.example/a')).toBe('string');
    expect(checkTarget('https://x.example/a#b')).toBeInstanceOf(URL);
  });
  it('serves a page to an allowed origin only, refuses redirects into the local network', async () => {
    const up = vi.fn(async (u: string) => (u.includes('redir')
      ? new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } })
      : new Response('<title>Sofa</title>', { headers: { 'content-type': 'text/html' } })));
    vi.stubGlobal('fetch', up);
    const ok = await call('/page?url=' + encodeURIComponent('https://shop.example/sofa'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://app.example');
    expect(await ok.text()).toContain('Sofa');
    expect((await call('/page?url=https%3A%2F%2Fshop.example%2Fa', 'https://evil.example')).status).toBe(403);
    expect((await call('/page?url=' + encodeURIComponent('https://shop.example/redir'))).status).toBe(403);
    expect((await call('/page?url=' + encodeURIComponent('http://10.0.0.1/'))).status).toBe(403);
  });
});
