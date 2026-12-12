const KEY = 'breezr-volume';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** The viewer's last volume (0-100), or null: never set, or storage unavailable (private mode). */
export function readVolume(storage: Storage | null | undefined): number | null {
  try {
    const raw = storage?.getItem(KEY);
    const value = raw === null || raw === undefined || raw.trim() === '' ? NaN : Number(raw);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : null;
  } catch {
    return null;
  }
}

export function saveVolume(storage: Storage | null | undefined, volume: number): void {
  try {
    storage?.setItem(KEY, String(volume));
  } catch {
    // Only a convenience: the slider works the same without it.
  }
}
