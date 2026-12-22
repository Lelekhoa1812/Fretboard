import { describe, expect, it } from 'vitest';
import { checkedAddress, fetchPage, htmlToText, isPublicAddress, publicUrl } from '@/lib/agent/fetchpage';

describe('which addresses the page reader will visit', () => {
  it('refuses private, reserved and wrapped addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'nonsense'])
      expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ['1.1.1.1', '93.184.216.34', '2606:4700:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it('accepts only plain web addresses', () => {
    for (const u of ['ftp://a.com/', 'file:///etc/passwd', 'http://localhost/', 'http://router.lan/', 'http://db.internal/', 'http://intranet/', 'https://a.com:8443/', 'https://u:p@a.com/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://localhost./', 'nope'])
      expect(publicUrl(u), u).toBeNull();
    for (const u of ['https://www.mutopiaproject.org/x?y=1', 'http://a.com:80/', 'https://1.1.1.1/']) expect(publicUrl(u), u).not.toBeNull();
  });

  it('refuses a name when any of its addresses is private', async () => {
    const as = (...a: string[]) => async () => a.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
    await expect(checkedAddress('a.com', as('1.1.1.1', '10.0.0.1'))).rejects.toThrow('public');
    await expect(checkedAddress('a.com', as())).rejects.toThrow();
    expect(await checkedAddress('a.com', as('2606:4700:4700::1111', '1.1.1.1'))).toMatchObject({ address: '1.1.1.1' });
  });

  it('makes no request for a refused address', async () => {
    expect(await fetchPage('http://169.254.169.254/latest/meta-data/')).toBeNull();
  });
});

describe('page text', () => {
  it('keeps the spacing of a chord sheet and drops scripts and menus', () => {
    const t = htmlToText('<html><head><title>Song &amp; chords</title><script>var a="<p>no</p>"</script></head><body><nav>Menu</nav><h2>Verse</h2><p>One<br>two&nbsp;three</p><pre>\n<b>C</b>      G\nLa  la &lt;x&gt;\n</pre><ul><li>first</li></ul></body></html>');
    expect(t).toContain('# Song & chords');
    expect(t).toContain('## Verse');
    expect(t).toContain('One\ntwo three');
    expect(t).toContain('C      G\nLa  la <x>');
    expect(t).toContain('- first');
    expect(t).not.toMatch(/Menu|var a/);
  });
});
