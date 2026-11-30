/** The longest label, in characters. */
export const MAX_LABEL_LENGTH = 80;

/**
 * Whether the text can be a label: one line of 1 to MAX_LABEL_LENGTH characters, without
 * control characters or spaces at either end.
 */
export function isValidLabel(text: string): boolean {
  const length = [...text].length;
  return length > 0 && length <= MAX_LABEL_LENGTH && text === text.trim() && !/\p{Cc}/u.test(text);
}

/** The longest module description, in characters. */
export const MAX_DESCRIPTION_LENGTH = 2000;

/**
 * Whether the text can describe a module: 1 to MAX_DESCRIPTION_LENGTH characters over any
 * number of lines, without other control characters or white space at either end.
 */
export function isValidDescription(text: string): boolean {
  const length = [...text].length;
  return (
    length > 0 &&
    length <= MAX_DESCRIPTION_LENGTH &&
    text === text.trim() &&
    !/[^\P{Cc}\n]/u.test(text)
  );
}
