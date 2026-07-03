import {fireEvent, render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ArtworkRef } from '../../../../types/music';
import TrackTable from '../TrackTable';

const ARTWORK: ArtworkRef = {
  objectUrl: 'blob:test-track-artwork',
  width: 320,
  height: 320,
  source: 'embedded',
};

const TRACKS = [
  {
    id: 'track-1',
    title: 'Wildlife Analysis',
    artists: ['Boards of Canada'],
    album: 'Music Has the Right to Children',
    durationSeconds: 254,
    artwork: ARTWORK,
  },
  {
    id: 'track-2',
    title: 'An Eagle in Your Mind',
    artists: ['Boards of Canada'],
    album: 'Music Has the Right to Children',
    durationSeconds: 387,
  },
  {
    id: 'track-3',
    title: 'Archangel',
    artists: ['Burial'],
    album: 'Untrue',
    durationSeconds: 272,
  },
];

describe('TrackTable', () => {
  it('renders one row per track', () => {
    renderWithI18n(<TrackTable tracks={TRACKS} onPlayTrack={vi.fn()} />);

    const rows = screen.getAllByTestId('track-row');
    expect(rows).toHaveLength(3);
    expect(screen.getByText('Wildlife Analysis')).toBeInTheDocument();
    expect(screen.getByText('An Eagle in Your Mind')).toBeInTheDocument();
    expect(screen.getByText('Archangel')).toBeInTheDocument();
  });

  it('formats duration using mm:ss', () => {
    renderWithI18n(<TrackTable tracks={TRACKS} onPlayTrack={vi.fn()} />);

    expect(screen.getByText('4:14')).toBeInTheDocument(); // 254s
    expect(screen.getByText('6:27')).toBeInTheDocument(); // 387s
    expect(screen.getByText('4:32')).toBeInTheDocument(); // 272s
  });

  it('formats duration as h:mm:ss when an hour or longer', () => {
    renderWithI18n(
      <TrackTable
        tracks={[
          {
            id: 't',
            title: 'Long Mix',
            artists: ['DJ Long'],
            album: 'Long Mixes',
            durationSeconds: 3725,
          },
        ]}
        onPlayTrack={vi.fn()}
      />,
    );

    expect(screen.getByText('1:02:05')).toBeInTheDocument();
  });

  it('calls onPlayTrack with the track id when a row is clicked', async () => {
    const onPlayTrack = vi.fn();
    const user = userEvent.setup();
    renderWithI18n(<TrackTable tracks={TRACKS} onPlayTrack={onPlayTrack} />);

    const rows = screen.getAllByTestId('track-row');
    await user.click(rows[2]!);

    expect(onPlayTrack).toHaveBeenCalledTimes(1);
    expect(onPlayTrack).toHaveBeenCalledWith('track-3');
  });

  it('calls onPlayTrack when Enter is pressed on a focused row', async () => {
    const onPlayTrack = vi.fn();
    const user = userEvent.setup();
    renderWithI18n(<TrackTable tracks={TRACKS} onPlayTrack={onPlayTrack} />);

    const row = screen.getAllByTestId('track-row')[0]!;
    row.focus();
    await user.keyboard('{Enter}');

    expect(onPlayTrack).toHaveBeenCalledWith('track-1');
  });

  it('highlights the selected track row', () => {
    const { container } = renderWithI18n(
      <TrackTable tracks={TRACKS} selectedTrackId="track-2" onPlayTrack={vi.fn()} />,
    );

    const selectedRow = screen.getAllByTestId('track-row')[1]!;
    expect(selectedRow.getAttribute('aria-selected')).toBe('true');
    expect(selectedRow.getAttribute('aria-current')).toBe('true');
    expect(selectedRow.className).toMatch(/trackRowSelected/);

    const otherRow = screen.getAllByTestId('track-row')[0]!;
    expect(otherRow.getAttribute('aria-selected')).toBe('false');
    expect(otherRow.className).not.toMatch(/trackRowSelected/);

    // sanity-check that we did not duplicate-assert via container queries
    expect(container.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
  });

  it('shows the EmptyState when no tracks are provided', () => {
    renderWithI18n(<TrackTable tracks={[]} onPlayTrack={vi.fn()} />);

    expect(screen.getByTestId('track-table-empty')).toBeInTheDocument();
    expect(screen.getByText(/no tracks to show/i)).toBeInTheDocument();
    expect(screen.queryByTestId('track-row')).toBeNull();
  });

  it('does not render the queue button when onQueueTrack is omitted', () => {
    renderWithI18n(<TrackTable tracks={TRACKS} onPlayTrack={vi.fn()} />);

    expect(screen.queryByTestId('track-row-queue-button')).toBeNull();
  });

  it('calls onQueueTrack when the queue button is clicked and does not play the track', async () => {
    const onPlayTrack = vi.fn();
    const onQueueTrack = vi.fn();
    const user = userEvent.setup();
    renderWithI18n(
      <TrackTable
        tracks={TRACKS}
        onPlayTrack={onPlayTrack}
        onQueueTrack={onQueueTrack}
      />,
    );

    const queueButtons = screen.getAllByTestId('track-row-queue-button');
    expect(queueButtons).toHaveLength(3);
    await user.click(queueButtons[1]!);

    expect(onQueueTrack).toHaveBeenCalledTimes(1);
    expect(onQueueTrack).toHaveBeenCalledWith('track-2');
    expect(onPlayTrack).not.toHaveBeenCalled();
  });

  it('calls onQueueTrack when the row is right-clicked', () => {
    const onPlayTrack = vi.fn();
    const onQueueTrack = vi.fn();
    renderWithI18n(
      <TrackTable
        tracks={TRACKS}
        onPlayTrack={onPlayTrack}
        onQueueTrack={onQueueTrack}
      />,
    );

    const rows = screen.getAllByTestId('track-row');
    fireEvent.contextMenu(rows[2]!);

    expect(onQueueTrack).toHaveBeenCalledWith('track-3');
    expect(onPlayTrack).not.toHaveBeenCalled();
  });
});