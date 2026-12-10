import { loadBarColor, type LoadMeter } from '@shared/loadMeter';

export function LoadTrack(props: { meter: LoadMeter; className?: string; drawn?: boolean; bare?: boolean }) {
  const shown = props.drawn !== false;
  const width =
    shown && props.meter.hasPoints
      ? `${Math.min(100, Math.max(0, props.meter.fill * 100))}%`
      : '0%';
  return (
    <span
      className={`block bg-white ${props.bare ? '' : 'shadow-[0_0_0_1px_rgba(15,23,42,0.16)]'} ${props.className || ''}`}
      aria-hidden
    >
      <span className="block h-full overflow-hidden">
        <span
          data-load-fill=""
          className="block h-full"
          style={{
            width,
            backgroundColor: loadBarColor(props.meter.meanRemaining),
            transition: props.drawn ? 'width 420ms ease' : 'none',
          }}
        />
      </span>
    </span>
  );
}
