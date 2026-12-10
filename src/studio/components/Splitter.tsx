import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/utils";

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  /** One arrow-key press. */
  step: number;
  /** Double-click goes back to this. */
  initial: number;
  /** How many units one pixel of pointer movement is (read when a drag starts). */
  perPixel(): number;
  onChange(value: number): void;
  /** A drag started (true) or ended (false); iframes must not eat the pointer meanwhile. */
  onDrag?(dragging: boolean): void;
  /** Always show the hairline (between two panes that touch). */
  line?: boolean;
}

/** A vertical divider to drag, or to move with the arrow keys (Home/End for the ends). */
export function Splitter({ label, value, min, max, step, initial, perPixel, onChange, onDrag, line }: Props) {
  const drag = useRef<{ x: number; v: number; k: number }>(undefined);
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Math.round(v))));

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, v: value, k: perPixel() };
    onDrag?.(true);
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    drag.current = undefined;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    onDrag?.(false);
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const to = { ArrowLeft: value - step, ArrowRight: value + step, Home: min, End: max }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    set(to);
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={(e) => drag.current && set(drag.current.v + (e.clientX - drag.current.x) * drag.current.k)}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => set(initial)}
      onKeyDown={key}
      className="group relative z-10 flex w-3 shrink-0 cursor-col-resize touch-none justify-center outline-none"
    >
      <span
        className={cn(
          "w-px transition-colors group-hover:bg-primary/60 group-focus-visible:w-0.5 group-focus-visible:bg-primary group-active:bg-primary",
          line ? "bg-border" : "bg-transparent",
        )}
      />
    </div>
  );
}
