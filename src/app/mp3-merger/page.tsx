import type { Metadata } from 'next';
import Merger from '@/features/merger/merger';

export const metadata: Metadata = {
  title: 'MP3 Merger — edit and join your tracks',
  description: 'Combine public video links and local audio files. Edit each track, arrange the order, and download one complete song.',
  alternates: { canonical: '/mp3-merger' },
};
export default function MergerPage() { return <Merger />; }
