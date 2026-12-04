import { signalEnvelope } from './motion';
import type { MotionSignal } from './motion';

export function MotionLayer({ signal, frame, width, height }: {
  signal: MotionSignal; frame: number; width: number; height: number;
}) {
  const { entry, opacity, offset } = signalEnvelope(signal, frame);
  const { card, marker, kind, unit } = signal;
  const dash = signal.preset === 'promo'
    ? { pathLength: 1, strokeDasharray: 1, strokeDashoffset: 1 - entry } : undefined;
  const segments = marker ? [...marker.brackets, ...(marker.leader ? [marker.leader] : [])] : [];
  const path = segments.map(([a, b]) => `M${a.x} ${a.y} L${b.x} ${b.y}`).join(' ');
  return <div className="motion-layer" data-motion={kind} style={{ opacity }} aria-hidden="true">
    {marker && <svg className="stage-vector" viewBox={`0 0 ${width} ${height}`}>
      <path className="motion-draw" d={path} stroke={marker.support} strokeWidth={marker.stroke + 4 * unit}
        strokeLinecap="round" fill="none" {...dash} />
      <path className="motion-draw" d={path} stroke={marker.ink} strokeWidth={marker.stroke}
        strokeLinecap="round" fill="none" {...dash} />
    </svg>}
    {card && <div className={`motion-card motion-card-${kind}`} style={{
      left: card.box.x, top: card.box.y, width: card.box.width, height: card.box.height,
      background: card.background, color: card.foreground, fontSize: card.font, gap: 14 * unit,
      borderRadius: 18 * unit, padding: `0 ${20 * unit}px`, borderLeft: `${8 * unit}px solid ${card.accent}`,
      transform: kind === 'chapter' && signal.preset === 'promo' ? `translateY(${offset}px)` : undefined,
    }}>
      {kind === 'confirmation' && <svg className="motion-confirmation-icon" width={38 * unit} height={38 * unit}
        viewBox="0 0 38 38" fill="none">
        <path className="motion-draw" d="M7 19l8 8 16-16" stroke="currentColor" strokeWidth={4.5}
          strokeLinecap="round" strokeLinejoin="round" {...dash} />
      </svg>}
      <div className="motion-card-copy">{card.text}</div>
    </div>}
  </div>;
}
