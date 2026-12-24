import type { Metadata } from 'next';
import { WatchSharePage } from '@/components/watch-share-page';
import { readWatchPreview, watchPreviewMetadata } from '@/lib/watch-shares/preview';

type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return watchPreviewMetadata(id, await readWatchPreview(id));
}
export default async function SharedWatch({ params }: Props) {
  return <WatchSharePage id={(await params).id}/>;
}
