import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseWatchShare, ratingFromScore, replyWhatsAppHref, shareLinks, validShareId, validShareInput, watchShareMessage, type ShareInput, type WatchShare } from '@/lib/watch-shares/model';
import { createWatchShareStore } from '@/lib/watch-shares/store';

const id = 'c5862af0-548a-4e68-93e5-552ef9f264a8';
const base: ShareInput = { titleId: 'panchayat', title: 'Panchayat', rating: 'loved', name: 'Amit', take: 'A lovely watch' };
const sender: WatchShare = { ...base, id, isSender: true, myReply: null, replies: { will_watch: 0, seen: 0, not_for_me: 0 } };
const friend: WatchShare = { ...base, id, isSender: false, myReply: null, replies: null };
const link = 'https://app.example.com/share/' + id;

describe('watch share data and messages', () => {
  it.each([
    ['loved', 'Amit loved Panchayat. A lovely watch.'],
    ['liked', 'Amit liked Panchayat. A lovely watch.'],
    ['skip', 'Amit would skip Panchayat. A lovely watch.'],
  ] as const)('writes %s text', (rating, expected) => {
    expect(watchShareMessage({ ...base, rating }, link)).toBe(expected + ' ' + link);
  });
  it('reads naturally without a name or take and does not duplicate punctuation', () => {
    expect(watchShareMessage({ ...base, name: '', take: '' }, link)).toBe('I loved Panchayat. ' + link);
    expect(watchShareMessage({ ...base, name: '', take: 'Great!', rating: 'liked' }, link)).toBe('I liked Panchayat. Great! ' + link);
    expect(watchShareMessage({ ...base, name: ' Amit ', take: '', rating: 'skip', title: 'What If?' }, link)).toBe('Amit would skip What If? ' + link);
    const links = shareLinks({ ...base, titleId: null, title: 'An unknown & lovely title', take: 'Private take', name: 'Private name' }, id, 'https://app.example.com/other?tester=secret');
    expect(links.link).toBe(link);
    expect(new URL(links.whatsappHref).searchParams.get('text')).toBe('Private name loved An unknown & lovely title. Private take. ' + link);
  });
  it.each([
    ['will_watch', 'Adding Panchayat to my list 🍿'],
    ['seen', "I've seen Panchayat too!"],
    ['not_for_me', "Panchayat isn't really my thing, but thanks!"],
  ] as const)('prepares a WhatsApp reply for %s with the UUID-only link', (reply, expected) => {
    const href = new URL(replyWhatsAppHref(reply, 'Panchayat', id, link + '?tester=private'));
    expect(href.origin).toBe('https://wa.me');
    expect(href.pathname).toBe('/');
    expect(href.searchParams.get('text')).toBe(expected + ' ' + link);
    expect([...href.searchParams.keys()]).toEqual(['text']);
  });
  it('encodes typed titles and rejects malformed reply links', () => {
    const href = new URL(replyWhatsAppHref('seen', 'A & B?', id, 'https://app.example.com'));
    expect(href.searchParams.get('text')).toBe("I've seen A & B? too! " + link);
    expect(() => replyWhatsAppHref('will_watch', 'Panchayat', 'bad', link)).toThrow('Invalid share link');
  });
  it('validates title, rating, bounds and line breaks, permits an off-catalogue title and optional fields', () => {
    expect(validShareInput({ ...base, titleId: null, title: 'Unknown', name: '', take: '' })).toBe(true);
    expect(validShareInput({ ...base, take: 'x'.repeat(80), name: 'x'.repeat(40), title: 'x'.repeat(160) })).toBe(true);
    for (const change of [{ title: ' ' }, { title: 'x'.repeat(161) }, { titleId: 'other title' }, { take: 'x'.repeat(81) }, { name: 'x'.repeat(41) }, { take: 'New\nline' }, { take: 'a\u2028b' }, { rating: 'other' }]) {
      expect(validShareInput({ ...base, ...change } as ShareInput)).toBe(false);
    }
    expect(validShareId(id)).toBe(true);
    expect(validShareId('abc123')).toBe(false);
    expect([2, 1, -1].map(ratingFromScore)).toEqual(['loved', 'liked', 'skip']);
  });
  it('only exposes the explicitly parsed share fields and sender-only counts', () => {
    expect(parseWatchShare({ ...sender, sender_device_id: 'secret' })).toEqual(sender);
    expect(parseWatchShare(friend)).toEqual(friend);
    expect(() => parseWatchShare({ ...friend, replies: sender.replies })).toThrow();
    expect(() => parseWatchShare({ ...sender, replies: { ...sender.replies, seen: -1 } })).toThrow();
    expect(parseWatchShare(null)).toBeNull();
  });
});

describe('watch share RPC adapter', () => {
  it('creates, reads and replies through separate RPCs without poll mutations', async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: sender, error: null }).mockResolvedValueOnce({ data: friend, error: null }).mockResolvedValueOnce({ data: { ...friend, myReply: 'seen' }, error: null });
    const store = createWatchShareStore({ rpc } as unknown as SupabaseClient);
    expect(await store.create({ ...base, name: ' Amit ', take: ' A lovely watch ' })).toEqual(sender);
    expect(rpc).toHaveBeenCalledWith('create_watch_share', { p_title_id: 'panchayat', p_title: 'Panchayat', p_rating: 'loved', p_take: 'A lovely watch', p_name: 'Amit' });
    expect(await store.read(id)).toEqual(friend);
    expect(await store.reply(id, 'seen')).toMatchObject({ myReply: 'seen' });
    expect(rpc.mock.calls.map(call => call[0])).toEqual(['create_watch_share', 'read_watch_share', 'reply_watch_share']);
  });
  it('does not write invalid input or read malformed links, and reports missing migrations', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST202' } });
    const store = createWatchShareStore({ rpc } as unknown as SupabaseClient);
    await expect(store.create({ ...base, take: 'x'.repeat(81) })).rejects.toMatchObject({ kind: 'invalid' });
    expect(await store.read('bad')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    await expect(store.create(base)).rejects.toMatchObject({ kind: 'setup' });
    await expect(store.read(id)).rejects.toMatchObject({ kind: 'setup' });
  });
});
