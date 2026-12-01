/** A short message flashed at the top of the game, e.g. after saving or undoing. */
export interface Notice {
  /** i18n key of the message. */
  readonly key: string;
  /** Values for the message's placeholders. */
  readonly values?: Readonly<Record<string, number | string>>;
  /** A warning tells the player something did not happen, such as a failed save. */
  readonly warning?: boolean;
  /** When it was raised (ms since epoch); distinguishes repeated notices. */
  readonly at: number;
}

/** A short notice ("Undo", "World saved") is shown at least this long. */
const MIN_SHOWN_MS = 1400;
/** Time to notice the message at all, before reading it. */
const GLANCE_MS = 800;
/** Reading time per character, about 15 characters a second, slow enough for any player. */
const READ_MS_PER_CHAR = 65;
const MAX_SHOWN_MS = 8000;

/** How long a notice stays up: long enough to read it, so longer messages stay longer. */
export function noticeShownMs(text: string): number {
  const reading = GLANCE_MS + [...text].length * READ_MS_PER_CHAR;
  return Math.min(MAX_SHOWN_MS, Math.max(MIN_SHOWN_MS, reading));
}
