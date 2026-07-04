import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import { resetSubsonicCredsCache } from '../../../services/subsonicCreds';
import MobileAppsSection from '../MobileAppsSection';

// ---------------------------------------------------------------------------
// fetch stub — /api/subsonic-creds GET/PUT/DELETE
// ---------------------------------------------------------------------------

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

interface StubOptions {
  creds: { configured: boolean; prefix?: string; username?: string };
  putStatus?: number;
  putUsername?: string;
}

function stubFetch({ creds, putStatus = 200, putUsername = 'loonbac@movil' }: StubOptions) {
  const mock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    void input;
    const method = init?.method ?? 'GET';
    if (method === 'GET') return Promise.resolve(jsonResponse(creds));
    if (method === 'PUT') {
      return Promise.resolve(
        putStatus === 200
          ? jsonResponse({ username: putUsername })
          : ({
              ok: false,
              status: putStatus,
              headers: new Headers(),
              text: () => Promise.resolve('ese usuario ya está en uso, elige otro'),
            } as unknown as Response),
      );
    }
    return Promise.resolve({ ok: true, status: 204 } as unknown as Response);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

beforeEach(() => {
  resetSubsonicCredsCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('MobileAppsSection — setup (not configured)', () => {
  it('shows the setup form with the Discord prefix chip', async () => {
    stubFetch({ creds: { configured: false, prefix: 'loonbac' } });
    renderWithI18n(<MobileAppsSection />);

    expect(await screen.findByTestId('mobile-setup')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('mobile-prefix').textContent).toBe('loonbac@'));
    expect(screen.getByTestId('mobile-server-url').textContent).toBe(window.location.origin);
    expect(screen.queryByTestId('mobile-saved')).not.toBeInTheDocument();
  });

  it('saves suffix + password and switches to the saved view', async () => {
    const mock = stubFetch({
      creds: { configured: false, prefix: 'loonbac' },
      putUsername: 'loonbac@radio',
    });
    renderWithI18n(<MobileAppsSection />);
    await screen.findByTestId('mobile-setup');

    await userEvent.type(screen.getByTestId('mobile-suffix'), 'radio');
    await userEvent.type(screen.getByTestId('mobile-password'), 'secreta9');
    await userEvent.click(screen.getByTestId('mobile-save'));

    await screen.findByTestId('mobile-saved');
    const put = mock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'PUT');
    expect(JSON.parse((put![1] as RequestInit).body as string)).toEqual({
      suffix: 'radio',
      password: 'secreta9',
    });
    // The full composed username (from the server) is displayed.
    expect(screen.getByTestId('mobile-username-value').textContent).toBe('loonbac@radio');
    expect(screen.getByTestId('mobile-saved-title')).toBeInTheDocument();
    // Password field is gone — never displayed once saved.
    expect(screen.queryByTestId('mobile-password')).not.toBeInTheDocument();
  });

  it('save stays disabled until suffix (2+) and password (6+) are valid', async () => {
    stubFetch({ creds: { configured: false, prefix: 'loonbac' } });
    renderWithI18n(<MobileAppsSection />);
    await screen.findByTestId('mobile-setup');

    const save = screen.getByTestId('mobile-save');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByTestId('mobile-suffix'), 'r');
    await userEvent.type(screen.getByTestId('mobile-password'), 'clave1');
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByTestId('mobile-suffix'), 'adio');
    expect(save).toBeEnabled();
  });

  it('surfaces the server error when the username is taken', async () => {
    stubFetch({ creds: { configured: false, prefix: 'loonbac' }, putStatus: 409 });
    renderWithI18n(<MobileAppsSection />);
    await screen.findByTestId('mobile-setup');

    await userEvent.type(screen.getByTestId('mobile-suffix'), 'radio');
    await userEvent.type(screen.getByTestId('mobile-password'), 'secreta9');
    await userEvent.click(screen.getByTestId('mobile-save'));

    const msg = await screen.findByTestId('mobile-message');
    expect(msg.textContent).toContain('ya está en uso');
    expect(screen.queryByTestId('mobile-saved')).not.toBeInTheDocument();
  });
});

describe('MobileAppsSection — saved view (configured)', () => {
  const savedCreds = { configured: true, prefix: 'loonbac', username: 'loonbac@radio' };

  it('shows the saved summary without any password', async () => {
    stubFetch({ creds: savedCreds });
    renderWithI18n(<MobileAppsSection />);

    await screen.findByTestId('mobile-saved');
    expect(screen.getByTestId('mobile-username-value').textContent).toBe('loonbac@radio');
    expect(screen.queryByTestId('mobile-password')).not.toBeInTheDocument();
    expect(screen.getByTestId('mobile-change-password')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-remove')).toBeInTheDocument();
  });

  it('changes the password with an empty suffix (username kept)', async () => {
    const mock = stubFetch({ creds: savedCreds, putUsername: 'loonbac@radio' });
    renderWithI18n(<MobileAppsSection />);
    await screen.findByTestId('mobile-saved');

    await userEvent.click(screen.getByTestId('mobile-change-password'));
    await userEvent.type(screen.getByTestId('mobile-password'), 'nueva-clave');
    await userEvent.click(screen.getByTestId('mobile-save-password'));

    const msg = await screen.findByTestId('mobile-message');
    expect(msg.textContent).toMatch(/updated|actualizada/i);
    const put = mock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'PUT');
    expect(JSON.parse((put![1] as RequestInit).body as string)).toEqual({
      suffix: '',
      password: 'nueva-clave',
    });
    // Back to the summary; the change form is gone.
    expect(screen.queryByTestId('mobile-change-form')).not.toBeInTheDocument();
  });

  it('remove access returns to the setup view', async () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    stubFetch({ creds: savedCreds });
    renderWithI18n(<MobileAppsSection />);
    await screen.findByTestId('mobile-saved');

    await userEvent.click(screen.getByTestId('mobile-remove'));

    await screen.findByTestId('mobile-setup');
    expect(screen.queryByTestId('mobile-saved')).not.toBeInTheDocument();
  });
});

describe('MobileAppsSection — availability', () => {
  it('renders nothing when the endpoint is unavailable (HTML fallback)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'text/html' }),
      } as unknown as Response),
    );
    renderWithI18n(<MobileAppsSection />);

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByTestId('mobile-apps-section')).not.toBeInTheDocument();
  });
});
