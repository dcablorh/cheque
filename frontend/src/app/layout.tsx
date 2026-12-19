import { FlowMotion } from '@/components/art/FlowMotion';
import type { Metadata, Viewport } from 'next';
import './public-sans/font.css';
import './globals.css';
import { WalletProviderWrapper } from '@/components/WalletProviderWrapper';

/**
 * Absolute origin for link previews (og:image must be a full public URL). Prefer the configured
 * app URL, then Vercel's production domain, then the deployment URL, and only then localhost.
 */
function siteUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3100';
}

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: 'Sencheq — Cross-border payroll for businesses',
  description:
    'Prepare pay runs, check treasury balances and track USDC payments to employees and contractors.',
  openGraph: {
    title: 'Sencheq — Cross-border payroll for businesses',
    description: 'Manage team payroll, treasury and payment records in one workspace.',
    images: [{ url: '/brand/og.jpg', width: 1200, height: 630, alt: 'Sencheq — Cross-border payroll for businesses' }],
    type: 'website',
    siteName: 'sencheq',
    url: '/',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Sencheq — Cross-border payroll for businesses',
    description: 'Manage team payroll, treasury and payment records in one workspace.',
    images: ['/brand/og.jpg'],
  },
};

export const viewport: Viewport = { themeColor: '#122315', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <FlowMotion />
        <WalletProviderWrapper>{children}</WalletProviderWrapper>
      </body>
    </html>
  );
}
