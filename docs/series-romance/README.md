# Romance and series discovery

Historical snapshot from the discovery PR (before the five Kannada films and six romance additions). For the current counts and source evidence, see [Romance and series catalogue additions](../romance-series-additions.md).

Counts from the then-unchanged India sample catalogue, restricted to titles with an original-audio stream or free offer (`canPickTonight`). Counts are by original language; each title is counted once in each relevant column. Romance is based on the Romance genre, not a mood tag.

| Original language | Watchable Romance | Watchable series |
| --- | ---: | ---: |
| Hindi | 3 | 5 |
| English | 0 | 3 |
| Tamil | 1 | 0 |
| Telugu | 1 | 0 |
| Malayalam | 2 | 0 |
| Kannada | 0 | 0 |
| Bengali | 0 | 0 |
| Marathi | 1 | 0 |
| **Total** | **8** | **8** |

None of the available series has the Romance genre. The Bengali Romance title *Praktan* is marked unavailable and excluded. No catalogue entries or streaming availability were changed. Availability remains the existing illustrative catalogue, not newly verified live offers.

The Home row uses the existing selected-language and free-only eligibility rules; services with original-audio included access rank first, then rating and ID. Fewer than three eligible series means no row. Search is not restricted to selected languages (as before); choosing Movies or Series before typing browses that available format. Search also filters person filmographies. The catalogue audit and direct title routes still surface the stored availability information.

## Screenshots (390px mobile viewport)

- [Home: Romance and Series to start](home.jpg)
- [Home: focused series row with service labels](home-series-row.jpg)
- [Romance mood with Movies filter](romance-movies.jpg)
- [Romance mood with honest empty Series state](romance-series-empty.jpg)
- [Mood filtered to Series](mood-series.jpg)
- [Search: Series browse](search-series.jpg)
- [Search: Movies results](search-movies.jpg)

## Verification

Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. The disposable browser regression is `scripts/verify-series-romance.mjs` (uses the external Playwright setup from the existing poll browser checks).
