export const watchRatings = ['loved', 'liked', 'skip'] as const;
export type WatchRating = typeof watchRatings[number];
export const watchReplies = ['will_watch', 'seen', 'not_for_me'] as const;
export type WatchReply = typeof watchReplies[number];
export type ShareInput = { titleId: string | null; title: string; rating: WatchRating; take: string; name: string };
export type ReplyCounts = Record<WatchReply, number>;
export type WatchShare = ShareInput & { id: string; isSender: boolean; myReply: WatchReply | null; replies: ReplyCounts | null };

export const validShareId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
export const isWatchRating = (value: unknown): value is WatchRating => watchRatings.includes(value as WatchRating);
export const isWatchReply = (value: unknown): value is WatchReply => watchReplies.includes(value as WatchReply);
const oneLine = (value: unknown, max: number, required = false): value is string => typeof value === 'string' && value.length <= max && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value) && (!required || value.trim().length > 0);
export function validShareInput(input: ShareInput) {
  return (input.titleId === null || (typeof input.titleId === 'string' && /^[a-z0-9-]{1,100}$/.test(input.titleId))) &&
    oneLine(input.title, 160, true) && isWatchRating(input.rating) && oneLine(input.take, 80) && oneLine(input.name, 40);
}
export function trimShareInput(input: ShareInput): ShareInput {
  return { titleId: input.titleId, title: input.title.trim(), rating: input.rating, take: input.take.trim(), name: input.name.trim() };
}
export function parseWatchShare(value: unknown): WatchShare | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object') throw new Error('Invalid share response');
  const row = value as WatchShare;
  if (!validShareId(row.id) || !validShareInput(row) || typeof row.isSender !== 'boolean' ||
      (row.myReply !== null && !isWatchReply(row.myReply)) ||
      (row.isSender ? row.myReply !== null || !row.replies || !watchReplies.every(r => Number.isSafeInteger(row.replies?.[r]) && row.replies![r] >= 0) : row.replies !== null)) throw new Error('Invalid share response');
  return { ...trimShareInput(row), id: row.id, isSender: row.isSender, myReply: row.myReply, replies: row.isSender ? { will_watch: row.replies!.will_watch, seen: row.replies!.seen, not_for_me: row.replies!.not_for_me } : null };
}
const sentence = (value: string) => /[.!?…]$/u.test(value) ? value : `${value}.`;
export function watchShareMessage(input: ShareInput, link: string) {
  const subject = input.name.trim() || 'I';
  const title = input.title.trim();
  const first = input.rating === 'skip' ? `${subject} would skip ${title}` : `${subject} ${input.rating === 'loved' ? 'loved' : 'liked'} ${title}`;
  return [sentence(first), input.take.trim() ? sentence(input.take.trim()) : '', link].filter(Boolean).join(' ');
}
function publicShareLink(id: string, origin: string) {
  if (!validShareId(id)) throw new Error('Invalid share link');
  return new URL(`/share/${id}`, origin).href;
}
const whatsappLink = (message: string) => `https://wa.me/?text=${encodeURIComponent(message)}`;
export function shareLinks(input: ShareInput, id: string, origin: string) {
  const link = publicShareLink(id, origin);
  return { link, whatsappHref: whatsappLink(watchShareMessage(input, link)) };
}
export function replyWhatsAppHref(reply: WatchReply, title: string, id: string, origin: string) {
  const link = publicShareLink(id, origin);
  const messages: Record<WatchReply, string> = {
    will_watch: `Adding ${title} to my list 🍿 ${link}`,
    seen: `I've seen ${title} too! ${link}`,
    not_for_me: `${title} isn't really my thing, but thanks! ${link}`,
  };
  return whatsappLink(messages[reply]);
}
export const ratingFromScore = (score: number): WatchRating => score === 2 ? 'loved' : score === 1 ? 'liked' : 'skip';
