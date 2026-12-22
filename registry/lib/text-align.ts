/**
 * Lines up text that has a direction of its own, such as a phone number, a
 * code or a path, with the start or end of the part around it: it takes its
 * parent's `text-align` as its parent's direction reads it. `rtl:` can't, since
 * it matches under any `[dir='rtl']`, a left-to-right part inside one too.
 * The parent says which side, with `text-start` or `text-end`; a field's box
 * already says `text-start`. Never beside a `text-*` side on the same element.
 */
export const matchParentAlignClassName =
  // Chromium has only the prefixed value.
  '[text-align:-webkit-match-parent] supports-[text-align:match-parent]:[text-align:match-parent]'
