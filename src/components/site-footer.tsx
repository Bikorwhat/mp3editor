import Link from 'next/link';
import { ArrowUpRight, MessageSquare } from 'lucide-react';
import { Brand } from './brand';

export function FeedbackLink() {
  return <Link className="feedback-link" href="/contact" aria-label="Feedback and support"><MessageSquare size={17} /><span>Feedback</span></Link>;
}

export function SiteFooter() {
  return <footer className="site-footer"><div className="footer-identity"><Brand /><p>A little room for better sound.</p></div><div className="footer-invitation"><span>Something missing? Something brilliant?</span><Link href="/contact">Help shape Wavecut <ArrowUpRight size={16} /></Link></div><nav aria-label="Footer navigation"><Link href="/about">About</Link><Link href="/how-it-works">How it works</Link><Link href="/faq">FAQs</Link><Link href="/contact">Feedback & support</Link><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/copyright">Copyright</Link></nav></footer>;
}
