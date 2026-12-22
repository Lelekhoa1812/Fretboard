import Link from 'next/link';
import { Problem } from '@/components/Problem';

export default function NotFound() {
  return (
    <Problem title="Nothing at this address" action={<Link className="btn btn--primary" href="/">Open the fretboard</Link>}>
      The link may be old or mistyped. Everything in Fretboard lives on one page.
    </Problem>
  );
}
