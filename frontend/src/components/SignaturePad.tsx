'use client';

import { useEffect, useRef, useState } from 'react';

/** The API accepts signature data URLs up to 60,000 characters; stay well under it. */
const MAX_CHARS = 50_000;
/** The cheque shows the signature in a slot about 240×52, so this is plenty sharp. */
const OUT_MAX_W = 480;
const OUT_MAX_H = 120;
const PAD = 10;

/**
 * Draw-your-signature canvas. Emits a small PNG data URL (cropped to the ink and scaled to the
 * cheque's signature slot), or null when cleared. The pad can be any size on screen; the saved
 * image is always small, so a big laptop screen never produces a "signature too large" error.
 */
export function SignaturePad({ onChange, hint = 'Sign here', className = 'h-[52px]' }: { onChange: (png: string | null) => void; hint?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const bounds = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  // Match the canvas bitmap to its on-screen size so strokes are never stretched. Re-measured
  // whenever the pad changes size (layout settling, rotating a phone, resizing a window), as long
  // as nothing is drawn yet, so a signature is never squashed or cut off.
  const fit = () => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || c.clientWidth === 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr);
    const h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    ctx.lineWidth = 3 * dpr;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#122315';
  };

  useEffect(() => {
    fit();
    const c = ref.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!bounds.current) fit();
    });
    ro.observe(c);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };

  const grow = (x: number, y: number) => {
    const b = bounds.current;
    bounds.current = b
      ? { x0: Math.min(b.x0, x), y0: Math.min(b.y0, y), x1: Math.max(b.x1, x), y1: Math.max(b.y1, y) }
      : { x0: x, y0: y, x1: x, y1: y };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    if (!bounds.current) fit();
    const { x, y } = pos(e);
    grow(x, y);
    const ctx = ref.current!.getContext('2d')!;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const { x, y } = pos(e);
    grow(x, y);
    const ctx = ref.current!.getContext('2d')!;
    ctx.lineTo(x, y);
    ctx.stroke();
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    setEmpty(false);
    onChange(exportSmall());
  };

  /** Crop to the ink, fit it into the cheque's slot size, and shrink further if still too big. */
  const exportSmall = (): string | null => {
    const c = ref.current!;
    const b = bounds.current;
    if (!b) return null;
    const lw = c.getContext('2d')!.lineWidth;
    const sx = Math.max(0, Math.floor(b.x0 - lw - PAD));
    const sy = Math.max(0, Math.floor(b.y0 - lw - PAD));
    const sw = Math.min(c.width, Math.ceil(b.x1 + lw + PAD)) - sx;
    const sh = Math.min(c.height, Math.ceil(b.y1 + lw + PAD)) - sy;
    let scale = Math.min(1, OUT_MAX_W / sw, OUT_MAX_H / sh);
    for (let i = 0; i < 6; i++) {
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(sw * scale));
      out.height = Math.max(1, Math.round(sh * scale));
      const o = out.getContext('2d')!;
      o.imageSmoothingQuality = 'high';
      o.drawImage(c, sx, sy, sw, sh, 0, 0, out.width, out.height);
      const url = out.toDataURL('image/png');
      if (url.length <= MAX_CHARS) return url;
      scale *= 0.75;
    }
    return null;
  };

  const clear = () => {
    const c = ref.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    bounds.current = null;
    fit();
    setEmpty(true);
    onChange(null);
  };

  return (
    <div className={`relative ${className}`}>
      {/* signing line, like the one on the cheque */}
      <span aria-hidden className="pointer-events-none absolute inset-x-6 bottom-[28%] border-b-[1.5px] border-dashed border-green-900/25" />
      <span aria-hidden className="pointer-events-none absolute bottom-[28%] left-6 translate-y-1/2 font-serif text-lg text-green-900/30">×</span>
      <canvas
        ref={ref}
        aria-label="Signature pad: draw your signature"
        className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={up}
      />
      {empty && (
        <span className="pointer-events-none absolute inset-0 grid place-items-center text-sm italic text-green-900/40">{hint}</span>
      )}
      {!empty && (
        <button
          type="button"
          onClick={clear}
          className="absolute right-2 top-2 rounded-full bg-green-900 px-3 py-1.5 text-xs font-bold text-cream-100 hover:bg-green-700"
        >
          Clear
        </button>
      )}
    </div>
  );
}
