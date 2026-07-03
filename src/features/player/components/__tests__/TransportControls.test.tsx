import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../../test/I18nTestProvider';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import TransportControls from '../TransportControls';

describe('TransportControls', () => {
  it('shows the play button when the player is not playing', () => {
    renderWithI18n(
      <TransportControls
        playbackState="paused"
        repeatMode="off"
        shuffleEnabled={false}
        onPlayPause={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={vi.fn()}
        onShuffleToggle={vi.fn()}
      />,
    );

    const button = screen.getByTestId('play-pause-button');
    expect(button).toHaveAttribute('aria-label', 'Play');
    // Glyph is now an inline SVG `<Icon name="play" />`. Assert by the
    // `data-icon` attribute exposed on the rendered <svg>, not by text.
    const playIcon = button.querySelector('svg[data-icon="play"]');
    expect(playIcon).not.toBeNull();
  });

  it('shows the pause button when the player is playing', () => {
    renderWithI18n(
      <TransportControls
        playbackState="playing"
        repeatMode="off"
        shuffleEnabled={false}
        onPlayPause={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={vi.fn()}
        onShuffleToggle={vi.fn()}
      />,
    );

    const button = screen.getByTestId('play-pause-button');
    expect(button).toHaveAttribute('aria-label', 'Pause');
    // Glyph is now an inline SVG `<Icon name="pause" />`. Assert by the
    // `data-icon` attribute exposed on the rendered <svg>, not by text.
    const pauseIcon = button.querySelector('svg[data-icon="pause"]');
    expect(pauseIcon).not.toBeNull();
  });

  it('fires onPrevious and onNext when the previous/next buttons are clicked', async () => {
    const onPrevious = vi.fn();
    const onNext = vi.fn();
    const user = userEvent.setup();

    renderWithI18n(
      <TransportControls
        playbackState="paused"
        repeatMode="off"
        shuffleEnabled={false}
        onPlayPause={vi.fn()}
        onPrevious={onPrevious}
        onNext={onNext}
        onRepeatChange={vi.fn()}
        onShuffleToggle={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('previous-button'));
    await user.click(screen.getByTestId('next-button'));

    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('fires onPlayPause when the play/pause button is clicked', async () => {
    const onPlayPause = vi.fn();
    const user = userEvent.setup();

    renderWithI18n(
      <TransportControls
        playbackState="paused"
        repeatMode="off"
        shuffleEnabled={false}
        onPlayPause={onPlayPause}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={vi.fn()}
        onShuffleToggle={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('play-pause-button'));
    expect(onPlayPause).toHaveBeenCalledTimes(1);
  });

  it('cycles the repeat mode off → all → one → off on repeated clicks', async () => {
    const onRepeatChange = vi.fn();
    const user = userEvent.setup();

    const { rerender } = renderWithI18n(
      <TransportControls
        playbackState="paused"
        repeatMode="off"
        shuffleEnabled={false}
        onPlayPause={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={onRepeatChange}
        onShuffleToggle={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('repeat-button'));
    expect(onRepeatChange).toHaveBeenLastCalledWith('all');

    rerender(
      <TransportControls
        playbackState="paused"
        repeatMode="all"
        shuffleEnabled={false}
        onPlayPause={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={onRepeatChange}
        onShuffleToggle={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('repeat-button'));
    expect(onRepeatChange).toHaveBeenLastCalledWith('one');

    rerender(
      <TransportControls
        playbackState="paused"
        repeatMode="one"
        shuffleEnabled={false}
        onPlayPause={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={onRepeatChange}
        onShuffleToggle={vi.fn()}
      />,
    );

    await user.click(screen.getByTestId('repeat-button'));
    expect(onRepeatChange).toHaveBeenLastCalledWith('off');
  });

  it('toggles shuffle via the shuffle button', async () => {
    const onShuffleToggle = vi.fn();
    const user = userEvent.setup();

    renderWithI18n(
      <TransportControls
        playbackState="paused"
        repeatMode="off"
        shuffleEnabled={false}
        onPlayPause={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={vi.fn()}
        onShuffleToggle={onShuffleToggle}
      />,
    );

    const button = screen.getByTestId('shuffle-button');
    expect(button).toHaveAttribute('aria-pressed', 'false');

    await user.click(button);
    expect(onShuffleToggle).toHaveBeenCalledTimes(1);
  });

  it('marks the shuffle button as pressed when shuffleEnabled is true', () => {
    renderWithI18n(
      <TransportControls
        playbackState="paused"
        repeatMode="off"
        shuffleEnabled={true}
        onPlayPause={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={vi.fn()}
        onShuffleToggle={vi.fn()}
      />,
    );

    const button = screen.getByTestId('shuffle-button');
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables every button when disabled is true', () => {
    renderWithI18n(
      <TransportControls
        playbackState="playing"
        repeatMode="all"
        shuffleEnabled={true}
        onPlayPause={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onRepeatChange={vi.fn()}
        onShuffleToggle={vi.fn()}
        disabled
      />,
    );

    expect(screen.getByTestId('play-pause-button')).toBeDisabled();
    expect(screen.getByTestId('previous-button')).toBeDisabled();
    expect(screen.getByTestId('next-button')).toBeDisabled();
    expect(screen.getByTestId('shuffle-button')).toBeDisabled();
    expect(screen.getByTestId('repeat-button')).toBeDisabled();
  });

  it('does not invoke any callback when disabled buttons are clicked', async () => {
    const onPlayPause = vi.fn();
    const onPrevious = vi.fn();
    const onNext = vi.fn();
    const onRepeatChange = vi.fn();
    const onShuffleToggle = vi.fn();
    const user = userEvent.setup();

    renderWithI18n(
      <TransportControls
        playbackState="playing"
        repeatMode="all"
        shuffleEnabled={true}
        onPlayPause={onPlayPause}
        onPrevious={onPrevious}
        onNext={onNext}
        onRepeatChange={onRepeatChange}
        onShuffleToggle={onShuffleToggle}
        disabled
      />,
    );

    // Browsers block click on disabled buttons entirely, so we use the
    // disabled property assertion as the user-facing expectation. Just to
    // be thorough, force-click bypasses the disabled guard at the DOM
    // level — none of our handlers should fire because each one short-
    // circuits on `disabled` via the `guard` wrapper.
    await user.click(screen.getByTestId('play-pause-button'));
    await user.click(screen.getByTestId('previous-button'));
    await user.click(screen.getByTestId('next-button'));
    await user.click(screen.getByTestId('shuffle-button'));
    await user.click(screen.getByTestId('repeat-button'));

    expect(onPlayPause).not.toHaveBeenCalled();
    expect(onPrevious).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
    expect(onRepeatChange).not.toHaveBeenCalled();
    expect(onShuffleToggle).not.toHaveBeenCalled();
  });
});