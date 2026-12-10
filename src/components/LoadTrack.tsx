import { loadBarColor, type LoadMeter } from '@shared/loadMeter';

export function LoadTrack(props: { meter: LoadMeter; className?: string }) {
  const width = props.meter.hasPoints
    ? `${Math.min(100, Math.max(0, props.meter.fill * 100))}%`
    : '0%';
  return (
    <span
      className={`block bg-white shadow-[0_0_0_1px_rgba(15,23,42,0.16)] ${props.className || ''}`}
      aria-hidden
    >
      <span className="block h-full overflow-hidden">
        <span
          className="block h-full"
          style={{ width, backgroundColor: loadBarColor(props.meter.meanRemaining) }}
        />
      </span>
    </span>
  );
}
