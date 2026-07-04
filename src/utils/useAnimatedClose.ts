import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * useAnimatedClose — play an exit animation before unmounting a modal/panel.
 *
 * Modals are conditionally rendered (`open && <Modal/>`), so calling the
 * parent's `onClose` directly unmounts them instantly and no exit animation
 * can play. This hook inserts a "closing" phase: `requestClose()` flips
 * `closing` to true (the component switches to its `anim-*-out` classes) and
 * the real `onClose` fires after `durationMs` — matching the CSS animation.
 *
 * Usage:
 *   const { closing, requestClose } = useAnimatedClose(onClose);
 *   <div className={closing ? 'anim-fade-out' : 'anim-fade-in'} …>
 */
export function useAnimatedClose(
  onClose: () => void,
  durationMs = 180,
): { closing: boolean; requestClose: () => void } {
  const [closing, setClosing] = useState(false);
  const firedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const requestClose = useCallback(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    setClosing(true);
    timerRef.current = window.setTimeout(() => onCloseRef.current(), durationMs);
  }, [durationMs]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return { closing, requestClose };
}
