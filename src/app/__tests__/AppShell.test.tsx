import {render, screen, within} from '@testing-library/react';
import { renderWithI18n } from '../../test/I18nTestProvider';
import { describe, expect, it } from 'vitest';
import AppShell from '../AppShell';

// ---------------------------------------------------------------------------
// Render helper
// ---------------------------------------------------------------------------

interface RenderOverrides {
  sidebar?: React.ReactNode;
  main?: React.ReactNode;
  queue?: React.ReactNode;
  player?: React.ReactNode;
}

function renderShell(overrides: RenderOverrides = {}) {
  const sidebar =
    'sidebar' in overrides
      ? overrides.sidebar
      : <div data-testid="content-sidebar">Sidebar content</div>;
  const main =
    'main' in overrides ? overrides.main : <div data-testid="content-main">Main content</div>;
  const queue =
    'queue' in overrides ? overrides.queue : <div data-testid="content-queue">Queue content</div>;
  const player =
    'player' in overrides
      ? overrides.player
      : <div data-testid="content-player">Player content</div>;

  return renderWithI18n(
    <AppShell sidebar={sidebar} main={main} queue={queue} player={player} />,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AppShell', () => {
  it('renders all four grid areas (sidebar, main, queue, player)', () => {
    renderShell();

    expect(screen.getByTestId('app-shell')).toBeInTheDocument();
    expect(screen.getByTestId('app-shell-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('app-shell-main')).toBeInTheDocument();
    expect(screen.getByTestId('app-shell-queue')).toBeInTheDocument();
    expect(screen.getByTestId('app-shell-player')).toBeInTheDocument();
  });

  it('passes the sidebar child into the sidebar area', () => {
    renderShell({ sidebar: <div data-testid="custom-sidebar">My sidebar</div> });

    const slot = screen.getByTestId('app-shell-sidebar');
    expect(slot).toContainElement(screen.getByTestId('custom-sidebar'));
    expect(screen.getByText('My sidebar')).toBeInTheDocument();
  });

  it('passes the main child into the main area', () => {
    renderShell({ main: <div data-testid="custom-main">My main</div> });

    const slot = screen.getByTestId('app-shell-main');
    expect(slot).toContainElement(screen.getByTestId('custom-main'));
    expect(screen.getByText('My main')).toBeInTheDocument();
  });

  it('passes the queue child into the queue area', () => {
    renderShell({ queue: <div data-testid="custom-queue">My queue</div> });

    const slot = screen.getByTestId('app-shell-queue');
    expect(slot).toContainElement(screen.getByTestId('custom-queue'));
    expect(screen.getByText('My queue')).toBeInTheDocument();
  });

  it('passes the player child into the player area', () => {
    renderShell({ player: <div data-testid="custom-player">My player</div> });

    const slot = screen.getByTestId('app-shell-player');
    expect(slot).toContainElement(screen.getByTestId('custom-player'));
    expect(screen.getByText('My player')).toBeInTheDocument();
  });

  it('hides the queue area when the queue prop is null', () => {
    renderShell({ queue: null });

    const slot = screen.getByTestId('app-shell-queue');
    expect(slot.getAttribute('data-empty')).toBe('true');
    expect(slot.getAttribute('aria-hidden')).toBe('true');
    expect(slot).toBeEmptyDOMElement();
    expect(screen.queryByTestId('content-queue')).toBeNull();
  });

  it('hides the queue area when the queue prop is undefined', () => {
    renderShell({ queue: undefined });

    const slot = screen.getByTestId('app-shell-queue');
    expect(slot.getAttribute('data-empty')).toBe('true');
    expect(screen.queryByTestId('content-queue')).toBeNull();
  });

  it('marks every area slot with the correct data-area attribute', () => {
    renderShell();

    expect(screen.getByTestId('app-shell-sidebar').getAttribute('data-area')).toBe('sidebar');
    expect(screen.getByTestId('app-shell-main').getAttribute('data-area')).toBe('main');
    expect(screen.getByTestId('app-shell-queue').getAttribute('data-area')).toBe('queue');
    expect(screen.getByTestId('app-shell-player').getAttribute('data-area')).toBe('player');
  });

  it('renders complex children (lists, buttons, links) inside each area', () => {
    renderWithI18n(
      <AppShell
        sidebar={
          <ul data-testid="sidebar-list">
            <li>Item 1</li>
            <li>Item 2</li>
          </ul>
        }
        main={
          <div>
            <h1>Main heading</h1>
            <button>Click me</button>
          </div>
        }
        queue={<div data-testid="queue-panel">Queue panel body</div>}
        player={
          <div>
            <span>Now playing: Track A</span>
            <a href="#details">Details</a>
          </div>
        }
      />,
    );

    expect(within(screen.getByTestId('app-shell-sidebar')).getAllByRole('listitem')).toHaveLength(
      2,
    );
    expect(within(screen.getByTestId('app-shell-main')).getByRole('heading')).toHaveTextContent(
      /main heading/i,
    );
    expect(within(screen.getByTestId('app-shell-main')).getByRole('button')).toHaveTextContent(
      /click me/i,
    );
    expect(
      within(screen.getByTestId('app-shell-player')).getByText(/now playing: track a/i),
    ).toBeInTheDocument();
    expect(within(screen.getByTestId('app-shell-player')).getByRole('link')).toHaveAttribute(
      'href',
      '#details',
    );
    expect(
      within(screen.getByTestId('app-shell-queue')).getByTestId('queue-panel'),
    ).toBeInTheDocument();
  });
});