/** Minimal inline icons (stroke = currentColor). */
const base = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const IconDownload = () => (
  <svg {...base} aria-hidden>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </svg>
);

export const IconRefresh = () => (
  <svg {...base} aria-hidden>
    <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
  </svg>
);

export const IconMinus = () => (
  <svg {...base} aria-hidden>
    <path d="M5 12h14" />
  </svg>
);

export const IconPlus = () => (
  <svg {...base} aria-hidden>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconTrash = () => (
  <svg {...base} aria-hidden>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);
