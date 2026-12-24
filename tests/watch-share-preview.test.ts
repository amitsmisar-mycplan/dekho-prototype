import { describe, expect, it, vi } from 'vitest';
import { readWatchPreview, watchPreviewMetadata, previewTitle } from '@/lib/watch-shares/preview';
import type { WatchRating } from '@/lib/watch-shares/model';

const id = 'c5862af0-548a-4e68-93e5-552ef9f264a8';
const config = { url: 'https://supabase.example.com', key: 'eyJtest-key' };
const share = { id, titleId: 'finding-her-edge', title: 'Old title', rating: 'loved', name: 'Private Name', take: 'Private Take', isSender: false, myReply: null, replies: null };
const mockRequest = (value: unknown) => vi.fn<typeof fetch>().mockResolvedValue(Response.json(value));

describe('private-by-default watch share previews', () => {
  it('reads the public RPC with no device header and returns only title, rating and catalogue artwork', async () => {
    const request = mockRequest(share);
    const preview = await readWatchPreview(id, config, request);
    expect(preview).toMatchObject({ title: 'Finding Her Edge', rating: 'loved', artwork: { id: 'finding-her-edge' } });
    expect(Object.keys(preview!)).toEqual(['title', 'rating', 'artwork']);
    expect(JSON.stringify(preview)).not.toMatch(/Private Name|Private Take|Old title|isSender|myReply/);
    const [url, options] = request.mock.calls[0];
    expect(String(url)).toBe('https://supabase.example.com/rest/v1/rpc/read_watch_share');
    expect(options).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error', body: JSON.stringify({ p_id: id }), headers: { apikey: config.key, Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' } });
    expect(new Headers(options?.headers).has('x-dekho-device')).toBe(false);
    expect(new Headers(options?.headers).has('cookie')).toBe(false);
    const metadata = watchPreviewMetadata(id, preview);
    expect(metadata).toMatchObject({ title: 'Loved it: Finding Her Edge', robots: { index: false, follow: false }, referrer: 'no-referrer', openGraph: { title: 'Loved it: Finding Her Edge', images: [{ url: `/share/${id}/opengraph-image`, width: 1200, height: 630 }] } });
    expect(JSON.stringify(metadata)).not.toMatch(/Private Name|Private Take/);
  });
  it.each<readonly [WatchRating, string]>([['loved', 'Loved it'], ['liked', 'Liked it'], ['skip', 'Skip it']])('previews a custom title with rating %s, never fabricated artwork', async (rating, label) => {
    const preview = await readWatchPreview(id, config, mockRequest({ ...share, titleId: null, title: 'A & B', rating }));
    expect(preview).toEqual({ title: 'A & B', rating, artwork: null });
    expect(previewTitle(preview!)).toBe(label + ': A & B');
  });
  it('does not request invalid IDs or unconfigured services', async () => {
    const request = mockRequest(share);
    expect(await readWatchPreview('bad', config, request)).toBeNull();
    expect(await readWatchPreview(id, { url: '', key: '' }, request)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
  it('falls back safely for missing, malformed, identity-bearing and unreachable responses', async () => {
    for (const response of [null, {}, { ...share, id: 'bad' }, { ...share, myReply: 'seen' }, { ...share, isSender: true, replies: { will_watch: 0, seen: 0, not_for_me: 0 } }]) {
      expect(await readWatchPreview(id, config, mockRequest(response))).toBeNull();
    }
    expect(await readWatchPreview(id, config, vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')))).toBeNull();
    expect(await readWatchPreview(id, config, vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 404 })))).toBeNull();
    expect(watchPreviewMetadata(id, null)).toMatchObject({ title: 'A watch from a friend', robots: { index: false, follow: false }, openGraph: { images: [] } });
  });
});
