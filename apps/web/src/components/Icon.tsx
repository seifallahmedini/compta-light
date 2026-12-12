/** Minimal 20px stroke icons (1.6 stroke), inheriting currentColor. Decorative unless labelled. */
const PATHS = {
  home: 'M3.5 9 10 3.5 16.5 9v7.5h-4.5v-5h-4v5H3.5z',
  chevronDown: 'm5.5 8 4.5 4.5L14.5 8',
  logout: 'M8 4H4.5v12H8M12.5 6.5 16 10l-3.5 3.5M16 10H8',
  eye: 'M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10ZM10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  eyeOff:
    'M3 3l14 14M8.2 5a8.6 8.6 0 0 1 1.8-.2c5 0 8 5.2 8 5.2a14 14 0 0 1-2.4 3M5.4 6.6C3.2 8 2 10 2 10s3 5.2 8 5.2a8 8 0 0 0 3.4-.7M8.3 8.3a2.4 2.4 0 0 0 3.4 3.4',
  calendar: 'M4 5.5h12v11H4zM4 8.5h12M7 3.5v3M13 3.5v3',
  check: 'm5 10.5 3.2 3L15 6.5',
  alert: 'M10 3.5 17.5 16.5h-15zM10 8.5v3.5M10 14.2v.1',
  building: 'M4.5 16.5V4h7v12.5M11.5 8h4v8.5M2.5 16.5h15M7 7h2M7 10h2M7 13h2',
  book: 'M4 4.5A1.5 1.5 0 0 1 5.5 3H16v12H5.5A1.5 1.5 0 0 0 4 16.5zM4 16.5A1.5 1.5 0 0 0 5.5 18H16v-3M7 7h6M7 10h4',
  search: 'M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM17 17l-3.5-3.5',
  plus: 'M10 4v12M4 10h12',
  archive: 'M3.5 4.5h13v3h-13zM4.5 7.5v8h11v-8M8 10.5h4',
  restore: 'M4 10a6 6 0 1 0 2-4.5M4 4v3.5h3.5',
  x: 'M5 5l10 10M15 5 5 15',
  chevronRight: 'm8 5.5 4.5 4.5L8 14.5',
  command:
    'M7 5.5a1.5 1.5 0 1 0-1.5 1.5H7zm0 0v9m6-9a1.5 1.5 0 1 1 1.5 1.5H13zm0 0v9M7 7h6M7 13h6m-6 0v1.5A1.5 1.5 0 1 1 5.5 13zm6 0v1.5a1.5 1.5 0 1 0 1.5-1.5z',
  moon: 'M15.5 12.5A6.5 6.5 0 0 1 7.5 4.5a6.5 6.5 0 1 0 8 8Z',
  scale: 'M10 3.5v13M5 16.5h10M4 6.5h12M4 6.5 2 11a2 2 0 0 0 4 0zM16 6.5 14 11a2 2 0 0 0 4 0z',
  ledger: 'M4 3.5h12v13H4zM4 7.5h12M8 3.5v13M10.5 10.5h3.5M10.5 13h3.5',
  list: 'M7.5 5.5h9M7.5 10h9M7.5 14.5h9M3.5 5.5h.1M3.5 10h.1M3.5 14.5h.1',
  download: 'M10 3.5v9M6 9l4 4 4-4M4 16.5h12',
  users:
    'M7.5 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2.5 16.5a5 5 0 0 1 10 0M13 4a3 3 0 0 1 0 5.5M14.5 12a5 5 0 0 1 3 4.5',
  bank: 'M2.5 7.5 10 3.5l7.5 4M3.5 7.5h13M4.5 9.5v5M8 9.5v5M12 9.5v5M15.5 9.5v5M2.5 16.5h15',
  pen: 'M12.5 4.5l3 3L7 16H4v-3zM11 6l3 3',
  sun: 'M10 13.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1',
  history: 'M3.5 10a6.5 6.5 0 1 0 2-4.7M3.5 3.5v3.5H7M10 6.5V10l2.5 1.5',
  key: 'M7 13a3.5 3.5 0 1 1 3.2-2.1L16.5 4.6M13.5 7.6l1.8 1.8M15.3 5.8l1.8 1.8',
  link: 'M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9',
  lock: 'M5.5 9h9v7.5h-9zM7.5 9V6.5a2.5 2.5 0 0 1 5 0V9M10 12v2',
  unlock: 'M5.5 9h9v7.5h-9zM7.5 9V6.5a2.5 2.5 0 0 1 4.8-1M10 12v2',
  copy: 'M7.5 7.5h8v9h-8zM4.5 12.5v-9h8',
  arrowLeft: 'M16 10H4M9 5l-5 5 5 5',
  expand: 'M11.5 3.5h5v5M16.5 3.5 11 9M8.5 16.5h-5v-5M3.5 16.5 9 11',
  receipt:
    'M5 3.5h10v13l-2-1.3-1.7 1.3L10 15.2l-1.3 1.3L7 15.2l-2 1.3zM7.5 7h5M7.5 10h5M7.5 12.5h3',
  inbox: 'M3.5 11.5 5.5 4h9l2 7.5v5h-13zM3.5 11.5h4l1 2h3l1-2h4',
  percent:
    'M5 15 15 5M6.5 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM13.5 15a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  upload: 'M10 13.5v-9M6 8.5l4-4 4 4M4 16.5h12',
  camera: 'M3 6.5h3l1.5-2h5L14 6.5h3v9.5H3zM10 13.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  paperclip:
    'm14.5 9.5-5 5a3 3 0 0 1-4.2-4.2l5.6-5.6a2 2 0 0 1 2.8 2.8l-5.5 5.5a1 1 0 0 1-1.4-1.4l4.8-4.8',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 20,
  label,
}: {
  name: IconName;
  size?: number;
  label?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="icon"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
