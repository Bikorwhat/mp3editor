'use client';
import { AudioLines } from 'lucide-react';
export function Brand({ onClick }: { onClick?: () => void }) { return <a className="brand" href="/" onClick={e => { if (onClick) { e.preventDefault(); onClick(); } }} aria-label="Wavecut home"><span className="brand-icon"><AudioLines size={23} strokeWidth={2.6} /></span>wavecut<span className="brand-dot">.</span></a>; }
