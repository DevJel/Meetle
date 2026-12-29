import type { PlatformId } from '../types/meetle.ts';
import { getPlatformMeta } from '../lib/platforms.ts';
import { PlatformSvgIcon } from './MeetleIcons.tsx';

export function PlatformIcon({
  platform,
  size = 15,
  className = '',
  inheritColor = false,
}: {
  platform: PlatformId | string;
  size?: number;
  className?: string;
  inheritColor?: boolean;
}) {
  const meta = getPlatformMeta(platform);
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={inheritColor ? undefined : { color: meta.color }}
    >
      <PlatformSvgIcon platform={meta.id} size={size} />
    </span>
  );
}

export function PlatformBadge({
  platform,
  compact = false,
}: {
  platform: PlatformId | string;
  compact?: boolean;
}) {
  const meta = getPlatformMeta(platform);
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md font-semibold ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
      style={{
        backgroundColor: `${meta.color}16`,
        color: meta.color,
      }}
    >
      <PlatformSvgIcon platform={meta.id} size={compact ? 12 : 14} />
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
}

export function PlatformMonogram({
  platform,
  size = 'md',
}: {
  platform: PlatformId;
  size?: 'sm' | 'md' | 'lg';
}) {
  const meta = getPlatformMeta(platform);
  const px = size === 'sm' ? 32 : size === 'lg' ? 46 : 40;
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center"
      style={{ color: meta.color }}
      aria-label={meta.label}
    >
      <PlatformSvgIcon platform={platform} size={px} variant="tile" />
    </span>
  );
}
