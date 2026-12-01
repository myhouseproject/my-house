// View cube (E16-F01-S04): clickable faces, edges and corners (26 views), drawn as SVG from the camera direction.
// Keyboard users get the same views from the "Widok" menu and keyboard orbit; the cube itself is pointer-only.
import { useState } from 'react';
import type { V3 } from '../scene/geometry';
import { faceLabels, projectCube } from '../scene/viewcube';

export function ViewCube({ dir, locale, onView, onHome, size = 104 }: { dir: V3; locale: 'pl' | 'en'; onView(d: V3): void; onHome(): void; size?: number }) {
  const [hover, setHover] = useState<string | null>(null);
  const cells = projectCube({ dir }, size);
  const labels = faceLabels({ dir }, size);
  const keyOf = (c: V3) => c.join(',');
  return (
    <div className="me-cube" style={{ width: size, height: size + 22 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={locale === 'pl' ? 'Kostka widoków' : 'View cube'}>
        {cells.map((c, i) => {
          const k = keyOf(c.cell), on = hover === k;
          return (
            <polygon key={i} points={c.points.map(p => p.join(',')).join(' ')}
              className={`me-cube__cell is-${c.kind}${on ? ' is-hover' : ''}`}
              onPointerEnter={() => setHover(k)} onPointerLeave={() => setHover(h => (h === k ? null : h))}
              onClick={() => onView(c.dir)}>
              <title>{c.kind === 'face' ? (locale === 'pl' ? 'Widok ściany kostki' : 'Face view') : c.kind === 'edge' ? (locale === 'pl' ? 'Widok krawędzi' : 'Edge view') : (locale === 'pl' ? 'Widok narożnika' : 'Corner view')}</title>
            </polygon>);
        })}
        {labels.map(l => (
          <text key={l.i} x={l.x} y={l.y} className="me-cube__label" textAnchor="middle" dominantBaseline="central" style={{ opacity: Math.min(1, (l.facing - 0.25) * 2.5) }}>{l.label[locale]}</text>
        ))}
      </svg>
      <button type="button" className="me-cube__home" onClick={onHome} title={locale === 'pl' ? 'Widok domyślny (H)' : 'Home view (H)'}>⌂</button>
    </div>);
}
