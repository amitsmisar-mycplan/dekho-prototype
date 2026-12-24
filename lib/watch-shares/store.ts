import type { SupabaseClient } from '@supabase/supabase-js';
import { cloudPollsEnabled } from '@/lib/polls/config';
import { validShareId, isWatchReply, validShareInput, trimShareInput, parseWatchShare, type ShareInput, type WatchReply } from './model';

export type ShareServiceError = 'setup' | 'limit' | 'invalid' | 'network';
export class WatchShareError extends Error {
  constructor(readonly kind: ShareServiceError) { super(kind); }
}
function serviceError(error: { code?: string; message?: string }) {
  if (['PGRST202', '42P01', '42883'].includes(error.code ?? '')) return new WatchShareError('setup');
  if (error.code === 'P0001' && error.message?.includes('limit')) return new WatchShareError('limit');
  if (error.code === '22023' || error.code === 'P0001') return new WatchShareError('invalid');
  return new WatchShareError('network');
}
export function createWatchShareStore(client: Pick<SupabaseClient, 'rpc'>) {
  async function rpc(name: string, args: Record<string, unknown>) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw serviceError(error);
    try { return parseWatchShare(data); } catch { throw new WatchShareError('network'); }
  }
  return {
    async create(input: ShareInput) {
      if (!validShareInput(input)) throw new WatchShareError('invalid');
      const { titleId, title, rating, take, name } = trimShareInput(input);
      const share = await rpc('create_watch_share', { p_title_id: titleId, p_title: title, p_rating: rating, p_take: take, p_name: name });
      if (!share?.isSender) throw new WatchShareError('network');
      return share;
    },
    async read(id: string) { return validShareId(id) ? rpc('read_watch_share', { p_id: id }) : null; },
    async reply(id: string, reply: WatchReply) {
      if (!validShareId(id) || !isWatchReply(reply)) throw new WatchShareError('invalid');
      const share = await rpc('reply_watch_share', { p_id: id, p_reply: reply });
      if (!share || share.myReply !== reply || share.isSender) throw new WatchShareError('network');
      return share;
    },
  };
}
async function adapter() {
  if (!cloudPollsEnabled) throw new WatchShareError('setup');
  return createWatchShareStore((await import('@/lib/polls/supabase')).getSupabaseClient());
}
export const watchShareStore = {
  async create(input: ShareInput) { return (await adapter()).create(input); },
  async read(id: string) { return validShareId(id) ? (await adapter()).read(id) : null; },
  async reply(id: string, reply: WatchReply) { return (await adapter()).reply(id, reply); },
};
