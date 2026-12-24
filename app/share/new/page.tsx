import { WatchShareForm } from '@/components/watch-share-form';
import { dataSource } from '@/lib/data';
import { isWatchRating } from '@/lib/watch-shares/model';
export default async function NewWatchShare({ searchParams }: { searchParams: Promise<{ title?: string; rating?: string }> }) {
  const { title, rating } = await searchParams;
  const initial = typeof title === 'string' && title.length <= 100 ? await dataSource.getTitle(title) : null;
  return <WatchShareForm initialTitle={initial} initialRating={isWatchRating(rating) && initial ? rating : null}/>;
}
