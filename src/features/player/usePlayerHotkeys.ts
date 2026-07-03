import { useEffect } from 'react';
import { playerController } from './playerController';

/**
 * usePlayerHotkeys — global keyboard shortcuts for playback.
 *
 * - **Space** → toggle play / pause.
 *
 * The handler ignores the key when the user is typing in a form field or has an
 * interactive control focused (input / textarea / select / contenteditable /
 * button / slider), so typing a space in the search box, or activating the
 * focused play button with Space, still works as expected (no double toggle).
 * Space's default page-scroll is prevented when we handle it.
 *
 * Mount once near the composition root.
 */
export function usePlayerHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code !== 'Space' && event.key !== ' ') return;
      // Don't hijack Space with a modifier (e.g. Ctrl+Space).
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        const role = target.getAttribute('role');
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'BUTTON' ||
          role === 'button' ||
          role === 'slider' ||
          target.isContentEditable
        ) {
          return;
        }
      }

      event.preventDefault(); // stop the default page scroll
      playerController.togglePlayPause();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
