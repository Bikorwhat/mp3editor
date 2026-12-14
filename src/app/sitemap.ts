import type { MetadataRoute } from 'next';
export default function sitemap(): MetadataRoute.Sitemap { const base = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'; return ['', '/mp3-merger', '/about', '/how-it-works', '/faq', '/privacy', '/terms', '/contact', '/copyright'].map(path => ({ url: `${base}${path}`, changeFrequency: 'monthly', priority: path ? .5 : 1 })); }
