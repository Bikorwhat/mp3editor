'use client';
import { Brand } from './brand';
import { Theme } from './theme';
import { FeedbackLink } from './site-footer';
import { ToolsMenu } from './tools-menu';

export function SiteHeader({ current = 'converter', onHome }: { current?: 'converter' | 'merger'; onHome?: () => void }) {
  return <header className="header"><Brand onClick={onHome} /><nav aria-label="Main navigation"><ToolsMenu current={current} /><FeedbackLink /><a href="/how-it-works">How it works</a><a href="/faq">FAQs</a><span className="nav-divider" /><Theme /><span className="no-account"><span />No sign-up. Just sound.</span></nav></header>;
}
