// Ícones em SVG (traço arredondado, herdam a cor do texto).

const svg = (body, { fill = false, size = 24 } = {}) =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const HEART = 'M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.500 2.7c0 5.600-7.500 10.200-7.500 10.200z';

export const icon = {
  calendar: (s) => svg('<rect x="3.5" y="5" width="17" height="15.500" rx="4"/><path d="M8 3v4M16 3v4M3.5 10.500h17"/><path d="M12 17.200s-2.600-1.500-2.600-3.300a1.400 1.400 0 0 1 2.600-.7 1.400 1.400 0 0 1 2.600.7c0 1.800-2.600 3.300-2.600 3.300z" fill="currentColor" stroke="none"/>', { size: s }),
  heart: (s) => svg(`<path d="${HEART}"/>`, { size: s }),
  heartFill: (s) => svg(`<path d="${HEART}"/>`, { size: s, fill: true }),
  bulb: (s) => svg('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.800 10.700c.6.5.8 1.100.8 1.800h6c0-.7.2-1.300.8-1.800A6 6 0 0 0 12 3z"/>', { size: s }),
  gear: (s) => svg('<circle cx="12" cy="12" r="3"/><path d="M12 3v2.200M12 18.800V21M3 12h2.200M18.800 12H21M5.600 5.600l1.600 1.600M16.800 16.800l1.600 1.600M5.600 18.400l1.600-1.600M16.800 7.200l1.600-1.600"/>', { size: s }),
  back: (s) => svg('<path d="M15 5l-7 7 7 7"/>', { size: s }),
  chev: (s) => svg('<path d="M9 5l7 7-7 7"/>', { size: s }),
  play: (s) => svg('<path d="M8 5.500v13a1 1 0 0 0 1.500.9l10.500-6.500a1 1 0 0 0 0-1.800L9.500 4.600A1 1 0 0 0 8 5.500z"/>', { size: s, fill: true }),
  pause: (s) => svg('<rect x="6" y="5" width="4.500" height="14" rx="1.500"/><rect x="13.500" y="5" width="4.500" height="14" rx="1.500"/>', { size: s, fill: true }),
  next: (s) => svg('<path d="M5 5.500v13a.8.8 0 0 0 1.300.6L15 12 6.300 4.900A.8.800 0 0 0 5 5.500z" fill="currentColor"/><path d="M18.500 5v14"/>', { size: s }),
  prev: (s) => svg('<path d="M19 5.500v13a.8.8 0 0 1-1.300.6L9 12l8.700-7.100a.8.800 0 0 1 1.300.6z" fill="currentColor"/><path d="M5.500 5v14"/>', { size: s }),
  close: (s) => svg('<path d="M6 6l12 12M18 6L6 18"/>', { size: s }),
  clock: (s) => svg('<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4l2.500 2M9.500 2.800h5"/>', { size: s }),
  pencil: (s) => svg('<path d="M4 20l1-4.500L16.500 4a2.100 2.100 0 0 1 3 3L8 18.500 4 20z"/><path d="M14.500 6l3 3"/>', { size: s }),
  trash: (s) => svg('<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l.8 12a1.500 1.500 0 0 0 1.500 1.400h6.400a1.500 1.500 0 0 0 1.500-1.400l.8-12M10 11v5.500M14 11v5.500"/>', { size: s }),
  up: (s) => svg('<path d="M6 14l6-6 6 6"/>', { size: s }),
  down: (s) => svg('<path d="M6 10l6 6 6-6"/>', { size: s }),
  plus: (s) => svg('<path d="M12 5v14M5 12h14"/>', { size: s }),
  check: (s) => svg('<path d="M5 12.500l4.500 4.500L19 7.500"/>', { size: s }),
  video: (s) => svg('<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10.500l5-3v9l-5-3"/>', { size: s }),
  sound: (s) => svg('<path d="M4 10v4h3.500l4.500 4V6l-4.500 4H4z"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>', { size: s }),
  voice: (s) => svg('<path d="M5 6.500h14a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2h-6l-4.500 3.500V17H5a2 2 0 0 1-2-2V8.500a2 2 0 0 1 2-2z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>', { size: s }),
  cloud: (s) => svg('<path d="M7 18.500a4.500 4.500 0 0 1-.6-8.960 6 6 0 0 1 11.500 1.300A3.900 3.900 0 0 1 17.500 18.500H7z"/>', { size: s }),
  cloudOk: (s) => svg('<path d="M7 18.500a4.500 4.500 0 0 1-.6-8.960 6 6 0 0 1 11.500 1.300A3.900 3.900 0 0 1 17.500 18.500H7z"/><path d="M9.300 13.200l2 2 3.600-3.700"/>', { size: s }),
  cloudOff: (s) => svg('<path d="M7 18.500a4.500 4.500 0 0 1-.6-8.960 6 6 0 0 1 11.500 1.300A3.900 3.900 0 0 1 17.500 18.500H7z"/><path d="M4 4l16 17"/>', { size: s }),
  run: (s) => svg('<circle cx="14.500" cy="4.500" r="1.800" fill="currentColor" stroke="none"/><path d="M8 9.500l3.500-2 3 1.500 1.500 3 3 1M11.500 7.500L10 13l3.500 2.500L13 20.500M10 13l-2 4-3.500.5"/>', { size: s }),
  dumbbell: (s) => svg('<path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10"/>', { size: s }),
  sparkle: (s) => svg('<path d="M12 4l1.700 4.800L18.500 10.500l-4.800 1.700L12 17l-1.700-4.800L5.500 10.500l4.800-1.700L12 4zM18.500 16l.7 1.800 1.800.7-1.800.7-.7 1.800-.7-1.800-1.800-.7 1.800-.7.7-1.800z" fill="currentColor" stroke="none"/>', { size: s }),
  flag: (s) => svg('<path d="M6 21V4M6 5h11l-2 3.500L17 12H6"/>', { size: s }),
};
