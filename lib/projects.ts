export type Project = {
  label: string;
  /** Where it lives. Left out while there's nowhere public to send people. */
  href?: string;
  /** A line about it, for screen readers and search. */
  detail: string;
  /** The month it first went up, "Current" for the day job, or "Coming soon". */
  date: string;
  /** Its pictures in public/projects, `<name>-light.jpg` and `<name>-dark.jpg`. */
  image: string;
};

const VERSIVE: Project = {
  label: "Versive",
  href: "https://getversive.com",
  detail:
    "An AI-first user research platform. Run surveys, usability tests, and AI-moderated interviews.",
  date: "Current",
  image: "versive",
};

const SCRATCH: Project = {
  label: "Scratch",
  href: "/scratch",
  detail:
    "An offline-first markdown notes app for Mac, Windows and Linux. Open source and free to use.",
  date: "Feb 2026",
  image: "scratch",
};

const WHO_CUT_THIS: Project = {
  label: "Who cut this?",
  href: "https://whocutthis.com",
  detail: "A daily cake cutting game. Cut today’s cake into equal slices.",
  date: "Dec 2026",
  image: "who-cut-this",
};

/** The three on the homepage. */
export const FEATURED: Project[] = [VERSIVE, SCRATCH, WHO_CUT_THIS];

/** Things to use. */
export const PROJECTS: Project[] = [
  VERSIVE,
  SCRATCH,
  {
    label: "Collar",
    detail: "A lifting app and coach for iPhone and watch.",
    date: "Coming soon",
    image: "collar",
  },
];

/** The newest first. */
export const GAMES: Project[] = [
  {
    label: "Standing Orders",
    href: "https://standingorders.ericli.io",
    detail: "A real-time strategy game set in post-apocalyptic San Francisco.",
    date: "Dec 2026",
    image: "standing-orders",
  },
  WHO_CUT_THIS,
  {
    label: "FPS",
    href: "https://fps.ericli.io",
    detail: "A browser-based first-person shooter. Play solo or with friends.",
    date: "Dec 2026",
    image: "fps",
  },
  {
    label: "Potluck",
    href: "https://potluck.ericli.io",
    detail:
      "A browser-based deck-building game where you run a restaurant serving up delicious stews.",
    date: "Oct 2026",
    image: "potluck",
  },
  {
    label: "Juno",
    href: "https://juno.ericli.io",
    detail: "A browser-based naval warfare game.",
    date: "Sep 2026",
    image: "juno",
  },
];

/** Link props for a project's address: other sites open in a new tab. */
export function linkTo(href: string) {
  return href.startsWith("/")
    ? { href }
    : { href, target: "_blank", rel: "noopener noreferrer" };
}
