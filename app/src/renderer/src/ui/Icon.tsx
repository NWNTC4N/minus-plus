// Çizgi ikonlar (Lucide tarzı, 24px ızgara). Emoji yerine kullanılır; renklerini yazıdan alırlar.
const PATHS = {
  timer: <><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5" /><path d="M10 2h4" /><path d="m19 6 1.5-1.5" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M18.5 14.5A6.5 6.5 0 0 1 21.5 20" /></>,
  camera: <><rect x="2.5" y="6.5" width="14" height="11" rx="2.5" /><path d="m16.5 10.5 5-3v9l-5-3" /></>,
  sliders: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  play: <path d="M7 4.5v15l12-7.5z" />,
  pause: <><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></>,
  stop: <rect x="5.5" y="5.5" width="13" height="13" rx="2" />,
  copy: <><rect x="8.5" y="8.5" width="12" height="12" rx="2" /><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3" /></>,
  volume: <><path d="M11 5 6 9H2.5v6H6l5 4V5z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  logout: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="m10 16-4-4 4-4" /><path d="M6 12h10" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m3.5 6.5 8.5 6.5 8.5-6.5" /></>,
  mic: <><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><path d="M12 18v3.5" /></>,
  micOff: <><path d="M15 9.5V5.5a3 3 0 0 0-5.7-1.3" /><path d="M9 9v2.5a3 3 0 0 0 4.9 2.3" /><path d="M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8" /><path d="M12 18v3.5" /><path d="m3 3 18 18" /></>,
  cameraOff: <><path d="M10.5 6.5h4a2 2 0 0 1 2 2v3l5-3v9l-2.2-1.3" /><path d="M16.5 16.5a2 2 0 0 1-2 1H5a2.5 2.5 0 0 1-2.5-2.5V9A2.5 2.5 0 0 1 5 6.5" /><path d="m3 3 18 18" /></>,
  screen: <><rect x="2.5" y="4" width="19" height="13" rx="2" /><path d="M8 21h8M12 17v4" /><path d="m9.5 10.5 2.5-2.5 2.5 2.5M12 8v5" /></>,
  pip: <><rect x="2.5" y="4.5" width="19" height="15" rx="2" /><rect x="12" y="12" width="7" height="5" rx="1" /></>,
  phoneOff: <><path d="M3 15.5c5-4.7 13-4.7 18 0l-2.3 2.6-3.6-1.4-.4-2.6a10 10 0 0 0-5.4 0l-.4 2.6-3.6 1.4z" /></>
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  )
}
