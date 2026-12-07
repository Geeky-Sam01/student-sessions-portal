'use client';

import { useRef, useState } from 'react';

export function ImagePreview({ id, title }: { id: number; title: string }) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2"><button className="btn-secondary" onClick={() => setScale((v) => Math.min(5, v * 1.25))}>Zoom in</button><button className="btn-secondary" onClick={() => setScale((v) => Math.max(.25, v / 1.25))}>Zoom out</button><button className="btn-secondary" onClick={() => { setScale(1); setOffset({ x: 0, y: 0 }); }}>Reset</button><span className="muted self-center">Drag to pan · {Math.round(scale * 100)}%</span></div>
    <div className="overflow-hidden rounded-xl border border-white/10 bg-black/20" style={{ height: 'min(70vh, 760px)', touchAction: 'none', cursor: 'grab' }} onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (drag.current) setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y }); }} onPointerUp={() => { drag.current = null; }} onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setScale((v) => Math.max(.25, Math.min(5, v * (e.deltaY < 0 ? 1.1 : .9)))); } }}>
      {/* Images are served inline through the authenticated route; no storage URL is exposed. */}
      <img draggable={false} alt={title} src={`/api/resources/${id}/file`} className="h-full w-full select-none object-contain" style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }} />
    </div>
  </div>;
}
