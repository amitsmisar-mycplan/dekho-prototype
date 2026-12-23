'use client';

import { useRef, useState } from 'react';
import { Copy, MessageCircle } from 'lucide-react';
import { pollCreateCopy } from '@/.generated/copy/pollCreate';
import { formatCopy } from '@/lib/copy';
import { track } from '@/lib/analytics';
import { pollShareLinks, type PollSnapshot } from '@/lib/polls/share';
import { copyVotingLink } from '@/lib/polls/copy-link';

export function PollShareControls({ poll, origin }: { poll: PollSnapshot; origin: string }) {
  const { votingLink, whatsappHref } = pollShareLinks(poll, origin);
  const linkRef = useRef<HTMLParagraphElement>(null);
  const copying = useRef(false);
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');

  async function copy() {
    if (copying.current || !linkRef.current) return;
    copying.current = true;
    setStatus('idle');
    try {
      if (await copyVotingLink(votingLink, linkRef.current)) {
        setStatus('copied');
        track('poll_share', { pollId: poll.id, method: 'copy' });
      } else {
        setStatus('manual');
      }
    } finally { copying.current = false; }
  }

  return <div className="poll-share-controls">
    <a className="button button-primary" href={whatsappHref} target="_blank" rel="noopener noreferrer" onClick={() => track('poll_share', { pollId: poll.id, method: 'whatsapp' })}><MessageCircle size={18}/>{formatCopy(pollCreateCopy['send_to_whatsapp'])}</a>
    <button type="button" className="button button-secondary" onClick={() => void copy()}><Copy size={18}/>{formatCopy(pollCreateCopy['copy_link'])}</button>
    <div className="poll-share-link">
      <p className="field-label">{formatCopy(pollCreateCopy['voting_link'])}</p>
      <p className="poll-voting-link" ref={linkRef}>{votingLink}</p>
    </div>
    <p className="poll-share-status" role="status">{status === 'copied' ? formatCopy(pollCreateCopy['copied']) : status === 'manual' ? formatCopy(pollCreateCopy['press_and_hold_to_copy']) : ''}</p>
  </div>;
}
