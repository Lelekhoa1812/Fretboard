import { describe, expect, it } from 'vitest';
import { dropOldImages, imagesAllowed } from '@/lib/server/image';

const png = 'data:image/png;base64,iVBORw0KGgo=';
describe('image validation', () => {
  it('accepts none or one small image', () => {
    expect(imagesAllowed([{ type: 'text' }])).toBe(true);
    expect(imagesAllowed([{ type: 'file', url: png }])).toBe(true);
  });
  it('rejects two images, other types, remote urls and oversize data', () => {
    expect(imagesAllowed([{ type: 'file', url: png }, { type: 'file', url: png }])).toBe(false);
    expect(imagesAllowed([{ type: 'file', url: 'data:image/svg+xml;base64,AAAA' }])).toBe(false);
    expect(imagesAllowed([{ type: 'file', url: 'https://evil.example/x.png' }])).toBe(false);
    expect(imagesAllowed([{ type: 'file', url: 'data:text/html;base64,AAAA' }])).toBe(false);
    expect(imagesAllowed([{ type: 'file', url: `data:image/jpeg;base64,${'A'.repeat(180_001)}` }])).toBe(false);
    expect(imagesAllowed([{ type: 'file' }])).toBe(false);
  });
  it('drops photos from earlier turns only', () => {
    const msgs = [
      { parts: [{ type: 'text' }, { type: 'file', url: png }] },
      { parts: [{ type: 'text' }] },
      { parts: [{ type: 'text' }, { type: 'file', url: png }] },
    ];
    dropOldImages(msgs);
    expect(msgs.map((m) => m.parts.length)).toEqual([1, 1, 2]);
  });
});
