import Button from './Button';
import Icon from './Icon';
import type { IconName } from './Icon';
import styles from './common.module.css';

/**
 * StatusPanel — explicit capability/state surface for the library, queue,
 * and player sections. Each `kind` switches the accent color so the user
 * can read the section's state at a glance (no animation, no flicker).
 *
 * The leading icon comes from the unified `<Icon />` component: every kind
 * gets a stroke-based SVG glyph that inherits the LOON palette via
 * `currentColor`. The `loading` kind reuses the `alert` triangle so the
 * surface still reads as "wait / look here" without a separate spinner.
 */
export type StatusPanelKind =
  | 'info'
  | 'loading'
  | 'empty'
  | 'error'
  | 'unsupported'
  | 'success';

export interface StatusPanelProps {
  kind: StatusPanelKind;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

const KIND_ICON: Record<StatusPanelKind, IconName> = {
  info: 'alert',
  loading: 'alert',
  empty: 'folder',
  error: 'alert',
  unsupported: 'alert',
  success: 'check',
};

const KIND_CLASS: Record<StatusPanelKind, string> = {
  info: styles.statusPanelKindInfo ?? '',
  loading: styles.statusPanelKindLoading ?? '',
  empty: styles.statusPanelKindEmpty ?? '',
  error: styles.statusPanelKindError ?? '',
  unsupported: styles.statusPanelKindUnsupported ?? '',
  success: styles.statusPanelKindSuccess ?? '',
};

function StatusPanel({
  kind,
  message,
  actionLabel,
  onAction,
  className,
}: StatusPanelProps) {
  const composed = [styles.statusPanel, 'anim-rise-in', KIND_CLASS[kind], className]
    .filter(Boolean)
    .join(' ');

  const role = kind === 'error' ? 'alert' : 'status';

  return (
    <div className={composed} role={role}>
      <div className={styles.statusPanelAccent} aria-hidden="true" />
      <span className={styles.statusPanelIcon} aria-hidden="true">
        <Icon name={KIND_ICON[kind]} size={14} />
      </span>
      <div className={styles.statusPanelMessage}>{message}</div>
      {actionLabel && onAction ? (
        <Button variant={kind === 'error' ? 'danger' : 'primary'} onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

export default StatusPanel;
