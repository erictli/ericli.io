"use client";

import { useState } from "react";
import Link from "next/link";
import { GAMES, Games, PRODUCTS, type Project } from "./Projects";
import { Contact, Intro } from "./home/Intro";
import { useHomeClasses } from "./home/classes";
import { Brooklyn, HarborScreen, useHarbor } from "./home/harbor";
import { ReelPlate } from "./reels/ReelPlate";
import { ReelPlayer, useReelPlayer } from "./reels/ReelPlayer";
import { PERSONAL, VERSIVE } from "./reels/reels";
import type { HarborWeather } from "@/lib/water/open-meteo";

// The homepage as a poster: two short films about the year in the middle of
// the page, and the words pinned to its four corners: who, what I make,
// about, and what I write. On a phone it all becomes one column, in reading
// order. The word "Brooklyn" opens onto the harbor (see home/harbor).

export type Article = {
  slug: string;
  title: string;
  date: string;
  readTime: string;
};

/** Right-aligned in the right-hand corners, left-aligned once stacked. */
const RIGHT_CORNER = "md:items-end md:justify-self-end md:text-right";

export default function Home({
  articles,
  weather,
}: {
  articles: Article[];
  /** The weather at the pier when the page was rendered, if the server had it. */
  weather: HarborWeather | null;
}) {
  const c = useHomeClasses();
  const harbor = useHarbor();
  const { playing, play, close } = useReelPlayer();
  const resting = !!playing || harbor.stage !== "off";
  return (
    <main
      className={`min-h-dvh w-full font-sans text-sm leading-[1.5] font-normal ${c.text}`}
    >
      {/* Source order is the reading order (and the phone layout); the grid places the corners. */}
      <div className="grid gap-x-4 gap-y-12 p-6 pb-12 md:min-h-dvh md:grid-cols-2 md:grid-rows-[1fr_auto_1fr] md:gap-y-8 md:pb-6">
        {/* Below the menu button in the corner, which only phones get here. */}
        <h1
          className={`w-fit self-start pt-7 font-[450] transition-[color,text-shadow] duration-300 md:pt-0 ${
            harbor.stage === "off" ? "" : "relative z-61"
          } ${
            // Turns as the water behind it passes mid-gray, or it would sink into it.
            harbor.lit
              ? "text-white delay-450 [text-shadow:0_0_12px_rgba(0,0,0,0.35)]"
              : "delay-200"
          }`}
        >
          Eric Li is a designer and builder
          <br />
          based in <Brooklyn harbor={harbor} />
        </h1>
        {harbor.stage !== "off" && (
          <HarborScreen harbor={harbor} weather={weather} />
        )}
        {/* Everything but the sentence, which steps back for the water. */}
        <div
          inert={harbor.away}
          className={`contents *:transition-opacity *:duration-500 ${harbor.away ? "*:opacity-0" : ""}`}
        >
          {/* The words below run taller than the ones above; the margin evens out the space between. */}
          <div className="mx-auto flex w-full flex-col gap-10 md:col-span-2 md:row-start-2 md:mb-12 md:max-w-248 md:flex-row md:gap-4">
            <ReelPlate reel={VERSIVE} paused={resting} onPlay={play} />
            <ReelPlate reel={PERSONAL} paused={resting} onPlay={play} />
          </div>
          <Intro
            className="max-w-90 md:col-start-1 md:row-start-3 md:self-end"
            contactClassName="max-md:hidden"
          />
          <Section
            label="Products"
            className={`relative ${RIGHT_CORNER} md:col-start-2 md:row-start-1`}
          >
            <ProjectList />
          </Section>
          <Section
            label="Writing"
            href="/writing"
            className={`${RIGHT_CORNER} md:col-start-2 md:row-start-3 md:self-end`}
          >
            {articles.slice(0, 3).map((a) => (
              <Link
                key={a.slug}
                href={`/writing/${a.slug}`}
                className="max-w-72 hover:opacity-60 transition-opacity"
              >
                {a.title}
              </Link>
            ))}
            <Link href="/writing" className={`mt-2 ${c.muted} ${c.mutedHover}`}>
              See all
            </Link>
          </Section>
          <Contact className="md:hidden" />
        </div>
      </div>
      <ReelPlayer playing={playing} onClose={close} />
    </main>
  );
}

/**
 * Just the names. Where there's a mouse and room, pointing at one quiets the
 * others and brings up a line about it in the open space below the list, so
 * nothing moves.
 */
function ProjectList() {
  const c = useHomeClasses();
  const [active, setActive] = useState<Project | "games" | null>(null);
  // Keep the last description in place while it fades out.
  const [shown, setShown] = useState(PRODUCTS[0]);
  const linkProps = (project: Project | "games") => {
    const point = () => {
      setActive(project);
      if (project !== "games") setShown(project);
    };
    // Keep the newly revealed games at full contrast while the pointer is on Games.
    const dimmed =
      active === "games"
        ? project !== "games" && PRODUCTS.includes(project)
        : active && active !== project;
    return {
      onMouseEnter: point,
      onMouseLeave: () => setActive(null),
      onFocus: point,
      onBlur: () => setActive(null),
      className: `transition-opacity duration-200 max-[72rem]:hover:opacity-60 ${
        dimmed ? "min-[72rem]:pointer-fine:opacity-35" : ""
      }`,
    };
  };
  const renderProject = (project: Project) => (
    <Link
      key={project.href}
      href={project.href}
      {...(project.external
        ? { target: "_blank", rel: "noopener noreferrer" }
        : {})}
      {...linkProps(project)}
    >
      {project.label}
      <span className="sr-only">: {project.detail}</span>
    </Link>
  );
  return (
    <>
      {PRODUCTS.map(renderProject)}
      <Games {...linkProps("games")}>{GAMES.map(renderProject)}</Games>
      <div
        aria-hidden
        className={`pointer-events-none absolute top-full right-0 mt-3 hidden w-60 text-right transition-[opacity,translate] duration-200 min-[72rem]:pointer-fine:block ${
          active && active !== "games"
            ? "translate-y-0 opacity-100"
            : "-translate-y-1 opacity-0"
        }`}
      >
        <p className={c.muted}>{shown.detail}</p>
      </div>
    </>
  );
}

/** A small list under a muted label. */
function Section({
  label,
  href,
  className = "",
  children,
}: {
  label: string;
  href?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const c = useHomeClasses();
  return (
    <div className={`flex flex-col gap-0.5 ${className}`}>
      {href ? (
        <Link href={href} className={`${c.muted} ${c.mutedHover} mb-2`}>
          {label}
        </Link>
      ) : (
        <p className={`${c.muted} mb-2`}>{label}</p>
      )}
      {children}
    </div>
  );
}
