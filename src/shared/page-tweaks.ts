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
// Nothing may move when those 6px go and come back:
// - the page keeps them as a transparent border (Deezer laid out its whole hidden page again, twice);
// - the player bar and the full-screen views always span the window, under the scrollbar. It hardly shows, so
//   their right-hand buttons line up with the window's edge like the left-hand ones.
const FROZEN_PAGE_SCROLLBAR_CSS = `body.has-scrollbar-disabled::-webkit-scrollbar { display: none; }
body.has-scrollbar-disabled,
body.has-scrollbar-disabled #page_topbar { border-right: 6px solid transparent; }
[data-testid="miniplayer_container"] > div:not(.player-lyrics-full),
.player-lyrics-full.player-lyrics-full { width: 100vw; }`;

// The last icon is drawn 8px inside its button, so it ended 32px from the window's edge, against 25px for the cover on
// the left. The margin pulls the whole right-hand group along; the controls in the middle stay centred.
const PLAYER_BUTTONS_CSS = '[data-testid="miniplayer_container"] [data-testid="audio_settings_button"] { margin-right: -7px; }';

export function pageTweaksCss(opts: { animateSidebar: boolean }): string {
  return [FROZEN_PAGE_SCROLLBAR_CSS, PLAYER_BUTTONS_CSS, ...(opts.animateSidebar ? [SIDEBAR_ANIMATION_CSS] : [])].join('\n');
}
