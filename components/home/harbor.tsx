"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MS_TO_MPH,
  PIER,
  compassPoint,
  describeSky,
  formatPierTime,
  type WaterConditions,
} from "@/lib/water/conditions";
import { FOCUS } from "@/lib/theme-classes";
import type { HarborWeather } from "@/lib/water/open-meteo";
import { useHarborWeather } from "./useHarborWeather";

// The harbor as it is right now, behind the word "Brooklyn" on the homepage.
// Click it and the rest of the page steps back, the water off Pier 1 comes
// into focus across the whole window, and the sentence stays where it was.
// Nothing of the water loads before someone points at the word.

const loadHarbor = () => import("@/components/water/HarborView");
const HarborCanvas = dynamic(loadHarbor, { ssr: false });

const FADE_OUT_MS = 700;

/** The page's focus fill, in white, for the words over the water. */
const FOCUS_ON_WATER = "focus-visible:outline-hidden focus-visible:bg-white/20";

/** loading: the page has stepped back and the water isn't drawn yet. */
type Stage = "off" | "loading" | "on" | "leaving";

export function useHarbor() {
  const [stage, setStage] = useState<Stage>("off");
  const away = stage !== "off";
  const close = useCallback(
    () => setStage((s) => (s === "off" ? s : "leaving")),
    [],
  );

  useEffect(() => {
    if (stage !== "leaving") return;
    const t = setTimeout(() => setStage("off"), FADE_OUT_MS);
    return () => clearTimeout(t);
  }, [stage]);

  useEffect(() => {
    if (!away) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      root.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [away, close]);

  return {
    stage,
    /** The rest of the page is out of the way. */
    away: away && stage !== "leaving",
    /** The water is behind the sentence, so it should be white. */
    lit: stage === "on",
    toggle: () =>
      setStage((s) =>
        s === "off" ? "loading" : s === "leaving" ? "on" : "leaving",
      ),
    onReady: useCallback(
      () => setStage((s) => (s === "loading" ? "on" : s)),
      [],
    ),
    close,
  };
}

export type Harbor = ReturnType<typeof useHarbor>;

/** The word itself. Pointing at it is enough to start fetching the water. */
export function Brooklyn({ harbor }: { harbor: Harbor }) {
  return (
    <button
      type="button"
      aria-expanded={harbor.away}
      onClick={harbor.toggle}
      onPointerEnter={loadHarbor}
      onFocus={loadHarbor}
      className={`cursor-pointer border-b border-dotted border-current/40 pb-px transition-opacity hover:opacity-60 ${
        harbor.lit ? FOCUS_ON_WATER : FOCUS
      }`}
    >
      Brooklyn
    </button>
  );
}

/** initial: the reading the page was rendered with, if the server had one. */
function useLiveHarbor(initial: HarborWeather | null) {
  const { conditions, known, hasTime } = useHarborWeather(initial);
  const facts = useMemo(
    () => harborFacts(conditions, known, hasTime),
    [conditions, known, hasTime],
  );
  return { conditions, facts };
}

function harborFacts(c: WaterConditions, known: boolean, hasTime: boolean) {
  const mph = Math.round(c.windSpeed * MS_TO_MPH);
  return {
    /** False when the water is only an ordinary day for the hour; then nothing states the weather. */
    known,
    place: PIER.name,
    /** Null on the server: the clock is only read in the browser. */
    time: hasTime ? formatPierTime(c.time) : null,
    wind: mph < 1 ? "calm" : `${mph} mph ${compassPoint(c.windDirection)}`,
    sky: describeSky(c),
  };
}

/**
 * The water across the whole window, under the sentence and over everything
 * else. It stays clear until its first frame is drawn, so the loading is
 * never seen. In the corner, when this is and what the weather is doing.
 */
export function HarborScreen({
  harbor,
  weather,
}: {
  harbor: Harbor;
  weather: HarborWeather | null;
}) {
  const { conditions, facts } = useLiveHarbor(weather);
  // The words go before the water does, or they'd fade out over the page's own.
  const words = `transition-opacity duration-150 ${harbor.lit ? "" : "opacity-0"}`;
  return (
    <div
      className={`fixed inset-0 z-60 text-white transition-opacity ease-in-out [text-shadow:0_0_12px_rgba(0,0,0,0.35)] ${
        harbor.lit ? "opacity-100 duration-[1400ms]" : "opacity-0 duration-700"
      } ${harbor.away ? "" : "pointer-events-none"}`}
    >
      <HarborCanvas
        conditions={conditions}
        focused={harbor.lit}
        onReady={harbor.onReady}
        label={
          facts.known
            ? `The water at ${facts.place} right now: ${facts.time ? `${facts.time}, ` : ""}${facts.wind}, ${facts.sky}.`
            : `The water at ${facts.place}${facts.time ? `, ${facts.time}` : ""}.`
        }
      />
      {/* A faint shade where the words are, so they hold up over the brightest glints. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-linear-to-b from-black/25 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-linear-to-t from-black/25 to-transparent" />
      <button
        type="button"
        onClick={harbor.close}
        className={`group absolute top-6 right-6 cursor-pointer ${FOCUS_ON_WATER} ${words}`}
      >
        <span className="opacity-70 transition-opacity group-hover:opacity-100">
          Close
        </span>
      </button>
      <div
        className={`pointer-events-none absolute bottom-6 left-6 tabular-nums ${words}`}
      >
        <p>{facts.time}</p>
        {facts.known && (
          <p className="opacity-70">
            {facts.sky}, {facts.wind}
          </p>
        )}
      </div>
    </div>
  );
}
