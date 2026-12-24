'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Film, Heart, Search, ThumbsDown, ThumbsUp } from 'lucide-react';
import { dataSource, normalizeSearch, type Title } from '@/lib/data';
import { CatalogArtwork } from '@/components/poster/CatalogArtwork';
import { watchShareCopy } from '@/.generated/copy/watchShare';
import { formatCopy } from '@/lib/copy';
import { useTone } from '@/lib/use-copy';
import { useBrand } from '@/lib/use-brand';
import { track } from '@/lib/analytics';
import { validShareInput, watchRatings, type WatchRating } from '@/lib/watch-shares/model';
import { watchShareStore, WatchShareError } from '@/lib/watch-shares/store';

type Selection = { title: string; catalog: Title | null };
const icons = { loved: Heart, liked: ThumbsUp, skip: ThumbsDown };
export function WatchShareForm({ initialTitle, initialRating }: { initialTitle: Title | null; initialRating: WatchRating | null }) {
  const router = useRouter(), brand = useBrand(), tone = useTone();
  const copy = (key: keyof typeof watchShareCopy, params: Record<string, unknown> = {}) => formatCopy(watchShareCopy[key], params, tone);
  const [selection, setSelection] = useState<Selection | null>(initialTitle ? { title: initialTitle.title, catalog: initialTitle } : null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; titles: Title[] } | null>(null);
  const [rating, setRating] = useState<WatchRating | null>(initialRating);
  const [take, setTake] = useState(''), [name, setName] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const pending = useRef(false);
  useEffect(() => {
    if (!query.trim() || selection) return;
    let active = true;
    dataSource.searchTitles(query).then(titles => { if (active) setFound({ query, titles }); }).catch(() => { if (active) setFound({ query, titles: [] }); });
    return () => { active = false; };
  }, [query, selection]);
  const current = found?.query === query ? found.titles : null;
  const exact = current?.some(title => [title.title, ...title.aliases].some(value => normalizeSearch(value) === normalizeSearch(query)));
  function choose(next: Selection) { setSelection(next); setError(''); }
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !selection || !rating) return;
    const input = { titleId: selection.catalog?.id ?? null, title: selection.title, rating, take, name };
    if (!validShareInput(input)) { setError('invalid'); return; }
    pending.current = true; setBusy(true); setError('');
    try {
      const saved = await watchShareStore.create(input);
      track('share_create', { titleId: saved.titleId });
      router.replace(`/share/${saved.id}`);
    } catch (error) { setError(error instanceof WatchShareError ? error.kind : 'network'); pending.current = false; setBusy(false); }
  }
  return <div className="watch-share-page">
    <header className="vote-header"><Link href="/" className="wordmark" aria-label={copy('home_label', { brand: brand.name })}>{brand.name}<span>{copy('separator')}</span></Link><Link href="/" className="text-action"><ArrowLeft size={16}/>{copy('back_home')}</Link></header>
    <h1>{copy('heading')}</h1>
    <form onSubmit={event => void create(event)} className="watch-share-form">
      <h2>{copy('choose_title')}</h2>
      {selection ? <div className="watch-selected-title">
        {selection.catalog ? <div className="watch-share-poster"><CatalogArtwork title={selection.catalog} variant="poster"/></div> : <div className="watch-share-poster watch-custom-art" aria-hidden="true"><Film size={32}/></div>}
        <div><strong>{selection.title}</strong>{selection.catalog ? <small>{selection.catalog.year}{copy('meta_separator')}{selection.catalog.originalLanguage}</small> : <small>{copy('unknown_availability')}</small>}<button type="button" className="text-action" disabled={busy} onClick={() => { setQuery(selection.title); setSelection(null); setRating(null); }}>{copy('change_title')}</button></div><Check size={20} className="watch-chosen-check" aria-hidden="true"/>
      </div> : <>
        <label className="watch-search" htmlFor="watch-title-search"><Search size={19} aria-hidden="true"/><input id="watch-title-search" aria-label={copy('choose_title')} value={query} maxLength={160} autoComplete="off" placeholder={copy('search_placeholder')} onChange={event => setQuery(event.target.value)}/></label>
        {query.trim() && current === null && <div className="skeleton watch-search-loading" role="status" aria-label={copy('loading')}/>}
        {current !== null && query.trim() && <div className="watch-search-results">
          {current.slice(0, 6).map(title => <button type="button" className="watch-search-result" key={title.id} onClick={() => choose({ title: title.title, catalog: title })}><div className="watch-share-poster"><CatalogArtwork title={title} variant="poster"/></div><span><strong>{title.title}</strong><small>{title.year}{copy('meta_separator')}{title.originalLanguage}</small></span><ArrowRight size={16}/></button>)}
          {!exact && <button type="button" className="watch-custom-choice" onClick={() => choose({ title: query.trim(), catalog: null })}><Film size={20}/><span><strong>{copy('choose_custom', { title: query.trim() })}</strong><small>{copy('unknown_availability')}</small></span><ArrowRight size={16}/></button>}
        </div>}
      </>}
      {selection && <>
        <fieldset disabled={busy}><legend>{copy('how_was_it')}</legend><div className="watch-rating-options">{watchRatings.map(value => { const Icon = icons[value]; return <label key={value} className={`watch-rating-option watch-rating-${value}`}><input type="radio" name="watch-rating" value={value} checked={rating === value} onChange={() => setRating(value)}/><Icon size={22} aria-hidden="true"/><span>{copy(value)}</span></label>; })}</div></fieldset>
        <label htmlFor="watch-take" className="field-label">{copy('take')} <span className="watch-counter">{copy('take_count', { count: take.length })}</span></label>
        <input id="watch-take" maxLength={80} value={take} disabled={busy} onChange={event => setTake(event.target.value)} placeholder={copy('take_placeholder')}/>
        <label htmlFor="watch-sender" className="field-label">{copy('name')}</label>
        <input id="watch-sender" maxLength={40} value={name} disabled={busy} onChange={event => setName(event.target.value)} placeholder={copy('name_placeholder')} autoComplete="given-name"/>
        <p className="watch-fineprint">{copy('public_notice')}</p>
        {error && <p className="field-error" role="alert">{copy(error as 'setup' | 'network' | 'limit' | 'invalid')}</p>}
        <button className="button button-primary watch-full" type="submit" disabled={!rating || busy}>{copy(busy ? 'creating' : 'create')}<ArrowRight size={18}/></button>
      </>}
    </form>
  </div>;
}
