"use client";

import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { FOCUS, MUTED, MUTED_HOVER, TEXT } from "@/lib/theme-classes";
import type { Reel } from "./reels";

type Playing = {
  reel: Reel;
  from: DOMRect;
  /** What was clicked, to hand the keyboard back to. */
  opener: Element | null;
};

/** Which film is open, and how to open one from the picture that was clicked. */
export function useReelPlayer() {
  const [playing, setPlaying] = useState<Playing | null>(null);
  const play = useCallback((reel: Reel, plate: Element) => {
    const from = plate.getBoundingClientRect();
    // In the click itself, or Safari won't let the film start with its sound on.
    flushSync(() =>
      setPlaying({
        reel,
        from,
        opener: document.activeElement,
      }),
    );
  }, []);
  const close = useCallback(() => setPlaying(null), []);
  return { playing, play, close };
}

/** The film on a page of its own, growing out of the picture it was opened from. */
export function ReelPlayer({
  playing,
  onClose,
}: {
  playing: Playing | null;
  onClose: () => void;
}) {
  const started = useRef<HTMLVideoElement | null>(null);
  // The controls wait for the first frame: without one, Chrome fills the picture with a dark loading panel.
  const [loaded, setLoaded] = useState<Playing | null>(null);
  const opener = playing?.opener;
  const start = (video: HTMLVideoElement | null) => {
    if (!video || started.current === video || !playing) return;
    started.current = video;
    video.play().catch(() => {});
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = video.getBoundingClientRect();
    const { from } = playing;
    video.animate(
      [
        {
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
        },
        { transform: "none" },
      ],
      { duration: 520, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
  };

  return (
    <Dialog.Root open={!!playing} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-tooltipFadeIn bg-white dark:bg-neutral-950" />
        {playing && (
          <Dialog.Content
            aria-describedby={undefined}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (opener instanceof HTMLElement) opener.focus();
            }}
            onClick={(e) => e.target === e.currentTarget && onClose()}
            className={`fixed inset-0 z-50 flex flex-col items-center justify-center px-0 py-14 font-sans text-sm leading-[1.5] outline-none md:px-14 ${TEXT}`}
          >
            <Dialog.Title className="absolute top-6 left-6 font-normal">
              {playing.reel.title}
            </Dialog.Title>
            <Dialog.Close
              className={`absolute top-6 right-6 cursor-pointer ${MUTED} ${MUTED_HOVER} ${FOCUS}`}
            >
              Close
            </Dialog.Close>
            <video
              key={playing.reel.film}
              ref={start}
              src={playing.reel.film}
              controls={loaded === playing}
              onLoadedData={() => setLoaded(playing)}
              playsInline
              // As large as the window allows, whichever side runs out first.
              style={{ width: "min(100%, calc((100dvh - 7rem) * 16 / 9))" }}
              className="aspect-video origin-top-left bg-white outline-1 -outline-offset-1 outline-neutral-950/[7%] dark:outline-transparent"
            />
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}
