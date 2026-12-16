// Small CSS fixes and touches on Deezer's own page, independent of the colour theme. Pure CSS: no Deezer element is
// touched, and if Deezer renames what a rule relies on, that rule simply stops applying — nothing breaks.

// Deezer folds its left menu by switching one CSS variable on its layout root (243px ↔ 80px); the menu, the page and
// the top bar all follow it. Registering the variable as a <length> lets Chromium interpolate it, so they slide
// together instead of jumping.
const SIDEBAR_ANIMATION_CSS = `@property --layout-sidebar-width { syntax: '<length>'; inherits: true; initial-value: 243px; }
#dzr-app > .naboo { transition: --layout-sidebar-width 240ms ease; }
@media (prefers-reduced-motion: reduce) { #dzr-app > .naboo { transition: none; } }`;

// With the full-screen player or lyrics open, Deezer freezes the page behind (body.has-scrollbar-disabled) but keeps
// its scrollbar on purpose, which leaves an empty strip along the right edge of the overlay.
// Its 6px are kept as a transparent border (a background goes under it, content does not): without them everything
// on screen moved aside when it went and came back, and Deezer laid out its whole hidden page again, twice.
const FROZEN = 'body.has-scrollbar-disabled';
const FROZEN_PAGE_SCROLLBAR_CSS = `${FROZEN}::-webkit-scrollbar { display: none; }
${[
  FROZEN,
  `${FROZEN} #page_topbar`,
  `${FROZEN} [data-testid="miniplayer_container"] > div:not(.player-lyrics-full)`,
  // On whichever box paints the background: the lyrics' inner one, the queue's outer one.
  `${FROZEN} .player-lyrics-full:not(.player-full) > [data-theme]`,
  `${FROZEN} .player-lyrics-full.player-full`,
].join(',\n')} { border-right: 6px solid transparent; }`;

export function pageTweaksCss(opts: { animateSidebar: boolean }): string {
  return [FROZEN_PAGE_SCROLLBAR_CSS, ...(opts.animateSidebar ? [SIDEBAR_ANIMATION_CSS] : [])].join('\n');
}
