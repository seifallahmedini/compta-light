import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY } from '../lib/theme';
import { ThemeSwitch } from './ThemeSwitch';

function stubSystem(light: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: light,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

describe('ThemeSwitch', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it('follows the system theme by default', () => {
    stubSystem(true);
    render(<ThemeSwitch />);
    expect(screen.getByRole('radio', { name: 'Auto' })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('applies and remembers an explicit choice', async () => {
    stubSystem(true);
    render(<ThemeSwitch />);
    await userEvent.click(screen.getByRole('radio', { name: 'Sombre' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('restores the saved choice and clears it when going back to Auto', async () => {
    stubSystem(false);
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    render(<ThemeSwitch />);
    expect(screen.getByRole('radio', { name: 'Clair' })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe('light');
    await userEvent.click(screen.getByRole('radio', { name: 'Auto' }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
