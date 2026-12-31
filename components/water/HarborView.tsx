"use client";

import { useEffect, useRef, useState } from "react";
import type { WaterConditions } from "@/lib/water/conditions";
import { WaterEngine } from "@/lib/water/engine/WaterEngine";

// Just the water, filling its box, following whatever conditions it is given.
// It starts far out of focus and comes into it when `focused`.

export interface HarborViewProps {
  conditions: WaterConditions;
  focused: boolean;
  /** Describes the view for screen readers. */
  label?: string;
  /** Called once there's something to show: the first frame, or the fallback if WebGL is missing. The caller fades it in. */
  onReady?: () => void;
}

export default function HarborView({
  conditions,
  focused,
  label,
  onReady,
}: HarborViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<WaterEngine | null>(null);
  // The engine starts from the first conditions; later ones reach it through setConditions below.
  const conditionsRef = useRef(conditions);
  const [failed, setFailed] = useState(false);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let engine: WaterEngine;
    try {
      engine = new WaterEngine(el, conditionsRef.current, {
        onReady: () => onReadyRef.current?.(),
        defocused: true,
      });
    } catch (err) {
      console.error(err);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- WebGL can only be tried once the element exists.
      setFailed(true);
      onReadyRef.current?.();
      return;
    }
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setConditions(conditions);
  }, [conditions]);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    engineRef.current?.pullFocus(focused ? 0 : 1, still ? 0 : focused ? 2.8 : 0.8);
  }, [focused]);

  return (
    <div className="absolute inset-0 overflow-hidden" role={label ? "img" : undefined} aria-label={label}>
      {failed ? (
        <div className="absolute inset-0 bg-[linear-gradient(180deg,#5c666b_0%,#2d363b_55%,#1c2124_100%)]" />
      ) : (
        <div ref={containerRef} className="absolute inset-0" />
      )}
    </div>
  );
}
