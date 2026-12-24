export const languages = ['Hindi', 'English', 'Tamil', 'Telugu', 'Malayalam', 'Kannada', 'Bengali', 'Marathi'] as const;
export type Language = typeof languages[number];
export const moods = ['Laugh', 'Edge-of-seat', 'Family', 'Feel-good', 'Mind-bender', 'Drama night', 'Romance'] as const;
export type Mood = typeof moods[number];
export type TitleFilter = 'all' | 'movie' | 'series';
export type OfferType = 'stream' | 'rent' | 'buy' | 'free';
export interface Provider { languageAffinity?: Language[]; id: string; name: string; color: string; homepageUrl: string; verifiedAt: string | null }
export interface Offer { ads?: boolean; languages?: Language[]; providerId: string; type: OfferType; priceInr?: number; deepLink?: string; verifiedAt: string | null }
export interface Title {
  sourceUrl?: string;
  availabilityNote?: 'check';
  verifiedAt?: string | null;
  availability?: 'unavailable' | 'rentOnly';
  otherSources?: { name: string; note: string; verifiedAt: string }[];
  id: string;
  slug: string;
  title: string;
  aliases: string[];
  /** ID of the original; reverse links are derived, not circular. */
  remakeOf?: string;
  /** ID of the preceding film; reverse links are derived. */
  sequelOf?: string;
  type: 'movie' | 'series';
  year: number;
  runtimeMin?: number;
  seasons?: number;
  languages: Language[];
  originalLanguage: Language;
  genres: string[];
  cast: string[];
  director: string;
  synopsis: string;
  tmdbRating: number;
  tmdbRatingIllustrative?: true;
  certification: string;
  posterPath: string | null;
  backdropPath: string | null;
  palette: [string, string];
  moods: Mood[];
  providers: Offer[];
}
export interface CatalogData {
  version: number;
  region: 'IN';
  illustrative: true;
  disclaimer: string;
  titles: Title[];
}
export type CatalogInfo = Omit<CatalogData, 'titles'> & { titleCount: number };
export interface UserPrefs { freeOnly?: boolean; services?: readonly string[]; languages?: readonly string[] }
export interface SimilarTitle { title: Title; score: number; because: string }
export interface ProviderOffer extends Offer { provider: Provider; deepLink: string; onYourServices: boolean }
export interface DataSource {
  searchTitles(query: string): Promise<Title[]>;
  getTitle(slug: string): Promise<Title | null>;
  getSimilar(id: string, limit?: number): Promise<SimilarTitle[]>;
  getProviders(id: string, userServices?: readonly string[]): Promise<ProviderOffer[]>;
  getMoodPicks(mood: Mood, userPrefs?: UserPrefs, limit?: number, filter?: TitleFilter): Promise<Title[]>;
  listTitles(): Promise<Title[]>;
  listProviders(): Promise<Provider[]>;
  getCatalogInfo(): Promise<CatalogInfo>;
}
