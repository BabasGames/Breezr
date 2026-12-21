import { join } from 'path';
import { createLrclib } from './lrclib';

let lib: ReturnType<typeof createLrclib> | null = null;

/** The one LRCLIB lookup of this Breezr, the choices next to the config. */
export function lrclib(app: Electron.App) {
  lib ??= createLrclib({ file: join(app.getPath('userData'), 'lyrics-choices.json') });
  return lib;
}
