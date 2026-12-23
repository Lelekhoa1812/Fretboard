/**
 * Sites whose published rules do not let a program read their pages or copy their tabs
 * (checked December 2026). The app links to them and reads nothing there; the one thing it
 * asks is Songsterr's public song search, which their usage policy offers for this.
 */
const LINK_ONLY = /(^|\.)(ultimate-guitar\.com|songsterr\.com)$/i;

export function linkOnly(url: string): boolean {
  try {
    return LINK_ONLY.test(new URL(url).hostname.replace(/\.$/, ''));
  } catch {
    return false;
  }
}
