'use client';
import Link from 'next/link';
import { AudioLines, ChevronDown, Combine } from 'lucide-react';

export function ToolsMenu({ current = 'converter' }: { current?: 'converter' | 'merger' }) {
  return <details className="tools-menu" onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.open = false; }}>
    <summary>Tools <ChevronDown size={14} /></summary>
    <div className="tools-menu-items">
      <Link href="/" aria-current={current === 'converter' ? 'page' : undefined}><AudioLines size={19} /><span><strong>MP3 Converter</strong><small>Turn a video or file into audio</small></span></Link>
      <Link href="/mp3-merger" aria-current={current === 'merger' ? 'page' : undefined}><Combine size={19} /><span><strong>MP3 Merger</strong><small>Edit tracks and join them into a song</small></span></Link>
    </div>
  </details>;
}
