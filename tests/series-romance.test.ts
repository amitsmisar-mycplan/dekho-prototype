import { describe, expect, it } from 'vitest';
import { canPickTonight, dataSource, hasAdsOffer, languages } from '@/lib/data';
import { peopleMatches, searchPicks, seriesToStart, onServices } from '@/lib/discovery';
import { defaultPreferences } from '@/lib/preferences';

describe('Romance and title format discovery', () => {
  it('derives Romance from the existing genre, not mood tags; excludes blocked titles', async () => {
    const titles = await dataSource.listTitles();
    const expected = titles.filter(t => canPickTonight(t) && t.genres.includes('Romance'));
    const actual = await dataSource.getMoodPicks('Romance', {}, titles.length);
    expect(actual.map(t => t.id).sort()).toEqual(expected.map(t => t.id).sort());
    expect(actual).toHaveLength(16);
    expect(actual.every(t => t.genres.includes('Romance') && canPickTonight(t))).toBe(true);
    expect(actual.some(t => t.id === 'praktan')).toBe(false);
    expect(actual.some(t => !t.moods.includes('Romance'))).toBe(true);
    expect((await dataSource.getMoodPicks('Romance', { languages: ['Malayalam'] }, 8)).map(t => t.id).sort()).toEqual(['kumbalangi-nights', 'premam']);
    expect((await dataSource.getMoodPicks('Romance', { freeOnly: true }, 8)).every(hasAdsOffer)).toBe(true);
    expect((await dataSource.getMoodPicks('Romance', {}, titles.length, 'series')).map(t => t.id).sort()).toEqual(['bandish-bandits', 'finding-her-edge', 'little-things', 'mismatched', 'permanent-roommates']);
    expect(await dataSource.getMoodPicks('Romance', { languages: ['Kannada'] }, titles.length, 'series')).toEqual([]);
  });

  it('filters mood results before the four-pick limit and retains preference ranking', async () => {
    const all = await dataSource.getMoodPicks('Laugh', {}, (await dataSource.getCatalogInfo()).titleCount, 'all');
    for (const filter of ['movie', 'series'] as const) {
      const picks = await dataSource.getMoodPicks('Laugh', {}, 2, filter);
      expect(picks.map(t => t.id)).toEqual(all.filter(t => t.type === filter).slice(0, 2).map(t => t.id));
      expect(picks).toHaveLength(2);
    }
    const picks = await dataSource.getMoodPicks('Edge-of-seat', { languages: ['Hindi'], services: ['prime-video'] }, 4, 'series');
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.every(t => t.type === 'series' && t.languages.includes('Hindi') && canPickTonight(t))).toBe(true);
    expect(picks.some(t => onServices(t, ['prime-video']))).toBe(true);
    expect(onServices(picks[0], ['prime-video']) || hasAdsOffer(picks[0])).toBe(true);
  });

  it('prioritises services within selected languages and hides sparse or free-only rows', async () => {
    const titles = await dataSource.listTitles();
    const prefs = { ...defaultPreferences(), services: ['prime-video'], languages: ['Hindi'] };
    const row = seriesToStart(titles, prefs);
    expect(row).toHaveLength(9);
    expect(row.every(t => t.type === 'series' && t.languages.includes('Hindi') && canPickTonight(t))).toBe(true);
    expect(row.slice(0, 3).every(t => onServices(t, prefs.services))).toBe(true);
    expect(seriesToStart(titles, { ...prefs, languages: ['English'] })).toHaveLength(4);
    expect(seriesToStart(titles, { ...prefs, languages: ['Tamil'] })).toEqual([]);
    expect(seriesToStart(row.slice(0, 2), prefs)).toEqual([]);
    expect(seriesToStart(row.slice(0, 3), prefs)).toHaveLength(3);
    expect(seriesToStart(titles, { ...prefs, freeOnly: true })).toEqual([]);
    expect(seriesToStart(titles, { ...prefs, languages: [] })).toHaveLength(13);
  });

  it('applies search format and availability to both matched titles and people filmographies', async () => {
    const titles = await dataSource.listTitles();
    const found = await dataSource.searchTitles('Neena Gupta');
    expect(searchPicks(found, false, 'movie').map(t => t.id)).toEqual(['badhaai-ho']);
    expect(searchPicks(found, false, 'series').map(t => t.id)).toEqual(['panchayat']);
    expect(peopleMatches(searchPicks(titles, false, 'series'), 'Neena Gupta')[0].titles.map(t => t.id)).toEqual(['panchayat']);
    expect(peopleMatches(searchPicks(titles, false, 'movie'), 'Neena Gupta')[0].titles.map(t => t.id)).toEqual(['badhaai-ho']);
    const blocked = await dataSource.searchTitles('Praktan');
    expect(blocked.some(t => t.id === 'praktan')).toBe(true); // catalogue audit remains complete
    expect(searchPicks(blocked, false).some(t => t.id === 'praktan')).toBe(false);
    expect(searchPicks(titles, false, 'series')).toHaveLength(13);
    expect(searchPicks(titles, true, 'all').every(hasAdsOffer)).toBe(true);
    expect(searchPicks(titles, false).every(canPickTonight)).toBe(true);
  });

  it('records the original-language catalogue gaps used in the PR', async () => {
    const titles = (await dataSource.listTitles()).filter(canPickTonight);
    expect(Object.fromEntries(languages.map(language => {
      const rows = titles.filter(t => t.originalLanguage === language);
      return [language, [rows.filter(t => t.genres.includes('Romance')).length, rows.filter(t => t.type === 'series').length]];
    }))).toEqual({ Hindi: [7, 9], English: [2, 4], Tamil: [1, 0], Telugu: [1, 0], Malayalam: [2, 0], Kannada: [2, 0], Bengali: [0, 0], Marathi: [1, 0] });
  });
});
