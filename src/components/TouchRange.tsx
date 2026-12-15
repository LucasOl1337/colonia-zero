import { useRef } from 'react';

type Props = {
  min: number;
  max: number;
  step: number;
  value: number;
  disabled?: boolean;
  onValue: (value: number) => void;
};

// A camada de toque impede que o range nativo altere o valor já no touchstart.
// O browser continua dono do pan vertical; teclado e mouse mantêm o input nativo.
export function TouchRange({ onValue, ...props }: Props) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  return (
    <span className="cz-track">
      <input type="range" {...props} onChange={(e) => onValue(Number(e.target.value))} />
      <span
        className="cz-touch-track"
        aria-hidden="true"
        onPointerDown={(e) => {
          if (props.disabled || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        }}
        onPointerCancel={() => {
          start.current = null;
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s || s.id !== e.pointerId) return;
          const dx = Math.abs(e.clientX - s.x),
            dy = Math.abs(e.clientY - s.y);
          if (dy > 7 && dy > dx) {
            start.current = null;
            return;
          }
          if (dx < 10 || dx < dy * 1.5) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const f = Math.min(1, Math.max(0, (e.clientX - rect.left - 8) / (rect.width - 16)));
          const value = props.min + Math.round((f * (props.max - props.min)) / props.step) * props.step;
          onValue(Math.min(props.max, Number(value.toFixed(6))));
        }}
        onPointerUp={() => {
          start.current = null;
        }}
        onClick={(e) => e.preventDefault()}
      />
    </span>
  );
}
