import { BORDER, FOCUS, LINK, MUTED, MUTED_HOVER, TEXT, TOOLTIP } from "@/lib/theme-classes";

const HOME_CLASSES = {
  text: TEXT,
  link: LINK,
  focus: FOCUS,
  /** A title in one of the lists. */
  listLink: `transition-opacity hover:opacity-60 ${FOCUS}`,
  muted: MUTED,
  mutedHover: MUTED_HOVER,
  border: BORDER,
  tooltip: TOOLTIP,
};

/** The homepage's text, link and border classes, for both schemes (see lib/theme-classes). */
export function useHomeClasses() {
  return HOME_CLASSES;
}
