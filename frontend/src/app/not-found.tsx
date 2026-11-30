import Link from 'next/link';
import { Illustration, Logo } from '@/components/ui';

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-cream-100 px-5 py-16 text-center">
      <div className="max-w-md">
        <Link href="/" aria-label="sencheq home" className="inline-block"><Logo /></Link>
        <Illustration name="state-not-found" className="mx-auto mt-8 h-44 w-auto" />
        <h1 className="display mt-6 text-[clamp(40px,8vw,64px)]">Page not found</h1>
        <p className="mt-3 text-ink-mute">That link does not lead anywhere. Check the address, or head back and write a cheque.</p>
        <Link href="/" className="btn-primary mt-8">Back to home</Link>
      </div>
    </main>
  );
}
