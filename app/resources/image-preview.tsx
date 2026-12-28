'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Maximize2, Minimize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

type Point = { x: number; y: number };
type Offset = { x: number; y: number };
type Gesture =
  | { kind: 'pan'; pointerId: number; start: Point; startOffset: Offset }
  | { kind: 'pinch'; startDistance: number; startScale: number; anchor: Point };

const MIN_SCALE = 0.25;
// Bound the rendered image size while allowing detailed inspection of large diagrams.
const MAX_SCALE = 32;
const PINCH_EXPONENT = 2;

function clampScale(value: number) {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, value));
}

export function ImagePreview({ id, title }: { id: number; title: string }) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const scaleRef = useRef(1);
  const offsetRef = useRef<Offset>({ x: 0, y: 0 });
  const canvasRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const safariGestureActive = useRef(false);

  const applyView = useCallback((nextScale: number, nextOffset: Offset) => {
    const clamped = clampScale(nextScale);
    scaleRef.current = clamped;
    offsetRef.current = nextOffset;
    setScale(clamped);
    setOffset(nextOffset);
  }, []);

  const zoomAt = useCallback((nextScale: number, clientPoint?: Point) => {
    const canvas = canvasRef.current;
    const currentScale = scaleRef.current;
    const currentOffset = offsetRef.current;
    const clamped = clampScale(nextScale);
    if (!canvas) {
      applyView(clamped, currentOffset);
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const x = clientPoint ? clientPoint.x - (rect.left + rect.width / 2) : 0;
    const y = clientPoint ? clientPoint.y - (rect.top + rect.height / 2) : 0;
    const contentX = (x - currentOffset.x) / currentScale;
    const contentY = (y - currentOffset.y) / currentScale;
    applyView(clamped, { x: x - contentX * clamped, y: y - contentY * clamped });
  }, [applyView]);

  const startPinch = useCallback(() => {
    const canvas = canvasRef.current;
    const [first, second] = Array.from(pointers.current.values());
    if (!canvas || !first || !second) return;
    const rect = canvas.getBoundingClientRect();
    const midX = (first.x + second.x) / 2 - (rect.left + rect.width / 2);
    const midY = (first.y + second.y) / 2 - (rect.top + rect.height / 2);
    const distance = Math.hypot(first.x - second.x, first.y - second.y);
    const currentScale = scaleRef.current;
    const currentOffset = offsetRef.current;
    gesture.current = {
      kind: 'pinch',
      startDistance: Math.max(distance, 10),
      startScale: currentScale,
      anchor: { x: (midX - currentOffset.x) / currentScale, y: (midY - currentOffset.y) / currentScale },
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let gestureStartScale = scaleRef.current;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (safariGestureActive.current) return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? canvas.clientHeight : 1;
      // Trackpads send two-finger drags as scroll deltas and pinches as Ctrl+wheel.
      if (!event.ctrlKey && !event.metaKey) {
        applyView(scaleRef.current, {
          x: offsetRef.current.x - event.deltaX * unit,
          y: offsetRef.current.y - event.deltaY * unit,
        });
        return;
      }
      const factor = Math.min(1.5, Math.max(1 / 1.5, Math.exp(-event.deltaY * unit * 0.01)));
      zoomAt(scaleRef.current * factor, { x: event.clientX, y: event.clientY });
    };
    const handleGestureStart = (event: Event) => {
      event.preventDefault();
      safariGestureActive.current = true;
      gestureStartScale = scaleRef.current;
    };
    const handleGestureChange = (event: Event) => {
      event.preventDefault();
      const gestureEvent = event as Event & { scale?: number; clientX?: number; clientY?: number };
      const point = typeof gestureEvent.clientX === 'number' && typeof gestureEvent.clientY === 'number'
        ? { x: gestureEvent.clientX, y: gestureEvent.clientY }
        : undefined;
      zoomAt(gestureStartScale * (gestureEvent.scale ?? 1) ** PINCH_EXPONENT, point);
    };
    const handleGestureEnd = (event: Event) => {
      event.preventDefault();
      safariGestureActive.current = false;
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    canvas.addEventListener('gesturestart', handleGestureStart, { passive: false });
    canvas.addEventListener('gesturechange', handleGestureChange, { passive: false });
    canvas.addEventListener('gestureend', handleGestureEnd, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleWheel);
      canvas.removeEventListener('gesturestart', handleGestureStart);
      canvas.removeEventListener('gesturechange', handleGestureChange);
      canvas.removeEventListener('gestureend', handleGestureEnd);
    };
  }, [applyView, zoomAt]);

  useEffect(() => {
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  async function toggleFullscreen() {
    const stage = stageRef.current;
    if (!stage || !document.fullscreenEnabled) return;
    try {
      if (document.fullscreenElement === stage) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      // Fullscreen may be denied by browser or device settings.
    }
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) {
      gesture.current = {
        kind: 'pan',
        pointerId: event.pointerId,
        start: { x: event.clientX, y: event.clientY },
        startOffset: offsetRef.current,
      };
    } else if (pointers.current.size === 2 && !safariGestureActive.current) {
      startPinch();
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (safariGestureActive.current && pointers.current.size >= 2) return;
    const current = gesture.current;
    if (!current) return;

    if (current.kind === 'pan') {
      if (current.pointerId !== event.pointerId) return;
      applyView(scaleRef.current, {
        x: current.startOffset.x + event.clientX - current.start.x,
        y: current.startOffset.y + event.clientY - current.start.y,
      });
      return;
    }

    const canvas = canvasRef.current;
    const [first, second] = Array.from(pointers.current.values());
    if (!canvas || !first || !second) return;
    const rect = canvas.getBoundingClientRect();
    const midX = (first.x + second.x) / 2 - (rect.left + rect.width / 2);
    const midY = (first.y + second.y) / 2 - (rect.top + rect.height / 2);
    const distance = Math.hypot(first.x - second.x, first.y - second.y);
    const nextScale = clampScale(current.startScale * (distance / current.startDistance) ** PINCH_EXPONENT);
    applyView(nextScale, {
      x: midX - current.anchor.x * nextScale,
      y: midY - current.anchor.y * nextScale,
    });
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (pointers.current.size === 1) {
      const [pointerId, point] = Array.from(pointers.current.entries())[0];
      gesture.current = { kind: 'pan', pointerId, start: point, startOffset: offsetRef.current };
    } else if (pointers.current.size === 0) {
      gesture.current = null;
    }
  }

  return (
    <div ref={stageRef} className="image-preview-stage">
      <div
        ref={canvasRef}
        className="image-preview-canvas"
        role="region"
        aria-label="Interactive image preview"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        {/* Images are served inline through the authenticated route; no storage URL is exposed. */}
        <img
          draggable={false}
          alt={title}
          src={`/api/resources/${id}/file`}
          style={{
            width: `${scale * 100}%`,
            height: `${scale * 100}%`,
            left: `calc(${(1 - scale) * 50}% + ${offset.x}px)`,
            top: `calc(${(1 - scale) * 50}% + ${offset.y}px)`,
          }}
        />
      </div>
      <div className="image-preview-controls" role="group" aria-label="Image zoom controls">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomAt(scaleRef.current * 1.25)}><ZoomIn size={18} aria-hidden="true" /></button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomAt(scaleRef.current / 1.25)}><ZoomOut size={18} aria-hidden="true" /></button>
        <button type="button" aria-label="Reset zoom" title="Reset zoom" onClick={() => applyView(1, { x: 0, y: 0 })}><RotateCcw size={17} aria-hidden="true" /></button>
        <span className="image-preview-zoom-value" aria-live="polite">{Math.round(scale * 100)}%</span>
        <button type="button" className="image-preview-fullscreen" aria-label={fullscreen ? 'Exit full screen' : 'Enter full screen'} title={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={() => { void toggleFullscreen(); }}>
          {fullscreen ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
