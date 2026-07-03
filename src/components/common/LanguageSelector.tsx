import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n, type Locale, TRANSLATIONS } from '../../i18n/I18nProvider';
import Icon from './Icon';
import styles from './common.module.css';

/**
 * `LanguageSelector` — LOON-styled language picker with a custom popover.
 *
 * Why a custom popover instead of a native `<select>`:
 * - WebKit refuses to style the OS-level dropdown popup, so a native `<select>`
 *   in a LOON-themed app always renders as a plain white box at click time.
 * - Building our own popover lets every visible surface match the LOON palette
 *   (dark surface, cyan hover, monospace font) without fighting the platform.
 *
 * A11y:
 * - The trigger is a real `<button>` with `aria-haspopup="listbox"`,
 *   `aria-expanded`, and `aria-label`.
 * - Each option is a `<li role="option">` inside `<ul role="listbox">` and is
 *   keyboard-navigable (ArrowUp/Down, Enter, Escape, Home, End).
 * - Outside-click + Escape close the popover and return focus to the trigger.
 *
 * i18n: labels come from the active translations table so the control stays
 * consistent with the rest of the UI ("Idioma / English / Español").
 *
 * Placement: lives in the sidebar footer area, beside (or above) the
 * `SourcePicker`. The component is purely presentational: it reads/writes the
 * locale via `useI18n()`.
 */
export interface LanguageSelectorProps {
  /** Optional id forwarded to the trigger button (for label htmlFor). */
  id?: string;
}

function LanguageSelector({ id }: LanguageSelectorProps) {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [focusIndex, setFocusIndex] = useState<number>(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const locales = Object.keys(TRANSLATIONS) as Locale[];

  const currentLabel = locale === 'en' ? t.language.en : t.language.es;

  const close = useCallback((returnFocus = false): void => {
    setOpen(false);
    setFocusIndex(-1);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const choose = useCallback(
    (next: Locale): void => {
      setLocale(next);
      close(true);
    },
    [setLocale, close],
  );

  const handleTriggerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>): void => {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setOpen(true);
        setFocusIndex(locales.indexOf(locale));
      }
    },
    [locale, locales],
  );

  const handleListKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLUListElement>): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setFocusIndex((idx) => (idx + 1) % locales.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setFocusIndex((idx) => (idx <= 0 ? locales.length - 1 : idx - 1));
        return;
      }
      if (event.key === 'Home') {
        event.preventDefault();
        setFocusIndex(0);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        setFocusIndex(locales.length - 1);
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        const next = locales[focusIndex];
        if (focusIndex >= 0 && focusIndex < locales.length && next !== undefined) {
          choose(next);
        }
      }
    },
    [close, choose, focusIndex, locales],
  );

  // Outside-click: close the popover when the user clicks anywhere outside it.
  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent): void {
      const target = event.target as Node | null;
      if (target === null) return;
      if (
        triggerRef.current?.contains(target) === false &&
        listRef.current?.contains(target) === false
      ) {
        close(false);
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open, close]);

  return (
    <div
      className={styles.languageSelector}
      data-testid="language-selector"
      data-locale={locale}
    >
      <span className={styles.languageSelectorLabel} id={id ? `${id}-label` : undefined}>
        {t.language.label}
      </span>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={styles.languageSelectorSelect}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t.language.label}
        data-testid="language-selector-trigger"
      >
        <span className={styles.languageSelectorValue}>{currentLabel}</span>
        <span className={styles.languageSelectorChevron} aria-hidden="true">
          <Icon name="chevron-down" size={12} />
        </span>
      </button>
      {open ? (
        <ul
          ref={listRef}
          className={styles.languageSelectorList}
          role="listbox"
          aria-label={t.language.label}
          tabIndex={-1}
          onKeyDown={handleListKeyDown}
          data-testid="language-selector-list"
        >
          {locales.map((value, idx) => {
            const isCurrent = value === locale;
            const isFocused = idx === focusIndex;
            return (
              <li
                key={value}
                role="option"
                aria-selected={isCurrent}
                className={[
                  styles.languageSelectorOption,
                  isCurrent ? styles.languageSelectorOptionCurrent : undefined,
                  isFocused ? styles.languageSelectorOptionFocused : undefined,
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => choose(value)}
                data-testid={`language-selector-option-${value}`}
              >
                <span>{value === 'en' ? t.language.en : t.language.es}</span>
                {isCurrent ? (
                  <span className={styles.languageSelectorOptionCheck} aria-hidden="true">
                    <Icon name="check" size={12} />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export default LanguageSelector;