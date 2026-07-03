import { useEffect, useRef, useState } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import styles from './library.module.css';

/**
 * SearchBar — controlled, debounced text input for the library search box.
 *
 * The component is controlled by `searchQuery` + `onSearchChange`. The
 * `onSearchChange` callback fires only after `DEBOUNCE_MS` of no typing so
 * the heavy `selectFilteredTracks` selector is not recomputed per keystroke.
 *
 * Local state is kept to the in-flight typed value only; clearing the input
 * (via the X button or empty value) fires `onSearchChange('')` immediately
 * so the parent can clear the filtered set without waiting for the debounce.
 */
export interface SearchBarProps {
  /** Current search query (from `libraryStore.searchQuery`). */
  searchQuery: string;
  /** Invoked after the debounce window expires (or immediately on clear). */
  onSearchChange: (query: string) => void;
  /** Placeholder text when empty. Defaults to the translated library search placeholder. */
  placeholder?: string;
  /** Debounce window in milliseconds. Defaults to 300. */
  debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 300;

function SearchBar({
  searchQuery,
  onSearchChange,
  placeholder,
  debounceMs = DEFAULT_DEBOUNCE_MS,
}: SearchBarProps) {
  const t = useT();
  // Translate defaults lazily so a parent-provided `placeholder` prop still wins
  // (lets tests inject a custom placeholder without us needing a test seam).
  const resolvedPlaceholder = placeholder ?? t.library.search.placeholder;
  const resolvedAriaLabel = t.library.search.ariaLabel;
  const resolvedClearAria = t.library.search.clearAria;

  // Local draft value mirrors the latest keystroke. The parent only sees a
  // debounced commit; this lets us render feedback instantly while keeping
  // the upstream selector cheap.
  const [draft, setDraft] = useState(searchQuery);
  const [focused, setFocused] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync external → local when the upstream query changes (e.g. another
  // surface cleared the search). Only adopt the upstream value if it differs
  // from what the user is currently typing so we never yank the input mid-keystroke.
  useEffect(() => {
    if (searchQuery !== draft && document.activeElement?.tagName !== 'INPUT') {
      setDraft(searchQuery);
    }
    // We intentionally do NOT add `draft` to the deps — that would cause the
    // effect to re-fire on every keystroke and re-sync (overwriting the
    // local draft). Only the upstream `searchQuery` matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  // Cancel any pending debounce timer on unmount so we don't call a stale
  // callback after the component is gone.
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  function commitDebounced(value: string): void {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      onSearchChange(value);
    }, debounceMs);
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const value = event.target.value;
    setDraft(value);
    commitDebounced(value);
  }

  function handleClear(): void {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setDraft('');
    onSearchChange('');
  }

  const frameClass = [styles.searchBar, focused ? styles.searchBarFocused : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={frameClass} data-testid="search-bar">
      <input
        type="search"
        className={styles.searchBarInput}
        placeholder={resolvedPlaceholder}
        value={draft}
        onChange={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        aria-label={resolvedAriaLabel}
        autoComplete="off"
        spellCheck={false}
      />
      {draft.length > 0 ? (
        <button
          type="button"
          className={styles.searchBarClear}
          onClick={handleClear}
          aria-label={resolvedClearAria}
          data-testid="search-bar-clear"
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

export default SearchBar;
