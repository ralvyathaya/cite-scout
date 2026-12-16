# Country flags

4:3 SVG flags from [flag-icons](https://github.com/lipis/flag-icons) 7.8.0 by Panayiotis Lipiridis, MIT license (see `LICENSE` in this folder). Files are unchanged.

Only the countries in `src/shared/markets.ts` (`COUNTRY_LANGUAGE_SOURCE`) are copied, one file per lower-case ISO 3166-1 code. `src/client/components/CountryFlag.tsx` loads them as static `<img>` files, so the app bundle does not grow and no CDN is called at runtime. A country without a file shows a neutral globe.

When a country is added to the market list, copy `flags/4x3/<code>.svg` from the same flag-icons release here. `tests/unit/country-flag.test.ts` fails until it is present.
