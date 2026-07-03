import type { ReactNode } from 'react';
import CrtOverlay from './CrtOverlay';
import CrtFlicker from './CrtFlicker';

/**
 * CrtFrame — wraps the application in the LOON CRT visual layers.
 *
 * Mounts above all content. Children render normally; the overlay/flicker
 * layers are fixed, aria-hidden, and pointer-events:none so they never
 * interfere with interaction. Toggle flags default ON so the default
 * presentation matches the LOON web desktop.
 *
 * `glow` is reserved for a future phosphor-pulse text-shadow pass on
 * headings; the flag is wired through now so PR-1b / Phase 5 consumers
 * can opt in without changing the public contract.
 */
export interface CrtFrameProps {
  children: ReactNode;
  scanlines?: boolean;
  flicker?: boolean;
  vignette?: boolean;
  glow?: boolean;
}

function CrtFrame({
  children,
  scanlines = true,
  flicker = true,
  vignette = true,
  glow: _glow = true,
}: CrtFrameProps) {
  // The overlay pseudo-elements emit both scanlines and vignette together
  // (matches the Svelte reference). The separate flags exist for future
  // fine-grained control; today, scanlines + vignette are tied to the same
  // overlay layer.
  const showOverlay = scanlines || vignette;
  // Suppress an unused-variable lint without removing the prop from the
  // public contract; future PRs will use it.
  void _glow;

  return (
    <>
      {children}
      {showOverlay && <CrtOverlay />}
      {flicker && <CrtFlicker />}
    </>
  );
}

export default CrtFrame;
