import type { ReactNode } from 'react';
import Button from './Button';
import Icon from './Icon';
import type { IconName } from './Icon';
import styles from './common.module.css';

/**
 * EmptyState — centered title + hint + optional CTA. Used by library,
 * playlist, and queue surfaces when their data set is empty or a filter
 * yields no rows. Keeps copy and the action button co-located so feature
 * components only provide the strings.
 *
 * When `icon` is provided, renders a large cyan halo icon above the title
 * for visual presence in the workspace empty-state slot. The icon name maps
 * to the unified <Icon /> component (stroke SVG, inherits currentColor).
 */
export interface EmptyStateProps {
  title: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Icon name from the unified Icon component. When provided, renders a
   *  large cyan halo glyph above the title for a stronger hero presence. */
  icon?: IconName;
  /** Optional secondary CTA (ghost variant). */
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  children?: ReactNode;
  className?: string;
}

function EmptyState({
  title,
  hint,
  actionLabel,
  onAction,
  icon,
  secondaryActionLabel,
  onSecondaryAction,
  children,
  className,
}: EmptyStateProps) {
  const composed = [styles.emptyState, icon ? styles.emptyStateHero : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={composed} role="status">
      {icon ? (
        <div className={styles.emptyStateIconHalo} aria-hidden="true">
          <Icon name={icon} size={36} />
        </div>
      ) : null}
      <p className={styles.emptyStateTitle}>{title}</p>
      {hint ? <p className={styles.emptyStateHint}>{hint}</p> : null}
      {actionLabel && onAction ? (
        <div className={styles.emptyStateActions}>
          <Button variant="primary" onClick={onAction}>
            {actionLabel}
          </Button>
          {secondaryActionLabel && onSecondaryAction ? (
            <Button variant="ghost" onClick={onSecondaryAction}>
              {secondaryActionLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

/**
 * OnboardingEmptyState — the very-first-launch empty state for the library
 * surface. Renders three numbered steps explaining what will happen when the
 * user picks a folder, so the page reads as a real onboarding flow instead
 * of a one-line "select a folder" message.
 *
 * The steps are passed as ReactNode so the host can localise them via the
 * i18n table. The component owns layout and styling; the host owns copy.
 */
export interface OnboardingStep {
  /** Short label (1-3 words, used as the chip text). */
  label: string;
  /** One-sentence description of what happens at this step. */
  description: string;
}

export interface OnboardingEmptyStateProps {
  /** Big headline at the top, e.g. "Bienvenido a musica". */
  title: string;
  /** One-line subheadline below the title. */
  subtitle: string;
  /** Three steps (typically: pick folder → scan → play). */
  steps: ReadonlyArray<OnboardingStep>;
  /** Optional hero image (e.g. the app mascot). When provided it replaces the
   *  default library glyph and renders as a circular avatar in the halo. */
  heroImageSrc?: string;
  /** CTA button label, e.g. "Elegir carpeta". */
  actionLabel: string;
  onAction: () => void;
  /** Optional secondary CTA label, e.g. "Ver docs". */
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

function OnboardingEmptyState({
  title,
  subtitle,
  steps,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  heroImageSrc,
}: OnboardingEmptyStateProps) {
  return (
    <div className={styles.onboarding} role="status" data-testid="onboarding-empty-state">
      <div className={styles.onboardingHero} aria-hidden="true">
        {heroImageSrc ? (
          <img src={heroImageSrc} alt="" className={styles.onboardingHeroImage} />
        ) : (
          <Icon name="library" size={56} />
        )}
      </div>
      <h2 className={styles.onboardingTitle}>{title}</h2>
      <p className={styles.onboardingSubtitle}>{subtitle}</p>

      <ol className={styles.onboardingSteps}>
        {steps.map((step, index) => (
          <li key={index} className={styles.onboardingStep}>
            <span className={styles.onboardingStepNumber} aria-hidden="true">
              {index + 1}
            </span>
            <div className={styles.onboardingStepBody}>
              <p className={styles.onboardingStepLabel}>{step.label}</p>
              <p className={styles.onboardingStepDescription}>{step.description}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className={styles.onboardingActions}>
        <Button variant="primary" onClick={onAction}>
          {actionLabel}
        </Button>
        {secondaryActionLabel && onSecondaryAction ? (
          <Button variant="ghost" onClick={onSecondaryAction}>
            {secondaryActionLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export default EmptyState;
export { OnboardingEmptyState };