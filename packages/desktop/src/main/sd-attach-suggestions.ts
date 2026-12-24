/**
 * Encrypted copies the user chose at startup to replace a missing or migrated storage space
 * (GH #42). Adding one needs its passphrase, so the renderer picks these up once the window is
 * open and shows the add dialog for each.
 */

export interface AttachSuggestion {
  name: string;
  path: string;
}

let pending: AttachSuggestion[] = [];

export function setAttachSuggestions(suggestions: AttachSuggestion[]): void {
  pending = [...suggestions];
}

/** Hand over the suggestions, once. */
export function takeAttachSuggestions(): AttachSuggestion[] {
  const out = pending;
  pending = [];
  return out;
}
