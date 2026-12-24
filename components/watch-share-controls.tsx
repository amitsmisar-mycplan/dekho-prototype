'use client';
import { useRef, useState } from 'react';
import { Copy, MessageCircle } from 'lucide-react';
import { watchShareCopy } from '@/.generated/copy/watchShare';
import { formatCopy } from '@/lib/copy';
import { useTone } from '@/lib/use-copy';
import { track } from '@/lib/analytics';
import { copyVotingLink } from '@/lib/polls/copy-link';
import { shareLinks, type WatchShare } from '@/lib/watch-shares/model';

export function WatchShareControls({ share, origin }: { share: WatchShare; origin: string }) {
  const tone = useTone();
  const copy = (key: keyof typeof watchShareCopy) => formatCopy(watchShareCopy[key], {}, tone);
  const { link, whatsappHref } = shareLinks(share, share.id, origin);
  const linkRef = useRef<HTMLParagraphElement>(null), copying = useRef(false);
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  async function copyLink() {
    if (copying.current || !linkRef.current) return;
    copying.current = true; setStatus('idle');
    try {
      if (await copyVotingLink(link, linkRef.current)) { setStatus('copied'); track('share_send', { titleId: share.titleId, method: 'copy' }); }
      else setStatus('manual');
    } finally { copying.current = false; }
  }
  return <div className="poll-share-controls">
    <a className="button button-primary" href={whatsappHref} target="_blank" rel="noopener noreferrer" onClick={() => track('share_send', { titleId: share.titleId, method: 'whatsapp' })}><MessageCircle size={18}/>{copy('send_whatsapp')}</a>
    <button className="button button-secondary" type="button" onClick={() => void copyLink()}><Copy size={18}/>{copy('copy_link')}</button>
    <div className="poll-share-link"><p className="field-label">{copy('share_link')}</p><p className="poll-voting-link" ref={linkRef}>{link}</p></div>
    <p className="poll-share-status" role="status">{status === 'idle' ? '' : copy(status)}</p>
  </div>;
}
