import { describe, expect, test } from 'bun:test';
import { pageTweaksCss } from '../src/shared/page-tweaks';

describe('sidebar animation', () => {
  const css = pageTweaksCss({ animateSidebar: true });

  test('animates Deezer\'s sidebar width variable, and only that', () => {
    expect(css).toContain('@property --layout-sidebar-width');
    expect(css).toContain("syntax: '<length>'");
    expect(css).toContain('inherits: true');
    expect(css).toMatch(/transition: --layout-sidebar-width \d+ms/);
  });

  test('respects the system "reduce motion" setting', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });

  test('is left out when turned off', () => {
    expect(pageTweaksCss({ animateSidebar: false })).not.toContain('--layout-sidebar-width');
  });
});

describe('full-screen player', () => {
  test('hides the frozen page\'s scrollbar, only while Deezer freezes it', () => {
    for (const animateSidebar of [true, false]) {
      expect(pageTweaksCss({ animateSidebar })).toContain('body.has-scrollbar-disabled::-webkit-scrollbar { display: none; }');
    }
  });

  test('the page keeps the scrollbar\'s room while it is hidden, so it does not move', () => {
    const css = pageTweaksCss({ animateSidebar: false });
    expect(css).toMatch(/body\.has-scrollbar-disabled,\s*body\.has-scrollbar-disabled #page_topbar \{ border-right: 6px solid transparent; \}/);
  });

  test('the player bar and the full-screen views span the window, scrollbar or not', () => {
    const css = pageTweaksCss({ animateSidebar: false });
    // Always, not only while the scrollbar is hidden: their width must not change when it goes or comes back.
    expect(css).toMatch(/^\[data-testid="miniplayer_container"\] > div:not\(\.player-lyrics-full\),\s*\.player-lyrics-full\.player-lyrics-full \{ width: 100vw; \}/m);
  });

  test('the player bar\'s last buttons sit as close to the edge as the cover on the other side', () => {
    expect(pageTweaksCss({ animateSidebar: false })).toContain('[data-testid="miniplayer_container"] [data-testid="audio_settings_button"] { margin-right: -7px; }');
  });

  test('leaves the normal page scrollbar alone', () => {
    expect(pageTweaksCss({ animateSidebar: true })).not.toMatch(/(^|[\s,}])(body|html)?::-webkit-scrollbar/m);
  });
});
