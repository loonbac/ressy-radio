import {render, screen} from '@testing-library/react';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import { describe, expect, it } from 'vitest';
import Button from '../Button';

describe('Button', () => {
  it('renders its children', () => {
    renderWithI18n(<Button>Click me</Button>);
    expect(screen.getByRole('button', { name: 'Click me' })).toBeInTheDocument();
  });

  it('is disabled when the disabled prop is true', () => {
    renderWithI18n(<Button disabled>Disabled</Button>);
    const btn = screen.getByRole('button', { name: 'Disabled' });
    expect(btn).toBeDisabled();
  });

  it('defaults to type="button" so it never accidentally submits a form', () => {
    renderWithI18n(<Button>Action</Button>);
    const btn = screen.getByRole('button', { name: 'Action' });
    expect(btn).toHaveAttribute('type', 'button');
  });
});