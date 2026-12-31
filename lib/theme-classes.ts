// Text, link and border colors for both schemes, as CSS. Tailwind's `dark:`
// follows the visitor's system setting, so a page renders the right colors
// straight from the server: no waiting for JavaScript to learn the scheme,
// and no flash of the wrong one. These match what ThemeContext's getters
// return for light and dark.

export const TEXT = "text-neutral-950 dark:text-white";

export const MUTED = "text-neutral-950/50 dark:text-white/60";

export const MUTED_HOVER = "transition-colors hover:text-neutral-950 dark:hover:text-white";

/** Where the keyboard is: a soft fill behind the words, in place of the browser's ring. */
export const FOCUS =
  "focus-visible:outline-hidden focus-visible:bg-neutral-950/10 dark:focus-visible:bg-white/20";

/** The same fill on just the name, inside a bigger link that's a `group outline-hidden`. */
export const FOCUS_NAME =
  "group-focus-visible:bg-neutral-950/10 dark:group-focus-visible:bg-white/20";

/** Dotted underlines and the focus fill for inline links. */
export const LINK = `border-neutral-950/20 hover:border-neutral-950/30 dark:border-white/20 dark:hover:border-white/30 ${FOCUS}`;

export const BORDER = "border-neutral-950/[7%] dark:border-white/[7%]";

/** Small tooltips: dark on light pages, light on dark ones. */
export const TOOLTIP = "bg-neutral-800 text-white dark:bg-white dark:text-neutral-950";
