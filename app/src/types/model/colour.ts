// Paint and finish colours (R2 finishes extension): '#rrggbb', 'RAL 9010', 'NCS S 1050-Y90R' (approximate sRGB),
// or a colour word in a free-text description ('biały z szarym użyleniem' → white). Pure, deterministic.

/** RAL Classic – the colours common in interiors and joinery (approximate sRGB). */
export const RAL: Record<string, string> = {
  '1000': '#cdba88', '1001': '#d0b084', '1013': '#e3d9c6', '1014': '#ddc49a', '1015': '#e6d2b5', '1019': '#9e917a', '3000': '#a72920',
  '3004': '#6d2e2b', '3009': '#6e3b3a', '3012': '#c6846d', '4009': '#a18594', '5000': '#354d73', '5003': '#1f3855', '5011': '#1a2b3c',
  '5014': '#637d96', '5024': '#5d9b9b', '6005': '#0f4336', '6011': '#587f40', '6013': '#7a7951', '6019': '#b9ceac', '6021': '#8a9977',
  '6028': '#2d5546', '7001': '#8c969d', '7004': '#9b9b9b', '7011': '#525a60', '7015': '#51565c', '7016': '#383e42', '7021': '#2f3234',
  '7022': '#4b4d46', '7024': '#474a50', '7030': '#939388', '7032': '#b9b9a8', '7035': '#cbd0cc', '7036': '#9a9697', '7037': '#7a7b7a',
  '7038': '#b0b0a9', '7039': '#6b665e', '7040': '#9da3a6', '7042': '#8f9695', '7044': '#cac4b0', '7047': '#d0d0d0', '8003': '#7e4b26',
  '8011': '#5b3a29', '8014': '#4a3526', '8017': '#44322d', '8019': '#3d3635', '8028': '#4e3b2b', '9001': '#e9e0d2', '9002': '#d7d5cb',
  '9003': '#ecece7', '9004': '#2b2b2c', '9005': '#0e0e10', '9006': '#a1a1a0', '9007': '#878581', '9010': '#f1ece1', '9011': '#27292b',
  '9016': '#f1f0ea', '9017': '#29292a', '9018': '#c8cbc4',
};

const hex2 = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
const rgbHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;

/** NCS 'S 2010-Y30R' → approximate sRGB (blackness s, chromaticness c, hue between two elementary colours). */
export function ncsToHex(code: string): string | null {
  const m = code.toUpperCase().replace(/\s+/g, ' ').match(/(?:NCS\s*)?S?\s*(\d{2})(\d{2})-(N|[YRGB](?:\d{2}[YRGB])?)/);
  if (!m) return null;
  const s = Number(m[1]) / 100, c = Number(m[2]) / 100, w = Math.max(0, 1 - s - c), hue = m[3];
  const E: Record<string, [number, number, number]> = { Y: [255, 211, 0], R: [196, 2, 51], B: [0, 135, 189], G: [0, 159, 107] };
  let col: [number, number, number] = [255, 255, 255];
  if (hue !== 'N') {
    const a = E[hue[0]], b = hue.length > 1 ? E[hue[3]] : a, f = hue.length > 1 ? Number(hue.slice(1, 3)) / 100 : 0;
    col = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  // NCS whites are slightly warm; blackness scales towards a neutral dark
  const white: [number, number, number] = [246, 245, 240], black: [number, number, number] = [26, 26, 26];
  const ch = hue === 'N' ? 0 : c;
  const mix = (k: number) => white[k] * (hue === 'N' ? 1 - s : w) + col[k] * ch + black[k] * s;
  return rgbHex(mix(0), mix(1), mix(2));
}

const WORDS: [RegExp, string][] = [
  [/antracyt|anthracite/i, '#3d3f42'], [/grafit|graphite/i, '#4b4d50'], [/czarn|black/i, '#2a2a2a'], [/ciemnoszar|dark gr/i, '#6b6c6e'],
  [/szar|grey|gray|beton|concrete/i, '#9a9a98'], [/beż|beige|piask|sand|kremow|cream|ecru/i, '#d9ccb4'], [/brąz|brown|orzech|walnut/i, '#7a5a3f'],
  [/drewn|dąb|dab|oak|wood/i, '#b48a5e'], [/ziel|green|oliw|olive|szałw|sage/i, '#7f9c8f'], [/niebiesk|blue|granat|navy/i, '#5d7896'],
  [/terakot|terracotta|ceglast|rust/i, '#b06a4c'], [/róż|pink/i, '#d8b2ad'], [/złot|gold|mosiądz|brass/i, '#b8963e'], [/chrom|chrome|srebr|silver|stal|steel/i, '#c8cacc'],
  [/biał|white|kość|ivory|calacatta|carrara|marmur|marble/i, '#ece9e3'],
];

/** Any colour notation → '#rrggbb' (undefined when nothing is recognised). The first colour named wins. */
export function parseColour(v: unknown): string | undefined {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  const t = v.trim();
  if (/^#[0-9a-f]{6}$/i.test(t)) return t.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(t)) return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`.toLowerCase();
  const ral = t.match(/RAL\s*(\d{4})/i);
  if (ral && RAL[ral[1]]) return RAL[ral[1]];
  if (/NCS|\bS\s*\d{4}-/i.test(t)) { const n = ncsToHex(t); if (n) return n; }
  let best: [number, string] | null = null;
  for (const [re, hex] of WORDS) { const i = t.search(re); if (i >= 0 && (!best || i < best[0])) best = [i, hex]; }
  return best?.[1];
}

/** Sheen / finish words → roughness. */
const SHEEN: [RegExp, number][] = [
  [/polish|poler|lustr|high.?gloss|wysoki połysk/i, 0.08], [/gloss|połysk|polysk|błysz|blysz/i, 0.16], [/lappat|półpoler|polpoler/i, 0.3],
  [/satin|satyn|semi|półmat|polmat|eggshell/i, 0.42], [/struktur|struct|antypo|r11|r12|rough/i, 0.85], [/natur|olej|oil/i, 0.7],
  [/\bmat|matt|matow|głęboki mat|deep/i, 0.8], [/pvd|metal/i, 0.3],
];
export const roughnessOf = (finish: string | undefined, fallback: number) => SHEEN.find(([re]) => re.test(finish ?? ''))?.[1] ?? fallback;
