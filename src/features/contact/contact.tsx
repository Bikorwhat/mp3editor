'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Bug, Check, ChevronRight, HelpCircle, LifeBuoy, Lightbulb, LoaderCircle, Mail, MessageSquare, Send } from 'lucide-react';
import { Brand } from '@/components/brand';
import { Theme } from '@/components/theme';
import { ToolsMenu } from '@/components/tools-menu';
import { SiteFooter } from '@/components/site-footer';
import { request } from '@/features/convert/api';

const choices = [
  { id: 'suggestion', title: 'Suggestion', icon: Lightbulb, detail: 'An idea worth hearing' },
  { id: 'bug', title: 'Bug report', icon: Bug, detail: 'Something went wrong' },
  { id: 'help', title: 'Get help', icon: LifeBuoy, detail: 'A little guidance' },
] as const;
type Category = typeof choices[number]['id'];
export default function Contact({ email }: { email?: string }) {
  const [category, setCategory] = useState<Category>('suggestion'), [tool, setTool] = useState('general');
  const [subject, setSubject] = useState(''), [message, setMessage] = useState(''), [reply, setReply] = useState(''), [website, setWebsite] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reference, setReference] = useState('');
  const abort = useRef<AbortController | null>(null), confirmation = useRef<HTMLDivElement>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (reference) confirmation.current?.focus(); }, [reference]);
  const label = category === 'suggestion' ? 'suggestion' : category === 'bug' ? 'bug report' : 'help request';
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    const controller = new AbortController(); abort.current = controller;
    try {
      const result = await request<{ reference: string }>('/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal, body: JSON.stringify({ category, tool, subject, message, email: reply, website }) });
      setReference(result.reference);
    } catch (reason) { if (!controller.signal.aborted) setError((reason as Error).message); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  function another() { setReference(''); setSubject(''); setMessage(''); setReply(''); setError(''); }
  return <div className="site-shell contact-shell"><header className="header"><Brand /><nav aria-label="Main navigation"><ToolsMenu /><Link href="/faq">FAQs</Link><Theme /></nav></header>
    <main id="main" className="contact-main"><div className="contact-intro"><span className="section-kicker"><MessageSquare size={15} /> OPEN TO GOOD IDEAS</span><h1>Make a little <span>noise.</span></h1><p>A feature you wish existed. A bug that got in the way.<br />Tell us what would make Wavecut work better for you.</p></div>
      <div className="contact-layout"><section className="feedback-workspace" aria-label="Send feedback">
        {reference ? <div className="feedback-confirmation" ref={confirmation} tabIndex={-1} role="status"><span className="confirmation-check"><Check size={28} /></span><h2>Thanks for speaking up.</h2><p>Your {label} has been saved for review.</p><div className="feedback-reference"><span>Your reference</span><strong>{reference}</strong></div><p className="feedback-note">Keep this reference if you contact us again.{reply ? ' Your email will only be used to reply to this message.' : ''}</p><button className="primary" onClick={another}>Send another message <ArrowRight size={16} /></button><Link className="text-button" href="/">Back to your audio</Link></div> : <form className="feedback-form" onSubmit={event => void submit(event)}>
          <fieldset className="feedback-categories" disabled={busy}><legend>What brings you here?</legend>{choices.map(choice => <label key={choice.id} data-selected={category === choice.id}><input className="sr-only" type="radio" name="feedback-category" value={choice.id} checked={category === choice.id} onChange={() => { setCategory(choice.id); setError(''); }} /><choice.icon size={21} /><strong>{choice.title}</strong><span>{choice.detail}</span></label>)}</fieldset>
          <div className="feedback-field-row"><label>Which tool?<select value={tool} onChange={event => setTool(event.target.value)} disabled={busy}><option value="general">Wavecut in general</option><option value="converter">MP3 Converter</option><option value="merger">MP3 Merger</option><option value="studio">Audio editor</option></select></label><label><span className="feedback-label-line">Your email <small>(optional)</small></span><input type="email" value={reply} onChange={event => setReply(event.target.value)} maxLength={254} placeholder="For a reply, if you'd like one" autoComplete="email" disabled={busy} /></label></div>
          <label>Subject<input required minLength={3} maxLength={120} value={subject} onChange={event => setSubject(event.target.value)} placeholder={category === 'bug' ? 'A short description of the problem' : category === 'suggestion' ? 'What should we build or improve?' : 'What can we help with?'} disabled={busy} /></label>
          <label>Your message<textarea required minLength={20} maxLength={5000} rows={6} value={message} onChange={event => setMessage(event.target.value)} placeholder={category === 'bug' ? 'What were you doing? What did you expect, and what happened instead? Include any error message.' : category === 'suggestion' ? 'Tell us your idea and how you would use it. Small improvements count, too.' : 'Tell us what you are trying to do and where you got stuck.'} disabled={busy} /><span className="message-help">A little detail helps. At least 20 characters.<span>{message.length}/5000</span></span></label>
          <label className="feedback-trap" aria-hidden="true">Leave this empty<input tabIndex={-1} autoComplete="off" value={website} onChange={event => setWebsite(event.target.value)} /></label>
          {error && <p className="error-box" role="alert">{error}</p>}
          <div className="feedback-submit"><p>Please leave private files and download links out of your message.</p><button className="primary" disabled={busy}>{busy ? <LoaderCircle size={17} className="spin" /> : <Send size={17} />}{busy ? 'Sending...' : `Send ${label}`}</button></div>
        </form>}
      </section><aside className="contact-aside"><div><HelpCircle size={22} /><h2>A quick answer?</h2><p>Formats, downloads, and how long your files stay available.</p><Link href="/faq">Browse the FAQs <ChevronRight size={16} /></Link></div><div><Lightbulb size={22} /><h2>Help us build the next thing.</h2><p>Tell us what slows you down or what you wish you could do. Ideas from real use make this tool better.</p></div>{email && <div><Mail size={22} /><h2>Prefer email?</h2><a href={`mailto:${email}`}>{email} <ArrowRight size={15} /></a></div>}<p className="contact-retention">Messages are kept for up to 30 days. Your email is optional and used only for follow-up.</p></aside></div>
    </main><SiteFooter /></div>;
}
