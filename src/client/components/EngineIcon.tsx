import type { GeoEngine } from '../../shared/geo';
import { cn } from '../lib/utils';

const assets: Record<GeoEngine, string> = {
  claude_web_search: 'claude',
  perplexity: 'perplexity',
  openai_web_search: 'openai',
  google_aio: 'google',
  chatgpt_search: 'openai',
  bing_copilot: 'copilot',
};

export function EngineIcon({
  engine,
  className,
  tile = false,
}: {
  engine: GeoEngine;
  className?: string;
  tile?: boolean;
}) {
  const icon = (
    <img
      src={`/engines/${assets[engine]}.svg`}
      className={cn('shrink-0 object-contain', tile ? 'size-[18px]' : 'size-5', className)}
      width={20}
      height={20}
      alt=""
      aria-hidden="true"
    />
  );
  // The tile is a transparent 32px slot that keeps rows aligned; it draws no frame.
  return tile ? (
    <span className="grid size-8 shrink-0 place-items-center" data-engine-slot="">
      {icon}
    </span>
  ) : (
    icon
  );
}
