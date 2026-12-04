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

export const IconEye = () => (
  <svg {...base} aria-hidden>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const IconEyeOff = () => (
  <svg {...base} aria-hidden>
    <path d="M3 3l18 18M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </svg>
);

export const IconUp = () => (
  <svg {...base} aria-hidden>
    <path d="M6 15l6-6 6 6" />
  </svg>
);

export const IconDown = () => (
  <svg {...base} aria-hidden>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

export const IconGrip = () => (
  <svg {...base} aria-hidden>
    <circle cx="9" cy="6" r="1" />
    <circle cx="15" cy="6" r="1" />
    <circle cx="9" cy="12" r="1" />
    <circle cx="15" cy="12" r="1" />
    <circle cx="9" cy="18" r="1" />
    <circle cx="15" cy="18" r="1" />
  </svg>
);
