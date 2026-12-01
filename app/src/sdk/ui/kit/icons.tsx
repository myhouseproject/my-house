// Line icons (1.5 px stroke on a 24 grid) and the port glyph shapes for data types. One Icon for the shell and the
// editors (merges the former ds/icons.tsx and sdk/ui/Icon.tsx, ux-v2 plan S1a): decorative by default, a `title`
// makes it an image with an accessible name.
import type { CSSProperties } from 'react';
import type { Glyph } from './tokens';

export interface IconProps { d: string; size?: number; title?: string; style?: CSSProperties; className?: string }
export function Icon({ d, size = 20, title, style, className }: IconProps) {
  return (
    <svg aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={style} className={className}>{title && <title>{title}</title>}<path d={d} /></svg>
  );
}

/** Icons of the type manifests (formerly sdk/ui/Icon.tsx ICONS; kept as is – manifests reference them). */
export const ICONS = {
  create: 'M12 5v14M5 12h14',
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 16v4h16v-4',
  close: 'M6 6l12 12M18 6 6 18',
  pin: 'M12 21s-6-5.6-6-11a6 6 0 1 1 12 0c0 5.4-6 11-6 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  download: 'M12 4v12m0 0-4-4m4 4 4-4M4 20h16',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  check: 'M5 12l5 5L20 7',
};

export const I = {
  home: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  create: 'M12 5v14M5 12h14',
  browse: 'M3 6h7l2 2h9v11H3z',
  workspaces: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  library: 'M5 4h4v16H5zM11 4h4v16h-4zM17 5l3 1-3 14-3-1z',
  approvals: 'M4 12l5 5L20 6',
  assistant: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l2-1-2-4-2 1-2-1V5h-4v2l-2 1-2-1-2 4 2 1v2l-2 1 2 4 2-1 2 1v2h4v-2l2-1 2 1 2-4-2-1z',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  close: 'M6 6l12 12M18 6 6 18',
  chevronDown: 'm6 9 6 6 6-6',
  chevronRight: 'm9 6 6 6-6 6',
  chevronLeft: 'm15 6-6 6 6 6',
  folder: 'M3 6h7l2 2h9v11H3z',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  pin: 'M15 4l5 5-3 1-4 4 1 5-2 1-3-4-5 5M9 15l-4-4 1-2 5 1 4-4 1-3',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  connections: 'M3 9h5v6H3zM16 4h5v6h-5zM16 14h5v6h-5zM8 12h4m0 0V7h4m-4 5v5h4',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 16v4h16v-4',
  download: 'M12 4v12m0 0-4-4m4 4 4-4M4 16v4h16v-4',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  members: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7M22 21v-1a6 6 0 0 0-4-5.6',
  variants: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  problems: 'M12 3 2 20h20zM12 10v4M12 17h.01',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  zoomIn: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M11 8v6M8 11h6',
  zoomOut: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11h6',
  layout: 'M4 5h5v4H4zM15 5h5v4h-5zM4 15h5v4H4zM15 15h5v4h-5zM9 7h6M9 17h6M6.5 9v6',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.7L20 8M20 3v5h-5',
  open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  move: 'M3 6h7l2 2h9v11H3zM10 14h6m-2-2 2 2-2 2',
  restore: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  capture: 'M12 8v8M8 12h8M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  unplug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4M3 3l18 18',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7h.01',
  check: 'M4 12l5 5L20 6',
  logo: 'M3 11 12 4l9 7v9H3zM9 20v-6h6v6',
};

/** Port glyph: a 12 px shape encoding the data type; fill encodes state. */
export type PortFill = 'filled' | 'hollow' | 'ring' | 'error';
export function PortGlyph({ glyph, color, fill = 'filled', size = 12, title }: { glyph: Glyph; color: string; fill?: PortFill; size?: number; title?: string }) {
  const filled = fill === 'filled';
  const stroke = fill === 'error' ? '#9B1C1C' : color;
  const common = { fill: filled ? color : '#FFFFFF', stroke, strokeWidth: fill === 'ring' ? 2.6 : 1.6, strokeLinejoin: 'round' as const };
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} className="ds-glyph">
      {title && <title>{title}</title>}
      {glyphShape(glyph, common)}
      {fill === 'ring' && <circle cx="6" cy="6" r="1.2" fill={stroke} />}
      {fill === 'error' && <path d="M3.5 3.5l5 5M8.5 3.5l-5 5" stroke="#9B1C1C" strokeWidth="1.6" />}
    </svg>
  );
}

function glyphShape(g: Glyph, p: Record<string, unknown>) {
  switch (g) {
    case 'circle': return <circle cx="6" cy="6" r="4.6" {...p} />;
    case 'bar': return <rect x="1" y="3.4" width="10" height="5.2" rx="2.6" {...p} />;
    case 'page': return <path d="M2 1.4h5.4L10 4v6.6H2z" {...p} />;
    case 'square': return <rect x="1.6" y="1.6" width="8.8" height="8.8" rx="1" {...p} />;
    case 'house': return <path d="M6 1.2 10.6 5v5.6H1.4V5z" {...p} />;
    case 'diamond': return <path d="M6 .8 11.2 6 6 11.2.8 6z" {...p} />;
    case 'star': return <path d="M6 .8l1.6 3.6 3.6 1.6-3.6 1.6L6 11.2 4.4 7.6.8 6l3.6-1.6z" {...p} />;
    case 'triangle': return <path d="M6 1.2 11 10.4H1z" {...p} />;
    case 'triangle-down': return <path d="M1 1.6h10L6 10.8z" {...p} />;
    case 'hexagon': return <path d="M3.2 1.2h5.6L11.4 6 8.8 10.8H3.2L.6 6z" {...p} />;
    case 'cross': return <path d="M4.2 1h3.6v3.2H11v3.6H7.8V11H4.2V7.8H1V4.2h3.2z" {...p} />;
    default: return <circle cx="6" cy="6" r="3.4" {...p} />;
  }
}
