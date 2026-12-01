// Procedural synthetic textures for the screenshot harness (no product photos in the repository).
const cache = new Map<string, string>();
function rnd(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

/** A 512² stone / glaze texture as a data URL, keyed by name ('stone-light', 'stone-dark', 'glaze-green'). */
export function syntheticTexture(path: string): string | null {
  const name = path.replace(/^.*tex-/, '').replace(/\.\w+$/, '');
  if (cache.has(name)) return cache.get(name)!;
  const base: Record<string, [number, number, number]> = { 'stone-light': [228, 223, 214], 'stone-dark': [92, 93, 95], 'glaze-green': [118, 152, 138] };
  const b = base[name]; if (!b) return null;
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!; const r = rnd(name.length * 7919);
  g.fillStyle = `rgb(${b.join(',')})`; g.fillRect(0, 0, 512, 512);
  const img = g.getImageData(0, 0, 512, 512), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * (name.startsWith('stone') ? 18 : 8); d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  if (name.startsWith('stone')) {                                   // veins
    g.globalAlpha = 0.18; g.strokeStyle = name === 'stone-light' ? '#9c968b' : '#c8c8c8'; g.lineWidth = 1.5;
    for (let k = 0; k < 7; k++) { g.beginPath(); let x = r() * 512, y = 0; g.moveTo(x, y); while (y < 512) { x += (r() - 0.5) * 40; y += 20 + r() * 30; g.lineTo(x, y); } g.stroke(); }
  } else {                                                          // glaze: soft vertical gradient
    const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(0,0,0,0.10)'); g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  }
  const url = c.toDataURL('image/png'); cache.set(name, url); return url;
}
