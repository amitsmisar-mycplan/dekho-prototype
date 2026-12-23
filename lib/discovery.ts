import { canPickTonight, hasAdsOffer, hasOriginalAudio, verifiedAvailability } from './data/availability';

import { type Tone, formatCopy } from '@/lib/copy';
import { homeCopy } from '@/.generated/copy/home';
import { normalizeSearch, type Provider, type Title } from './data';
import { matchesTitleFilter } from './data/filters';
import type { TitleFilter } from './data/types';
import type { Preferences } from './preferences';
export function hasFreeOffer(title: Title) { return hasAdsOffer(title); }
export function onServices(title: Title, services: readonly string[]) { return title.providers.some((offer) => offer.type === 'stream' && hasOriginalAudio(title, offer) && services.includes(offer.providerId)); }
export function canDiscover(title: Title, prefs: Preferences) { return canPickTonight(title) && (!prefs.freeOnly || hasFreeOffer(title)) && (!prefs.languages.length || title.languages.some((l) => prefs.languages.includes(l))); }
export function offerLabel(title: Title, providers: readonly Provider[], prefs: Preferences) {
  const own = title.providers.find((o) => o.type === 'stream' && hasOriginalAudio(title, o) && prefs.services.includes(o.providerId));
  const free = title.providers.find((o) => o.type === 'free' && o.ads === true && hasOriginalAudio(title, o));
  const offer = prefs.freeOnly ? free : own ?? title.providers.find((o) => o.type === 'stream' && hasOriginalAudio(title, o)) ?? free ?? title.providers[0];
  const provider = providers.find((p) => p.id === offer?.providerId);
  return { provider, included: !prefs.freeOnly && Boolean(own), text: !offer ? formatCopy(homeCopy['no_offer_listed']) : prefs.freeOnly || offer.type === 'free' ? formatCopy(homeCopy['free_on_value'], { p1: provider?.name ?? offer.providerId }) : own ? formatCopy(homeCopy['on_your_value'], { p1: provider?.name ?? offer.providerId }) : `${provider?.name ?? offer.providerId}${offer.type === 'rent' || offer.type === 'buy' ? ` · ${offer.type}` : ''}` };
}
/**
 * Search is intentionally not restricted to preferred languages, but discovery
 * never shows titles that cannot be streamed/free in original audio in India.
 */
export function searchPicks(titles: readonly Title[], freeOnly: boolean, filter: TitleFilter = 'all') {
  return titles.filter(title => canPickTonight(title) && (!freeOnly || hasFreeOffer(title)) && matchesTitleFilter(title, filter));
}
/** Home honours selected languages and free-only; included services rank first. */
export function seriesToStart(titles: readonly Title[], prefs: Preferences) {
  const series = titles.filter(t => t.type === 'series' && canDiscover(t, prefs))
    .sort((a, b) => Number(onServices(b, prefs.services)) - Number(onServices(a, prefs.services)) || b.tmdbRating - a.tmdbRating || a.id.localeCompare(b.id));
  return series.length >= 3 ? series : [];
}
const featuredIds = ['laapataa-ladies', 'manjummel-boys', 'vikram', 'panchayat', '12th-fail', 'aavesham', 'knives-out', 'rrr', 'jailer', 'severance'];
export function homeSelections(titles: Title[], prefs: Preferences) {
  const eligible = titles.filter((t) => canDiscover(t, prefs));
  const included = eligible.filter((t) => prefs.freeOnly ? hasFreeOffer(t) : onServices(t, prefs.services));
  const priority = (title: Title) => { const index = featuredIds.indexOf(title.id); return index === -1 ? 100 : index; };
  const pool = prefs.freeOnly || prefs.services.length ? included : eligible;
  const hero = pool.filter(verifiedAvailability).sort((a, b) => priority(a) - priority(b) || b.tmdbRating - a.tmdbRating || a.id.localeCompare(b.id)).slice(0, 5);
  const trending = prefs.freeOnly ? [...eligible].sort((a, b) => b.tmdbRating - a.tmdbRating).slice(0, 8) : featuredIds.map((id) => eligible.find((t) => t.id === id)).filter((t): t is Title => Boolean(t));
  return { eligible, included, hero, trending, free: eligible.filter(hasAdsOffer) };
}
export function greeting(tone: Tone = 'indianEnglish') {
  return formatCopy(homeCopy.watching_today, {}, tone);
}
export interface PersonMatch { name: string; titles: Title[]; role: string }
export function peopleMatches(titles: Title[], query: string): PersonMatch[] {
  const tokens = normalizeSearch(query).split(' ').filter(Boolean);
  if (!tokens.length) return [];
  const found = new Map<string, PersonMatch>();
  for (const title of titles) for (const name of [...title.cast, title.director]) {
    const normalized = normalizeSearch(name);
    if (!tokens.every((token) => normalized.includes(token))) continue;
    const match = found.get(name) ?? { name, titles: [], role: name === title.director ? formatCopy(homeCopy['director']) : formatCopy(homeCopy['cast']) };
    if (!match.titles.some((t) => t.id === title.id)) match.titles.push(title);
    found.set(name, match);
  }
  return [...found.values()].sort((a, b) => b.titles.length - a.titles.length || a.name.localeCompare(b.name));
}
