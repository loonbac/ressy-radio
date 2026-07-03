import type { ReactNode } from 'react';
import styles from './common.module.css';

/**
 * Card — content container with an optional small uppercase title bar.
 * Mirrors the LOON `Card.svelte` reference. When `hover` is true the card
 * lifts on hover and the border shifts to cyan. `className` is appended so
 * feature layouts (grids, list rows) can compose positioning.
 */
export interface CardProps {
  title?: string;
  hover?: boolean;
  children?: ReactNode;
  className?: string;
}

function Card({ title, hover = false, children, className }: CardProps) {
  const composed = [
    styles.card,
    hover ? styles.cardHoverable : undefined,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={composed}>
      {title ? <div className={styles.cardTitle}>{title}</div> : null}
      <div className={styles.cardBody}>{children}</div>
    </div>
  );
}

export default Card;