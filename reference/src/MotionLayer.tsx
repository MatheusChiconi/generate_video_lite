import { signalEnvelope, traceAnchor } from './motion';
import type { TraceSignal, UnderlineSignal } from './motion';
import type { Rect } from './types';

export function MotionTrace({ signal, focus, frame, width, height }: {
  signal: TraceSignal; focus: Rect; frame: number; width: number; height: number;
}) {
  const { entry, opacity } = signalEnvelope(signal, frame);
  const { x, y, angle } = traceAnchor(focus, signal.side, signal.length, signal.unit);
  const dash = signal.preset === 'promo'
    ? { strokeDasharray: signal.length, strokeDashoffset: signal.length * (1 - entry) }
    : undefined;
  const path = `M0 0 H${signal.length}`;
  return <svg className="stage-vector motion-trace" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    <g transform={`translate(${x} ${y}) rotate(${angle})`} opacity={opacity}>
      <path d={path} stroke={signal.support} strokeWidth={4 * signal.unit} fill="none" {...dash} />
      <path d={path} stroke={signal.ink} strokeWidth={2 * signal.unit} fill="none" {...dash} />
    </g>
  </svg>;
}

export function SectionUnderline({ signal, frame }: { signal: UnderlineSignal; frame: number }) {
  const { opacity } = signalEnvelope(signal, frame);
  return <i className="motion-underline" aria-hidden="true" style={{
    width: `${signal.share * 100}%`,
    height: Math.min(4, 4 * signal.unit),
    opacity,
    background: `linear-gradient(${signal.support} 25%, ${signal.ink} 25% 75%, ${signal.support} 75%)`,
  }} />;
}
