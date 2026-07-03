import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import { describe, expect, it } from 'vitest';
import StatusPanel from '../StatusPanel';

describe('StatusPanel', () => {
  it('renders the message for kind=error', () => {
    renderWithI18n(<StatusPanel kind="error" message="Playback failed" />);
    expect(screen.getByText('Playback failed')).toBeInTheDocument();
  });

  it('uses the alert role for error so screen readers announce it', () => {
    renderWithI18n(<StatusPanel kind="error" message="Boom" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Boom');
  });

  it('renders the action button when actionLabel + onAction are provided', () => {
    const onAction = () => undefined;
    renderWithI18n(
      <StatusPanel kind="empty" message="No tracks" actionLabel="Rescan" onAction={onAction} />,
    );
    expect(screen.getByRole('button', { name: 'Rescan' })).toBeInTheDocument();
  });
});