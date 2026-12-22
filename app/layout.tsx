import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono, Newsreader, Noto_Music } from 'next/font/google';
import './globals.css';

const sans = Geist({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-mono', display: 'swap' });
// Accidentals (♭ ♯ 𝄪 𝄫) come from Noto Music: the text faces do not carry them.
const music = Noto_Music({ subsets: ['music'], weight: '400', variable: '--font-music', display: 'swap' });
const serif = Newsreader({ subsets: ['latin'], variable: '--font-serif', display: 'swap', axes: ['opsz'], style: ['normal', 'italic'] });

export const metadata: Metadata = {
  title: 'Fretboard — chords, scales and keys on guitar, bass, ukulele, strings and piano',
  description:
    'See any chord, scale or key on the neck, hear it, find playable fingerings, tune up, name the chord you are strumming, and ask a coach that can put the answer on the fretboard.',
  applicationName: 'Fretboard',
  icons: { icon: '/icon.svg', apple: '/apple-icon-180.png' },
  appleWebApp: { capable: true, title: 'Fretboard', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f7f3' },
    { media: '(prefers-color-scheme: dark)', color: '#111317' },
  ],
};

// Applies the saved theme before first paint so there is no flash.
const themeScript = `document.documentElement.classList.add('no-transition');try{var s=JSON.parse(localStorage.getItem('fretboard.workbench.v2')||'{}');if(s.theme==='light'||s.theme==='dark')document.documentElement.setAttribute('data-theme',s.theme)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AU" className={`${sans.variable} ${mono.variable} ${serif.variable} ${music.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
