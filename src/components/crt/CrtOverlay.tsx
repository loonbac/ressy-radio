import styles from './crt.module.css';

/**
 * CrtOverlay — full-viewport scanline + vignette layer.
 *
 * Decorative only: `aria-hidden`, `pointer-events: none`, sits above content
 * via z-index but below controls (cursor, modals) that need to remain
 * interactive. The visual contract matches the LOON Svelte reference — see
 * `loonbac.github.io/frontend/src/lib/components/atoms/CrtOverlay.svelte`.
 */
function CrtOverlay() {
  return <div className={styles.overlay} aria-hidden="true" />;
}

export default CrtOverlay;
