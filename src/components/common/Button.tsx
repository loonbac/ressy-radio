import { forwardRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './common.module.css';

/**
 * Button — LOON-themed action button matching the Svelte `Btn.svelte`
 * reference. Renders an inline-block `<button>` with the LOON dark surface,
 * taupe border, and cyan hover glow. Three variants (`primary`, `ghost`,
 * `danger`) cover most app actions; consumers can pass `className` to
 * extend the layout (e.g. width:auto in a flex row).
 */
export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  children: ReactNode;
  variant?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  className?: string;
}

function cx(...parts: Array<string | false | undefined | null>): string {
  return parts.filter(Boolean).join(' ');
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    children,
    variant = 'primary',
    disabled = false,
    className,
    type = 'button',
    onClick,
    ...rest
  },
  ref,
) {
  const variantClass =
    variant === 'ghost'
      ? styles.btnGhost
      : variant === 'danger'
        ? styles.btnDanger
        : undefined;

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      className={cx(styles.btn, variantClass, className)}
      onClick={disabled ? undefined : onClick}
      {...rest}
    >
      {children}
    </button>
  );
});

export default Button;