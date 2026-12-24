/** The version shown to players, injected from package.json at build time (vite.config.ts). */
export const APP_VERSION = __RUDA_VERSION__;

/** The minor version ("1.4" for 1.4.2): the changelog in the game lists only these. */
export const CHANGELOG_VERSION = APP_VERSION.split('.').slice(0, 2).join('.');
