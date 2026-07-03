import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './common.module.css';

/**
 * IconButton — square, compact button used for transport and inline icon
 * actions. Same hover glow as `Button` but sized as a 2em square so a glyph
 * (SVG or emoji) is visually centered. `ariaLabel` is required because the
 * button has no text content for screen readers.
 */
export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  children: ReactNode;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
}

const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    { children, ariaLabel, disabled = false, className, type = 'button', onClick, ...rest },
    ref,
  ) {
    const composed = [styles.iconButton, className].filter(Boolean).join(' ');
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={composed}
        onClick={disabled ? undefined : onClick}
        {...rest}
      >
        {children}
      </button>
    );
  },
);

export default IconButton;