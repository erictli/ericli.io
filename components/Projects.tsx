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
    href: "https://whocutthis.com",
    external: true,
    label: "Who cut this?",
    detail: "A browser-based daily game. Cut today’s cake into equal slices.",
  },
  {
    href: "https://fps.ericli.io/",
    external: true,
    label: "FPS",
    detail: "A browser-based first-person shooter. Play solo or with friends.",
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
  className = "",
  ...summaryProps
}: React.ComponentPropsWithoutRef<"summary"> & { inMenu?: boolean }) {
  return (
    <details className="group">
      <summary
        {...summaryProps}
        className={`block w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden ${
          inMenu
            ? `${LINK} ${MUTED} ${MUTED_HOVER}`
            : "min-[72rem]:ml-auto group-open:opacity-50 dark:group-open:opacity-60"
        } ${className}`}
      >
        Games
      </summary>
      <div
        className={`flex flex-col items-start ${
          inMenu ? "mt-2 gap-2" : "mt-0.5 gap-0.5 min-[72rem]:items-end"
        }`}
      >
        {children}
      </div>
    </details>
  );
}
