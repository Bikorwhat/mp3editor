import type { Metadata } from 'next';
import './globals.css';
import './refinements.css';
export const metadata: Metadata = { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'), title: { default: 'Wavecut — Your audio. A little better.', template: '%s · Wavecut' }, description: 'Turn your video into clean audio. Convert, trim, tune, and download MP3, M4A or WAV. No account needed.', alternates: { canonical: '/' }, icons: { icon: '/icon.svg' }, openGraph: { title: 'Wavecut — Your audio. A little better.', description: 'A simpler space to convert and edit your audio.', images: ['/social/home'] } };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en" suppressHydrationWarning><body><a className="skip" href="#main">Skip to content</a>{children}</body></html>; }
