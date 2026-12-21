// The two objects behind Deezer's page that the lyrics need: its store (which track plays, does it have lyrics) and its
// data client (which caches the lyrics). Found through React's own bookkeeping on a button of the player bar: if Deezer
// changes that, nothing is found and the lyrics stay Deezer's.

export interface DeezerStore { getState(): unknown; dispatch(action: { type: string }): unknown }
export interface DeezerClient {
  refetchQueries(options: { include: string[] }): PromiseLike<unknown>;
  getObservableQueries(): Map<unknown, { queryName?: string; variables?: { trackId?: unknown } }>;
}

interface Fiber { return: Fiber | null; dependencies?: { firstContext: Context | null } | null }
interface Context { memoizedValue: unknown; next: Context | null }

const has = <T>(value: unknown, method: string): value is T => typeof (value as Record<string, unknown> | null | undefined)?.[method] === 'function';

let found: { store: DeezerStore; client: DeezerClient } | null = null;

export function deezerInternals(): { store: DeezerStore; client: DeezerClient } | null {
  if (found) return found;
  const button = document.querySelector('[data-testid="queue_list_button"]');
  const key = button && Object.keys(button).find((k) => k.startsWith('__reactFiber'));
  if (!key) return null;
  let store: DeezerStore | null = null;
  let client: DeezerClient | null = null;
  let fiber: Fiber | null = (button as unknown as Record<string, Fiber>)[key];
  while (fiber && !(store && client)) {
    for (let c = fiber.dependencies?.firstContext ?? null; c; c = c.next) {
      const value = c.memoizedValue as { store?: { store?: unknown }; client?: unknown } | null | undefined;
      for (const s of [value?.store, value?.store?.store]) if (!store && has<DeezerStore>(s, 'getState') && has(s, 'dispatch')) store = s;
      if (!client && has<DeezerClient>(value?.client, 'refetchQueries') && has(value?.client, 'getObservableQueries')) client = value?.client as DeezerClient;
    }
    fiber = fiber.return;
  }
  if (store && client) found = { store, client };
  return found;
}
