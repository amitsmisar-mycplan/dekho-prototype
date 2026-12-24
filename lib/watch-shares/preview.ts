import type { Metadata } from 'next';
import { dataSource, type Title } from '@/lib/data';
import { watchShareCopy } from '@/.generated/copy/watchShare';
import { formatCopy } from '@/lib/copy';
import { brand } from '@/lib/brand';
import { supabaseAnonKey, supabaseUrl } from '@/lib/polls/config';
import { parseWatchShare, validShareId, type WatchRating } from './model';

/** Deliberately excludes the sender, take, replies and device data. */
export type WatchPreview = { title: string; rating: WatchRating; artwork: Title | null };

export function previewTitle(preview: WatchPreview) {
  return formatCopy(watchShareCopy.metadata_verdict_title, {
    rating: formatCopy(watchShareCopy[preview.rating]), title: preview.title,
  });
}

/** Device-free, uncached read; use the existing public RPC, never a service-role key. */
export async function readWatchPreview(id: string, config = { url: supabaseUrl, key: supabaseAnonKey }, request = fetch): Promise<WatchPreview | null> {
  if (!validShareId(id) || !config.url || !config.key) return null;
  try {
    const response = await request(new URL('/rest/v1/rpc/read_watch_share', config.url), {
      method: 'POST',
      headers: {
        apikey: config.key, 'Content-Type': 'application/json',
        ...(config.key.startsWith('eyJ') ? { Authorization: `Bearer ${config.key}` } : {}),
      },
      body: JSON.stringify({ p_id: id }), cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const share = parseWatchShare(await response.json());
    if (!share || share.id !== id || share.isSender || share.myReply) return null;
    const artwork = share.titleId ? (await dataSource.listTitles()).find(title => title.id === share.titleId) ?? null : null;
    return { title: artwork?.title ?? share.title, rating: share.rating, artwork };
  } catch {
    // Missing migration, timeout and invalid response: page still loads and client can retry.
    return null;
  }
}

export function watchPreviewMetadata(id: string, preview: WatchPreview | null): Metadata {
  const title = preview ? previewTitle(preview) : formatCopy(watchShareCopy.metadata_title);
  const description = formatCopy(watchShareCopy.metadata_description);
  const images = preview && validShareId(id) ? [{ url: `/share/${id}/opengraph-image`, width: 1200, height: 630, alt: title }] : [];
  return {
    title, description, robots: { index: false, follow: false }, referrer: 'no-referrer',
    openGraph: { type: 'website', siteName: brand.name, title, description, images },
    twitter: { card: images.length ? 'summary_large_image' : 'summary', title, description, images },
  };
}
