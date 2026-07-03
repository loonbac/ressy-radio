import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { QueueItemViewModel, RepeatMode, TrackViewModel } from '../../../../types/ui';
import QueuePanel from '../QueuePanel';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const TRACK_TEMPLATE: Omit<TrackViewModel, 'id' | 'title'> = {
  artists: ['Boards of Canada'],
  album: 'Music Has the Right to Children',
  durationSeconds: 254,
  fileRef: {
    kind: 'file',
    file: new File(['fake-bytes'], 'track.flac', { type: 'audio/flac' }),
    relativePath: 'track.flac',
    size: 12345,
    lastModified: 1700000000000,
  },
};

function makeTrack(
  overrides: Partial<TrackViewModel> & Pick<TrackViewModel, 'id' | 'title'>,
): TrackViewModel {
  return { ...TRACK_TEMPLATE, ...overrides };
}

function makeQueueItem(
  overrides: Partial<QueueItemViewModel> & Pick<QueueItemViewModel, 'id' | 'trackId'>,
): QueueItemViewModel {
  const track = makeTrack({
    id: overrides.trackId,
    title: overrides.track?.title ?? `Track ${overrides.trackId}`,
  });
  const item: QueueItemViewModel = {
    id: overrides.id,
    trackId: overrides.trackId,
    track,
    source: overrides.source ?? 'library',
  };
  if (overrides.sourceId !== undefined) item.sourceId = overrides.sourceId;
  return item;
}

const UPCOMING: QueueItemViewModel[] = [
  makeQueueItem({
    id: 'qe-1',
    trackId: 't1',
    track: makeTrack({ id: 't1', title: 'Wildlife Analysis' }),
    source: 'library',
  }),
  makeQueueItem({
    id: 'qe-2',
    trackId: 't2',
    track: makeTrack({ id: 't2', title: 'An Eagle in Your Mind' }),
    source: 'playlist',
    sourceId: 'pl-1',
  }),
  makeQueueItem({
    id: 'qe-3',
    trackId: 't3',
    track: makeTrack({ id: 't3', title: 'Archangel' }),
    source: 'manual',
  }),
];

const HISTORY: QueueItemViewModel[] = [
  makeQueueItem({
    id: 'qh-1',
    trackId: 't0',
    track: makeTrack({ id: 't0', title: 'Earlier Track' }),
    source: 'library',
  }),
];

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------

interface RenderOverrides {
  visible?: boolean;
  items?: QueueItemViewModel[];
  history?: QueueItemViewModel[];
  cursor?: number;
  shuffleEnabled?: boolean;
  repeatMode?: RepeatMode;
  onClose?: () => void;
  onPlayItem?: (queueEntryId: string) => void;
  onRemoveItem?: (queueEntryId: string) => void;
  onReorder?: (fromIndex: number, toIndex: number) => void;
  onClear?: () => void;
}

function renderPanel(overrides: RenderOverrides = {}) {
  const props = {
    visible: true,
    items: UPCOMING,
    history: [],
    cursor: -1,
    shuffleEnabled: false,
    repeatMode: 'off' as RepeatMode,
    onClose: vi.fn(),
    onPlayItem: vi.fn(),
    onRemoveItem: vi.fn(),
    onReorder: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  };
  return { ...renderWithI18n(<QueuePanel {...props} />), props };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('QueuePanel', () => {
  it('shows empty state when there are no items and no history', () => {
    renderPanel({ items: [], history: [], cursor: -1 });

    expect(screen.getByTestId('queue-panel')).toBeInTheDocument();
    expect(screen.getByTestId('queue-list-empty')).toBeInTheDocument();
    expect(screen.getByText(/queue is empty/i)).toBeInTheDocument();
    // Clear button should be disabled when there's nothing to clear.
    expect(screen.getByTestId('queue-panel-clear')).toBeDisabled();
    // No items rendered.
    expect(screen.queryByTestId('queue-list-items')).toBeNull();
    expect(screen.queryByTestId('queue-history-section')).toBeNull();
  });

  it('renders queue items when present', () => {
    renderPanel();

    expect(screen.getByTestId('queue-list')).toBeInTheDocument();
    const rows = screen.getAllByTestId('queue-row');
    expect(rows).toHaveLength(UPCOMING.length);

    // Titles and artists render in order.
    expect(rows[0]!).toHaveTextContent('Wildlife Analysis');
    expect(rows[0]!).toHaveTextContent('Boards of Canada');
    expect(rows[1]!).toHaveTextContent('An Eagle in Your Mind');
    expect(rows[2]!).toHaveTextContent('Archangel');

    // Source labels per item.
    expect(rows[0]!).toHaveTextContent(/from library/i);
    expect(rows[1]!).toHaveTextContent(/from playlist/i);
    expect(rows[2]!).toHaveTextContent(/manual queue/i);

    // Durations are formatted.
    expect(rows[0]!).toHaveTextContent('4:14'); // 254s
  });

  it('highlights the current item based on cursor', () => {
    renderPanel({ cursor: 1 });

    const rows = screen.getAllByTestId('queue-row');
    // The row at cursor=1 carries data-current="true" and the queueItemCurrent class.
    expect(rows[1]!.getAttribute('data-current')).toBe('true');
    expect(rows[1]!.className).toMatch(/queueItemCurrent/);

    // Other rows are not current.
    expect(rows[0]!.getAttribute('data-current')).toBe('false');
    expect(rows[0]!.className).not.toMatch(/queueItemCurrent/);
    expect(rows[2]!.getAttribute('data-current')).toBe('false');
    expect(rows[2]!.className).not.toMatch(/queueItemCurrent/);

    // Move buttons on the current row are disabled — the user shouldn't be
    // able to reorder the currently-playing item.
    expect(
      withinRow(rows[1]!).getByTestId('queue-row-move-up'),
    ).toBeDisabled();
    expect(
      withinRow(rows[1]!).getByTestId('queue-row-move-down'),
    ).toBeDisabled();
  });

  it('calls onRemoveItem when the remove (×) button is clicked', async () => {
    const onRemoveItem = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onRemoveItem });

    const removeButtons = screen.getAllByTestId('queue-row-remove');
    expect(removeButtons).toHaveLength(UPCOMING.length);

    await user.click(removeButtons[1]!);

    expect(onRemoveItem).toHaveBeenCalledTimes(1);
    expect(onRemoveItem).toHaveBeenCalledWith('qe-2');
  });

  it('calls onClear when the Clear button is clicked', async () => {
    const onClear = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onClear });

    const clearBtn = screen.getByTestId('queue-panel-clear');
    expect(clearBtn).not.toBeDisabled();
    await user.click(clearBtn);

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when the Close button is clicked', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onClose });

    await user.click(screen.getByTestId('queue-panel-close'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the history section when history has items', () => {
    renderPanel({ history: HISTORY });

    expect(screen.getByTestId('queue-history-section')).toBeInTheDocument();
    const historyRows = screen.getAllByTestId('queue-history-row');
    expect(historyRows).toHaveLength(HISTORY.length);
    expect(historyRows[0]!).toHaveTextContent('Earlier Track');

    // Upcoming rows still render alongside the history section.
    const upcomingRows = screen.getAllByTestId('queue-row');
    expect(upcomingRows).toHaveLength(UPCOMING.length);

    // Header count reflects the combined total.
    expect(screen.getByTestId('queue-panel-count')).toHaveTextContent(
      String(UPCOMING.length + HISTORY.length),
    );
  });

  it('does not render anything when visible=false', () => {
    renderPanel({ visible: false });

    // The panel itself is not mounted — no testids at all.
    expect(screen.queryByTestId('queue-panel')).toBeNull();
    expect(screen.queryByTestId('queue-list')).toBeNull();
    expect(screen.queryByTestId('queue-list-empty')).toBeNull();
    expect(screen.queryByTestId('queue-panel-header')).toBeNull();
    expect(screen.queryByTestId('queue-panel-actions')).toBeNull();
  });

  it('calls onPlayItem when an upcoming row is clicked', async () => {
    const onPlayItem = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onPlayItem });

    const rows = screen.getAllByTestId('queue-row');
    await user.click(rows[2]!);

    expect(onPlayItem).toHaveBeenCalledTimes(1);
    expect(onPlayItem).toHaveBeenCalledWith('qe-3');
  });

  it('calls onReorder with the correct indices when move-up is clicked', async () => {
    const onReorder = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onReorder });

    const moveUpButtons = screen.getAllByTestId('queue-row-move-up');
    // First row has move-up disabled; click the second row's button.
    expect(moveUpButtons[0]).toBeDisabled();
    await user.click(moveUpButtons[1]!);

    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(1, 0);
  });

  it('calls onReorder with the correct indices when move-down is clicked', async () => {
    const onReorder = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onReorder });

    const moveDownButtons = screen.getAllByTestId('queue-row-move-down');
    // Last row has move-down disabled; click the first row's button.
    expect(moveDownButtons[moveDownButtons.length - 1]).toBeDisabled();
    await user.click(moveDownButtons[0]!);

    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(0, 1);
  });

  it('reflects shuffle + repeat mode in the header status indicators', () => {
    const { rerender } = renderPanel({ shuffleEnabled: false, repeatMode: 'off' });

    const shuffleIndicator = screen.getByTestId('queue-panel-shuffle');
    const repeatIndicator = screen.getByTestId('queue-panel-repeat');

    expect(shuffleIndicator.getAttribute('data-active')).toBe('false');
    expect(shuffleIndicator).toHaveTextContent(/shuffle off/i);
    expect(repeatIndicator.getAttribute('data-active')).toBe('false');
    expect(repeatIndicator.getAttribute('data-mode')).toBe('off');
    expect(repeatIndicator).toHaveTextContent(/repeat off/i);

    // Re-render with shuffle + repeat on.
    rerender(
      <QueuePanel
        visible
        items={UPCOMING}
        history={[]}
        cursor={-1}
        shuffleEnabled
        repeatMode="all"
        onClose={vi.fn()}
        onPlayItem={vi.fn()}
        onRemoveItem={vi.fn()}
        onReorder={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByTestId('queue-panel-shuffle').getAttribute('data-active')).toBe('true');
    expect(screen.getByTestId('queue-panel-shuffle')).toHaveTextContent(/shuffle on/i);
    expect(screen.getByTestId('queue-panel-repeat').getAttribute('data-active')).toBe('true');
    expect(screen.getByTestId('queue-panel-repeat').getAttribute('data-mode')).toBe('all');
    expect(screen.getByTestId('queue-panel-repeat')).toHaveTextContent(/repeat all/i);
  });
});

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/**
 * within-equivalent helper for finding testids scoped to a single row.
 * Avoids pulling in @testing-library/dom's `within` directly so this file
 * stays a drop-in for the project's existing test patterns.
 */
function withinRow(row: HTMLElement): { getByTestId: (id: string) => HTMLElement } {
  return {
    getByTestId: (id: string) => {
      const match = row.querySelector(`[data-testid="${id}"]`);
      if (!match) throw new Error(`No element with testid "${id}" inside row`);
      return match as HTMLElement;
    },
  };
}
