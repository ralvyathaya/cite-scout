import { useState } from 'react';
import { Globe, Languages } from 'lucide-react';
import { countryName, languageName, parseMarketId } from '../../shared/markets';
import { cn } from '../lib/utils';

/** Static flag file for an ISO 3166-1 code, or null for anything that is not two letters. */
function flagSrc(country: string): string | null {
  return /^[A-Za-z]{2}$/u.test(country) ? `/flags/${country.toLowerCase()}.svg` : null;
}

/**
 * A 20x15 px flag from public/flags (flag-icons, MIT). Emoji flags show as letters on Windows,
 * so the app uses image files instead. Decorative: the country name is always written next to it.
 * Unknown codes and files that fail to load show a small neutral globe.
 */
export function CountryFlag({ country, className }: { country: string; className?: string }) {
  const src = flagSrc(country);
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src)
    return (
      <Globe
        className={cn('size-3.5 shrink-0 text-muted-foreground', className)}
        aria-hidden="true"
        data-flag-fallback=""
      />
    );
  return (
    <img
      key={src}
      src={src}
      alt=""
      aria-hidden="true"
      width={20}
      height={15}
      loading="lazy"
      decoding="async"
      className={cn('h-[15px] w-5 shrink-0 object-cover', className)}
      onError={() => {
        setFailed(src);
      }}
    />
  );
}

/**
 * One market as flag, country, a soft separator, the Languages icon and the language,
 * then "Main" for the main market. Its text reads "United States · English" for assistive tech.
 */
export function MarketName({
  id,
  primary = false,
  className,
}: {
  id: string;
  primary?: boolean;
  className?: string;
}) {
  const market = parseMarketId(id);
  if (!market) return <span className={className}>{id}</span>;
  return (
    <span
      className={cn('inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5', className)}
      data-market={id}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <CountryFlag country={market.country} />
        <span className="min-w-0 break-words">{countryName(market.country)}</span>
      </span>
      <span className="text-muted-foreground">·</span>
      <span className="inline-flex min-w-0 items-center gap-1">
        <Languages className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 break-words">{languageName(market.language)}</span>
      </span>
      {primary && <span className="text-muted-foreground">Main</span>}
    </span>
  );
}
