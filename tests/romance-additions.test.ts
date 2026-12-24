import { describe, expect, it } from 'vitest';
import { canPickTonight, dataSource, hasAdsOffer, JsonDataSource } from '@/lib/data';

const date = '2026-12-24';
const additions = [
  ['people-we-meet-on-vacation', 'movie', 2026, 117, 'English', 'netflix', ['Romance', 'Comedy'], 'https://www.netflix.com/in/title/81764371'],
  ['finding-her-edge', 'series', 2026, 1, 'English', 'netflix', ['Romance', 'Drama', 'Sport'], 'https://www.justwatch.com/in/tv-show/finding-her-edge'],
  ['bandish-bandits', 'series', 2020, 2, 'Hindi', 'prime-video', ['Romance', 'Drama', 'Music'], 'https://www.justwatch.com/in/tv-show/bandish-bandits'],
  ['permanent-roommates', 'series', 2014, 3, 'Hindi', 'prime-video', ['Romance', 'Comedy'], 'https://www.justwatch.com/in/tv-show/permanent-roommates/season-1'],
  ['little-things', 'series', 2016, 4, 'Hindi', 'netflix', ['Romance', 'Comedy'], 'https://www.justwatch.com/in/tv-show/little-things/season-4'],
  ['mismatched', 'series', 2020, 3, 'Hindi', 'netflix', ['Romance', 'Drama'], 'https://www.justwatch.com/in/tv-show/mismatched'],
] as const;

describe('December 24 romance additions', () => {
  it.each(additions)('records %s with the specified metadata and one verified stream offer', async (id, type, year, length, language, provider, genres, sourceUrl) => {
    const title = (await dataSource.getTitle(id))!;
    expect(title).toMatchObject({ id, slug: id, type, year, languages: [language], originalLanguage: language, genres, sourceUrl, verifiedAt: date, tmdbRatingIllustrative: true });
    expect(type === 'movie' ? title.runtimeMin : title.seasons).toBe(length);
    expect(title.cast).toHaveLength(4);
    expect(title.director.trim()).not.toBe('');
    expect(title.providers).toHaveLength(1);
    expect(title.providers[0]).toMatchObject({ providerId: provider, type: 'stream', verifiedAt: date });
    expect(canPickTonight(title)).toBe(true);
    expect(hasAdsOffer(title)).toBe(false);
    expect((await dataSource.searchTitles(title.title)).map(t => t.id)).toContain(id);
  });

  it('keeps the 2014 title valid without relaxing the lower bound further', async () => {
    const info = await dataSource.getCatalogInfo();
    const titles = await dataSource.listTitles();
    const providers = await dataSource.listProviders();
    expect(() => new JsonDataSource({ ...info, titles }, providers)).not.toThrow();
    titles.find(t => t.id === 'permanent-roommates')!.year = 2013;
    expect(() => new JsonDataSource({ ...info, titles }, providers)).toThrow('year');
  });

  it('corrects Stranger Things to five seasons and retains the original dated offer', async () => {
    const title = (await dataSource.getTitle('stranger-things'))!;
    expect(title).toMatchObject({ seasons: 5, verifiedAt: '2026-11-14', providers: [{ providerId: 'netflix', type: 'stream', verifiedAt: '2026-11-14' }] });
    expect((await dataSource.listTitles()).filter(t => t.verifiedAt === date).map(t => t.id).sort()).toEqual(additions.map(row => row[0]).sort());
  });
});
