const KEY = 'classroom-app-suggestions-disabled';
export const APP_SUGGESTIONS_DISABLED = 'classroom-app-suggestions-disabled';

export function appSuggestionsDisabled() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function disableAppSuggestions() {
  try { localStorage.setItem(KEY, '1'); } catch { /* Storage may be unavailable. */ }
  window.dispatchEvent(new Event(APP_SUGGESTIONS_DISABLED));
}
