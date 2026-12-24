import { watchShareCopy } from '@/.generated/copy/watchShare';
import { formatCopy } from '@/lib/copy';
import type { Metadata } from 'next';
import { WatchSharePage } from '@/components/watch-share-page';
export const metadata: Metadata = { title: formatCopy(watchShareCopy.metadata_title), description: formatCopy(watchShareCopy.metadata_description) };
export default async function SharedWatch({ params }: { params: Promise<{ id: string }> }) {
  return <WatchSharePage id={(await params).id}/>;
}
