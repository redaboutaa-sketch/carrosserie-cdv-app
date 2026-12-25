import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";

const WIDTH = 800;
const HEIGHT = 200;

/** Zone de signature au doigt, à la souris ou au stylet. Renvoie une image PNG, ou null tant que rien n’est tracé. */
export function SignaturePad({
  label,
  onChange,
}: {
  label: string;
  onChange: (image: string | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const length = useRef(0);
  const [signed, setSigned] = useState(false);
  const clear = () => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    length.current = 0;
  };
  useEffect(clear, []);
  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / box.width) * WIDTH,
      y: ((e.clientY - box.top) / box.height) * HEIGHT,
    };
  };
  const end = () => {
    if (!last.current) return;
    last.current = null;
    // Un simple point ou un effleurement n’est pas une signature.
    if (length.current < 60) return;
    setSigned(true);
    onChange(canvas.current!.toDataURL("image/png"));
  };
  return (
    <div className="edl-pad">
      <canvas
        ref={canvas}
        width={WIDTH}
        height={HEIGHT}
        aria-label={label}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = at(e);
        }}
        onPointerMove={(e) => {
          const from = last.current;
          if (!from) return;
          const to = at(e);
          const ctx = e.currentTarget.getContext("2d")!;
          ctx.strokeStyle = "#0b1f3f";
          ctx.lineWidth = 3.2;
          ctx.lineCap = ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
          ctx.stroke();
          length.current += Math.hypot(to.x - from.x, to.y - from.y);
          last.current = to;
        }}
        onPointerUp={end}
        onPointerCancel={end}
      />
      {!signed && <span className="edl-pad-hint">Signez ici</span>}
      <button
        type="button"
        className="text-button"
        onClick={() => {
          clear();
          setSigned(false);
          onChange(null);
        }}
      >
        <Eraser size={16} /> Effacer
      </button>
    </div>
  );
}
