import type { Metadata } from 'next';

// Claim links are shared in chats, so give them their own preview text (same brand image).
export const metadata: Metadata = {
  title: 'You have a cheque waiting | sencheq',
  description: 'Open the link to see your cheque and choose where the money goes. No app, no sign-up.',
  robots: { index: false, follow: false },
  openGraph: {
    title: 'You have a cheque waiting',
    description: 'Open the link to see your cheque and choose where the money goes. No app, no sign-up.',
    images: [{ url: '/brand/og.jpg', width: 1200, height: 630, alt: 'sencheq cheque' }],
    type: 'website',
    siteName: 'sencheq',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'You have a cheque waiting',
    description: 'Open the link to see your cheque and choose where the money goes.',
    images: ['/brand/og.jpg'],
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
