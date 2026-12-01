// 24×24 stroke icon (stroke 1.5) – the icon format of every type manifest.
export function Icon({ d, size = 18, title }: { d: string; size?: number; title?: string }) {
  return (
    <svg aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {title && <title>{title}</title>}<path d={d} />
    </svg>);
}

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
