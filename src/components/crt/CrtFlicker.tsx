import styles from './crt.module.css';

/**
 * CrtFlicker — full-viewport CRT brightness flicker.
 *
 * Renders a fixed, decorative black overlay whose opacity pulses a few
 * percent, reading as the subtle brightness wobble of an old CRT. It is an
 * ISOLATED compositor layer, not a wrapper around the page: animating the
 * opacity of one fixed layer is GPU-cheap, whereas the old approach (a
 * wrapper that animated the opacity of all page content) re-rasterized the
 * entire DOM every frame.
 *
 * Decorative only: `aria-hidden`, `pointer-events: none`. Auto-disabled by
 * the `prefers-reduced-motion` guard (motion.css + crt.module.css).
 */
function CrtFlicker() {
  return <div className={styles.flicker} aria-hidden="true" />;
}

export default CrtFlicker;
