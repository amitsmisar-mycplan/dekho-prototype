import type { Title, TitleFilter } from './types';

export function matchesTitleFilter(title: Pick<Title, 'type'>, filter: TitleFilter) {
  return filter === 'all' || title.type === filter;
}
