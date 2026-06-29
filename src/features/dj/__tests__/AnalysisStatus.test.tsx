import { screen } from '@testing-library/react';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import { describe, expect, it, beforeEach } from 'vitest';
import AnalysisStatus from '../components/AnalysisStatus';
import { useDjStore } from '../../../stores/djStore';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  useDjStore.setState(
    {
      analysisProgress: {
        queueLength: 0,
        processedCount: 0,
        lastAnalyzed: null,
      },
    },
    false,
  );
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AnalysisStatus', () => {
  it('renders the idle placeholder when nothing has been analyzed', () => {
    renderWithI18n(<AnalysisStatus />);

    expect(screen.getByTestId('dj-analysis-idle')).toBeInTheDocument();
    expect(screen.getByTestId('dj-analysis-idle')).toHaveTextContent(/no tracks analyzed/i);
    expect(screen.getByTestId('dj-analysis-status')).toHaveAttribute('data-idle', 'true');
    expect(screen.queryByTestId('dj-analysis-last')).toBeNull();
  });

  it('renders queue + processed counts from the store', () => {
    useDjStore.setState(
      {
        analysisProgress: {
          queueLength: 200,
          processedCount: 42,
          lastAnalyzed: { trackId: 'tr-x', bpm: 124, key: 'Am' },
        },
      },
      false,
    );

    renderWithI18n(<AnalysisStatus />);

    expect(screen.getByTestId('dj-analysis-status')).toHaveAttribute('data-idle', 'false');
    expect(screen.getByTestId('dj-analysis-queue-row')).toHaveTextContent('200');
    expect(screen.getByTestId('dj-analysis-processed-row')).toHaveTextContent('42');
  });

  it('renders the last-analyzed line with trackId + BPM + key', () => {
    useDjStore.setState(
      {
        analysisProgress: {
          queueLength: 5,
          processedCount: 3,
          lastAnalyzed: { trackId: 'tr-track-1', bpm: 128, key: 'C' },
        },
      },
      false,
    );

    renderWithI18n(<AnalysisStatus />);

    const last = screen.getByTestId('dj-analysis-last');
    expect(last).toBeInTheDocument();
    expect(last).toHaveTextContent('tr-track-1');
    expect(last).toHaveTextContent('128');
    expect(last).toHaveTextContent('C');
  });

  it('uses lastTrackLabel override when provided', () => {
    useDjStore.setState(
      {
        analysisProgress: {
          queueLength: 1,
          processedCount: 1,
          lastAnalyzed: { trackId: 'tr-1', bpm: 120, key: 'G' },
        },
      },
      false,
    );

    renderWithI18n(<AnalysisStatus lastTrackLabel="Song A — Artist B" />);

    const last = screen.getByTestId('dj-analysis-last');
    expect(last).toHaveTextContent('Song A — Artist B');
    expect(last).not.toHaveTextContent('tr-1');
  });
});