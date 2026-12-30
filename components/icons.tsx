import type { SVGProps } from 'react';

/** One drawn set: 20px grid, 1.5 stroke, round joins. */
const base = (props: SVGProps<SVGSVGElement>) => ({
  width: 20,
  height: 20,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
  ...props,
});

export const IconPlay = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M6.5 4.5v11l9-5.5z" /></svg>
);
export const IconStop = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><rect x="5" y="5" width="10" height="10" rx="1" /></svg>
);
export const IconSend = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M3.5 10h12M11 5l5 5-5 5" /></svg>
);
export const IconMic = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><rect x="7.5" y="2.75" width="5" height="9.5" rx="2.5" /><path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" /></svg>
);
export const IconTalk = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M3 8v4M6.5 5.5v9M10 3v14M13.5 5.5v9M17 8v4" /></svg>
);
export const IconSun = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><circle cx="10" cy="10" r="3.25" /><path d="M10 2.5v1.5M10 16v1.5M2.5 10H4M16 10h1.5M4.7 4.7l1 1M14.3 14.3l1 1M4.7 15.3l1-1M14.3 5.7l1-1" /></svg>
);
export const IconMoon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M15.5 12.2A6 6 0 0 1 7.8 4.5a6 6 0 1 0 7.7 7.7z" /></svg>
);
export const IconClose = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M5 5l10 10M15 5 5 15" /></svg>
);
export const IconPlus = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M10 4.5v11M4.5 10h11" /></svg>
);
export const IconCheck = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M4.5 10.5l3.5 3.5 7.5-8" /></svg>
);
export const IconPrev = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M12.5 5l-5 5 5 5" /></svg>
);
export const IconNext = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M7.5 5l5 5-5 5" /></svg>
);
export const IconNeck = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M2.5 6.5h15M2.5 10h15M2.5 13.5h15M6 5v10M10 5v10M14 5v10" /></svg>
);
export const IconCoach = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M4 4.5h12v8H9l-3.5 3v-3H4z" /></svg>
);
export const IconWave = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M2.5 10h2M6 7v6M9 4.5v11M12 7v6M15 8.5v3M17.5 10h0" /></svg>
);
export const IconTune = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M7 2.5v6a3 3 0 0 0 6 0v-6M10 11.5v6" /></svg>
);
export const IconCalendar = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><rect x="3.5" y="4.5" width="13" height="12" rx="1.5" /><path d="M3.5 8.5h13M7 3v3M13 3v3" /></svg>
);
export const IconSettings = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M3.5 6h8M14.5 6h2M3.5 14h2M8.5 14h8" /><circle cx="13" cy="6" r="1.75" /><circle cx="7" cy="14" r="1.75" /></svg>
);
export const IconSpeaker = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M3.5 8v4h3l4 3.5v-11l-4 3.5zM13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.5 6.5 0 0 1 0 9" /></svg>
);
export const IconReset = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M4.5 10a5.5 5.5 0 1 0 1.6-3.9M4.5 3.5v3h3" /></svg>
);
export const IconImage = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><rect x="3" y="4" width="14" height="12" rx="2" /><circle cx="7.5" cy="8.5" r="1.25" /><path d="m4 15 4.5-4.5 3 3 2-2L17 15" /></svg>
);
export const IconTrash = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M3.75 5.5h12.5M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.5 5.5l.75 10.25a1.25 1.25 0 0 0 1.25 1.25h5a1.25 1.25 0 0 0 1.25-1.25L14.5 5.5M8.5 8.75v5M11.5 8.75v5" /></svg>
);
export const IconKeys = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><rect x="2.5" y="4.5" width="15" height="11" rx="1.5" /><path d="M6.25 4.5v11M10 4.5v11M13.75 4.5v11" /><path d="M5 4.5v6h2.5v-6M12.5 4.5v6H15v-6" fill="currentColor" stroke="none" /></svg>
);
export const IconMetronome = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M7.5 3h5l3 14h-11zM5.4 13h9.2" /><path d="M10 13 14.5 5" /></svg>
);
export const IconLink = (p: SVGProps<SVGSVGElement>) => (
  <svg {...base(p)}><path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1" /></svg>
);
