"use client";

import { useEffect, useRef } from "react";
import type { Reel } from "./reels";

/**
 * The film's silent loop, filling its box: a still first, then the moving
 * picture over it. It rests while it's off screen or `paused`, and stays a
 * still for anyone who asked for less motion.
 */
export function ReelLoop({
  reel,
  paused = false,
  onTime,
}: {
  reel: Reel;
  paused?: boolean;
  /** Seconds into the loop, with every frame shown. */
  onTime?: (t: number) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    // React leaves `muted` out of the server's HTML, and only a muted video may start by itself.
    video.muted = true;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let seen = false;
    const update = () => {
      if (seen && !paused && !still.matches) video.play().catch(() => {});
      else video.pause();
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        seen = entry.isIntersecting;
        update();
      },
      { threshold: 0.15 },
    );
    observer.observe(video);
    still.addEventListener("change", update);
    return () => {
      observer.disconnect();
      still.removeEventListener("change", update);
    };
  }, [paused]);

  useEffect(() => {
    const video = ref.current;
    if (!video || !onTime) return;
    // `timeupdate` comes four times a second, too late for a caption to change with the cut.
    if (typeof video.requestVideoFrameCallback !== "function") {
      const report = () => onTime(video.currentTime);
      video.addEventListener("timeupdate", report);
      return () => video.removeEventListener("timeupdate", report);
    }
    let next = 0;
    const shown = (_now: number, frame: { mediaTime: number }) => {
      onTime(frame.mediaTime);
      next = video.requestVideoFrameCallback(shown);
    };
    next = video.requestVideoFrameCallback(shown);
    return () => video.cancelVideoFrameCallback(next);
  }, [onTime]);

  return (
    <>
      <img
        src={reel.poster}
        alt=""
        className="absolute inset-0 size-full object-cover"
      />
      <video
        ref={ref}
        src={reel.loop}
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden
        tabIndex={-1}
        // A hair larger than its box, or a fractional width shows as a dark line at the edge.
        className="absolute -inset-px size-[calc(100%+2px)] max-w-none object-cover"
      />
    </>
  );
}
