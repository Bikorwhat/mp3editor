import { ImageResponse } from 'next/og';
const labels: Record<string, string> = { home: 'Your audio. A little better.', about: 'A small tool for better sound.', 'how-it-works': 'Good sound. Three simple steps.', faq: 'A few things you might wonder.', privacy: 'Your audio. Your business.', terms: 'A few ground rules.', contact: 'Let’s talk sound.', copyright: 'Respect the things people make.' };
export function generateStaticParams() { return Object.keys(labels).map(slug => ({ slug })); }
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return new ImageResponse(<div style={{ width: '100%', height: '100%', background: '#0b1220', color: '#f3f7fa', padding: '75px 85px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}><div style={{ display: 'flex', color: '#6fd6d9', fontSize: 42, fontWeight: 700 }}>wavecut.</div><div style={{ display: 'flex', fontSize: 79, lineHeight: 1.15, maxWidth: 950 }}>{labels[slug] || labels.home}</div><div style={{ display: 'flex', fontSize: 25, color: '#9fb0c3' }}>Convert. Trim. Fine-tune. No sign-up.</div></div>, { width: 1200, height: 630 });
}
