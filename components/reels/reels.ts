import chapters from "@/public/reels/chapters.json";

// The two films about 2026: the whole thing with sound, and a short silent
// loop of it for the page.

export type Chapter = { name: string; at: number };

export type Reel = {
  title: string;
  /** Minutes and seconds, as the caption shows it. */
  length: string;
  film: string;
  loop: string;
  poster: string;
  /** What the loop is showing, and from when. */
  chapters: Chapter[];
};

const files = (name: "versive" | "personal") => ({
  film: `/reels/${name}.mp4`,
  loop: `/reels/${name}-loop.mp4`,
  poster: `/reels/${name}-poster.jpg`,
  chapters: chapters[name].chapters,
});

export const VERSIVE: Reel = {
  title: "Versive in 2026",
  length: "3:48",
  ...files("versive"),
};

export const PERSONAL: Reel = {
  title: "Personal projects in 2026",
  length: "1:52",
  ...files("personal"),
};

/** Which chapter the loop is in at `t` seconds. */
export function chapterAt(reel: Reel, t: number) {
  return Math.max(
    0,
    reel.chapters.findLastIndex((c) => c.at <= t + 0.02),
  );
}
