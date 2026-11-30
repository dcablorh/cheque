import type { Metadata, Viewport } from 'next';
import { DM_Sans, Anton, Archivo_Black, DM_Mono } from 'next/font/google';
import './globals.css';
import { WalletProviderWrapper } from '@/components/WalletProviderWrapper';

const body = DM_Sans({ subsets: ['latin'], variable: '--font-body' });
// Anton: free stand-in for Deacon, the display face. One weight, caps.
const display = Anton({ subsets: ['latin'], weight: '400', variable: '--font-display' });
// Archivo Black: short marketing sub-heads and labels.
const wide = Archivo_Black({ subsets: ['latin'], weight: '400', variable: '--font-wide' });
const mono = DM_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono' });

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
  title: 'sencheq — if you can send a message, you can send money',
  description:
    'Write a cheque, share the link, and whoever holds it can claim. If you can send a message, you can send money.',
  openGraph: {
    title: 'sencheq — if you can send a message, you can send money',
    description: 'Write a cheque, share the link, and whoever holds it can claim.',
    images: [{ url: '/brand/og.jpg', width: 1200, height: 630, alt: 'sencheq — if you can send a message, you can send money' }],
    type: 'website',
    siteName: 'sencheq',
    url: '/',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'sencheq — if you can send a message, you can send money',
    description: 'Write a cheque, share the link, and whoever holds it can claim.',
    images: ['/brand/og.jpg'],
  },
};

export const viewport: Viewport = { themeColor: '#122315', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable} ${wide.variable} ${mono.variable}`}>
      <body>
        <WalletProviderWrapper>{children}</WalletProviderWrapper>
      </body>
    </html>
  );
}
