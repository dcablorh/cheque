import { PageLoader } from '@/components/ui';

export default function Loading() {
  return (
    <main className="grid min-h-screen place-items-center bg-cream-100">
      <PageLoader label="Loading" />
    </main>
  );
}
