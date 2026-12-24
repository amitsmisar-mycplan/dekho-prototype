'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Check, Film, Heart, ThumbsDown, ThumbsUp, RefreshCw, MessageCircle } from 'lucide-react';
import { dataSource, type Title, type ProviderOffer } from '@/lib/data';
import { CatalogArtwork } from '@/components/poster/CatalogArtwork';
import { watchShareCopy } from '@/.generated/copy/watchShare';
import { formatCopy } from '@/lib/copy';
import { useBrand } from '@/lib/use-brand';
import { useTone } from '@/lib/use-copy';
import { track } from '@/lib/analytics';
import { watchShareStore, WatchShareError } from '@/lib/watch-shares/store';
import { replyWhatsAppHref, watchReplies, type WatchReply, type WatchShare } from '@/lib/watch-shares/model';
import { WatchShareControls } from './watch-share-controls';

type Loaded = { share: WatchShare; title: Title | null; offers: ProviderOffer[] };
const ratingIcons = { loved: Heart, liked: ThumbsUp, skip: ThumbsDown };
export function WatchSharePage({ id }: { id: string }) {
  const brand = useBrand(), tone = useTone();
  const copy = (key: keyof typeof watchShareCopy, params: Record<string, unknown> = {}) => formatCopy(watchShareCopy[key], params, tone);
  const [loaded, setLoaded] = useState<Loaded | null | undefined>(undefined), [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0), [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState('');
  const pending = useRef(false), opened = useRef('');
  const errorKind = (err: unknown) => err instanceof WatchShareError ? err.kind : 'network';
  useEffect(() => {
    let active = true;
    setOrigin(window.location.origin);
    setLoaded(undefined); setError('');
    async function read() {
      const share = await watchShareStore.read(id);
      if (!active) return;
      if (!share) { setLoaded(null); return; }
      const title = share.titleId ? (await dataSource.listTitles()).find(t => t.id === share.titleId) ?? null : null;
      const offers = title && !title.availability ? await dataSource.getProviders(title.id) : [];
      if (!active) return;
      setLoaded({ share, title, offers });
      if (!share.isSender && opened.current !== id) { opened.current = id; track('share_open', { titleId: title?.id ?? null }); }
    }
    void read().catch(err => { if (active) setError(errorKind(err)); });
    return () => { active = false; };
  }, [id, attempt]);
  const isSender = loaded?.share.isSender === true;
  useEffect(() => {
    if (!isSender) return;
    let active = true, refreshing = false;
    const update = async () => {
      if (refreshing || document.visibilityState !== 'visible') return;
      refreshing = true;
      try {
        const share = await watchShareStore.read(id);
        if (active && share?.isSender) setLoaded(previous => previous ? { ...previous, share } : previous);
      } catch { /* Manual refresh remains available; do not erase the existing counts. */ }
      finally { refreshing = false; }
    };
    const timer = window.setInterval(() => void update(), 10000);
    window.addEventListener('focus', update);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, [id, isSender]);

  async function reply(value: WatchReply) {
    if (pending.current || !loaded || loaded.share.isSender || loaded.share.myReply) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const saved = await watchShareStore.reply(id, value);
      setLoaded(previous => previous ? { ...previous, share: saved } : previous);
      track('share_reply', { titleId: loaded.title?.id ?? null });
    } catch (err) { setError(errorKind(err)); }
    finally { pending.current = false; setBusy(false); }
  }
  async function refresh() {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError('');
    try {
      const share = await watchShareStore.read(id);
      if (!share) setLoaded(null);
      else setLoaded(previous => previous ? { ...previous, share } : previous);
    } catch (err) { setError(errorKind(err)); }
    finally { pending.current = false; setBusy(false); }
  }
  const pageError = error && copy(error as 'setup' | 'network' | 'limit' | 'invalid');
  return <div className="watch-share-page">
    <header className="vote-header"><Link href="/" className="wordmark" aria-label={copy('home_label', { brand: brand.name })}>{brand.name}<span>{copy('separator')}</span></Link></header>
    {loaded === undefined ? error ? <div className="watch-error"><h1>{pageError}</h1><button className="button button-secondary watch-full" onClick={() => setAttempt(n => n + 1)}>{copy('try_again')}</button></div> : <div role="status" aria-label={copy('loading')}><div className="skeleton watch-load-card"/><p className="muted">{copy('loading')}</p></div> : loaded === null ? <h1>{copy('missing')}</h1> : (() => {
      const { share, title, offers } = loaded;
      const displayTitle = title?.title ?? share.title;
      const Icon = ratingIcons[share.rating];
      return <>
        {share.isSender && <p className="watch-ready-heading"><Check size={24}/>{copy('ready')}</p>}
        <section className="watch-shared-card">
          <div className="watch-shared-main">
            {title ? <div className="watch-share-poster"><CatalogArtwork title={title} variant="poster"/></div> : <div className="watch-share-poster watch-custom-art" aria-hidden="true"><Film size={40}/></div>}
            <div className="watch-shared-info"><p className="watch-byline">{copy(share.isSender ? 'you_watched' : share.name ? 'friend_watched' : 'anonymous_watched', { name: share.name })}</p><h1>{displayTitle}</h1>{title && <p className="muted">{title.year}{copy('meta_separator')}{title.originalLanguage}</p>}<div className={`watch-verdict watch-rating-${share.rating}`}><Icon size={20} aria-hidden="true"/>{copy(share.rating)}</div></div>
          </div>
          {share.take && <blockquote>{share.take}</blockquote>}
        </section>
        <section className="watch-availability">
          <h2>{copy('where_to_watch')}</h2>
          {offers.length ? <><div className="watch-providers">{offers.map(offer => <a key={offer.providerId + ':' + offer.type} className="watch-provider" href={offer.deepLink} target="_blank" rel="noopener noreferrer" onClick={() => track('watch_click', { titleId: title!.id })}><span><strong><span className="watch-provider-dot" style={{ background: offer.provider.color }} aria-hidden="true"/>{offer.provider.name}</strong><small>{copy(offer.type === 'stream' ? 'subscription' : offer.type === 'free' ? offer.ads ? 'free_ads' : 'free' : offer.type)}{offer.languages?.length ? ' · ' + offer.languages.join(', ') : ''}</small></span><ArrowUpRight size={17}/></a>)}</div><p className="watch-fineprint">{copy('check_provider')}</p></> : <p className="muted">{copy(title ? 'no_listings' : 'unknown_availability')}</p>}
        </section>
        {share.isSender ? <>
          {origin && <WatchShareControls share={{ ...share, title: displayTitle }} origin={origin}/>}
          <section className="watch-reply-panel"><div className="watch-reply-heading"><h2>{copy('replies')}</h2><button className="text-action" type="button" disabled={busy} onClick={() => void refresh()}><RefreshCw size={16}/>{copy(busy ? 'refreshing' : 'refresh')}</button></div>
            {share.replies && <><ul className="watch-counts">{watchReplies.map(value => <li key={value}><span>{copy(value)}</span><strong>{share.replies![value]}</strong></li>)}</ul>{Object.values(share.replies).every(value => value === 0) && <p className="watch-fineprint">{copy('no_replies')}</p>}</>}
            {pageError && <p className="field-error" role="alert">{pageError}</p>}<p className="watch-fineprint">{copy('anonymous_replies')}</p>
          </section>
        </> : <section className="watch-reply-panel">
          <h2>{copy('reply_heading')}</h2><div className="watch-reply-options">{watchReplies.map(value => <button className="button button-secondary" key={value} aria-pressed={share.myReply === value} disabled={busy || Boolean(share.myReply)} onClick={() => void reply(value)}>{copy(value)}{share.myReply === value && <Check size={18}/>}</button>)}</div>
          {share.myReply && <><p className="watch-reply-sent" role="status"><Check size={17}/>{copy('reply_done')}</p>
            {origin && <a className="button button-primary watch-full watch-reply-whatsapp" href={replyWhatsAppHref(share.myReply, displayTitle, share.id, origin)} target="_blank" rel="noopener noreferrer" onClick={() => track('share_send', { titleId: title?.id ?? null, method: 'whatsapp' })}><MessageCircle size={18} aria-hidden="true"/>{copy(share.name ? 'tell_name_whatsapp' : 'tell_them_whatsapp', { name: share.name })}</a>}
          </>}{pageError && <p className="field-error" role="alert">{pageError}</p>}
          <p className="watch-fineprint">{copy('anonymous_replies')}</p>
        </section>}
      </>;
    })()}
    <Link className="button button-secondary watch-full watch-another" href="/share/new">{copy('heading')}<ArrowRight size={18}/></Link>
  </div>;
}
