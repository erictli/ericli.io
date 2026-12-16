import { ChevronDown } from "lucide-react";
import { LINK, MUTED, MUTED_HOVER } from "@/lib/theme-classes";

export type Project = {
  href: string;
  external: boolean;
  label: string;
  /** A line or two, shown on hover. */
  detail: string;
};

export const PRODUCTS: Project[] = [
  {
    href: "https://getversive.com",
    external: true,
    label: "Versive",
    detail:
      "An AI-first user research platform. Run surveys, usability tests, and AI-moderated interviews.",
  },
  {
    href: "/scratch",
    external: false,
    label: "Scratch",
    detail:
      "An offline-first markdown notes app for Mac, Windows and Linux. Open source and free to use.",
  },
];

export const GAMES: Project[] = [
  {
    href: "https://fps.ericli.io/",
    external: true,
    label: "FPS.",
    detail:
      "A first-person shooter for desktop browsers. Play solo or with friends in a Tokyo metro station or a New York museum.",
  },
  {
    href: "https://potluck.ericli.io",
    external: true,
    label: "Potluck",
    detail:
      "A browser-based deck-building game where you run a restaurant serving up delicious stews.",
  },
  {
    href: "https://juno.ericli.io",
    external: true,
    label: "Juno",
    detail: "A browser-based naval warfare game. Like Hades meets Battleship.",
  },
];

/** Keep the disclosure and its links usable before hydration, too. */
export function Games({
  children,
  inMenu = false,
}: {
  children: React.ReactNode;
  inMenu?: boolean;
}) {
  return (
    <details className={inMenu ? "group" : "group mt-4"}>
      <summary
        className={`flex w-fit cursor-pointer list-none items-center gap-1 ${LINK} ${MUTED} ${MUTED_HOVER} [&::-webkit-details-marker]:hidden ${
          inMenu ? "" : "min-[72rem]:ml-auto min-[72rem]:flex-row-reverse"
        }`}
      >
        Games
        <ChevronDown
          aria-hidden
          size={13}
          className="motion-safe:transition-transform group-open:rotate-180"
        />
      </summary>
      <div
        className={`flex flex-col items-start ${
          inMenu ? "mt-2 gap-2 pl-4" : "mt-2.5 gap-0.5 min-[72rem]:items-end"
        }`}
      >
        {children}
      </div>
    </details>
  );
}
