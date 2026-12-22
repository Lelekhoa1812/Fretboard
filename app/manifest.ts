import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Fretboard',
    short_name: 'Fretboard',
    description: 'Chords, scales and keys on your instrument, with a tuner, metronome, practice log and coach.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f7f7f3',
    theme_color: '#f7f7f3',
    lang: 'en-AU',
    categories: ['music', 'education'],
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/icon-192.png', type: 'image/png', sizes: '192x192' },
      { src: '/icon-512.png', type: 'image/png', sizes: '512x512' },
      { src: '/icon-maskable-512.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
    ],
  };
}
