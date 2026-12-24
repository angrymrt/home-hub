const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** The standby symbol from a TV remote. */
export const PowerIcon = () => (
  <svg viewBox="0 0 24 24" width="38" height="38" aria-hidden="true" {...stroke} strokeWidth={2.4}>
    <path d="M12 3v9" />
    <path d="M7 6.3a8.5 8.5 0 1010 0" />
  </svg>
);

export const CogIcon = () => (
  <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true" {...stroke}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-1.87-.34 1.7 1.7 0 00-1.04 1.56V21a2 2 0 11-4 0v-.09a1.7 1.7 0 00-1.11-1.56 1.7 1.7 0 00-1.87.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.7 1.7 0 00.34-1.87 1.7 1.7 0 00-1.56-1.04H3a2 2 0 110-4h.09a1.7 1.7 0 001.56-1.11 1.7 1.7 0 00-.34-1.87l-.06-.06a2 2 0 112.83-2.83l.06.06a1.7 1.7 0 001.87.34h.08a1.7 1.7 0 001.03-1.56V3a2 2 0 114 0v.09a1.7 1.7 0 001.04 1.56 1.7 1.7 0 001.87-.34l.06-.06a2 2 0 112.83 2.83l-.06.06a1.7 1.7 0 00-.34 1.87v.08a1.7 1.7 0 001.56 1.03H21a2 2 0 110 4h-.09a1.7 1.7 0 00-1.51 1.04z" />
  </svg>
);

export const PencilIcon = () => (
  <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true" {...stroke}>
    <path d="M4 20l1-4L16.5 4.500a2.100 2.100 0 013 3L8 19l-4 1zM14 7l3 3" />
  </svg>
);

export const TrashIcon = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" {...stroke}>
    <path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3" />
  </svg>
);

const solid = (d: string) => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="currentColor">
    <path d={d} />
  </svg>
);

export const PlayIcon = () => solid('M8 5v14l11-7z');
export const PauseIcon = () => solid('M7 5h3.5v14H7zM13.5 5H17v14h-3.5z');
export const PreviousIcon = () => solid('M6 5h2.5v14H6zM19 5v14l-10-7z');
export const NextIcon = () => solid('M15.5 5H18v14h-2.5zM5 5l10 7-10 7z');

export const StarIcon = ({ filled }: { filled: boolean }) => (
  <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" {...stroke} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 3l2.7 5.6 6.1.8-4.500 4.300 1.100 6.100L12 16.900l-5.400 2.900 1.100-6.100-4.500-4.300 6.100-.800z" />
  </svg>
);

export const MoonIcon = () => (
  <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true" {...stroke}>
    <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.500 10.500z" />
  </svg>
);
