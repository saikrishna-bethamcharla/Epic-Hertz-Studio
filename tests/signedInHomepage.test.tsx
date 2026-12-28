// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { User } from '@supabase/supabase-js';

vi.mock('../src/account/MyStudio', () => ({ default: () => <h1>My Studio page</h1> }));
vi.mock('../src/subtitle-tool/LandingScrollCraft', () => ({ default: () => <h1>Homepage</h1> }));

import SubtitleTool from '../src/subtitle-tool/SubtitleTool';
import { rememberStartPage } from '../src/account/startPage';

const user = { id: 'user-1' } as User;
const heading = (name: string) => screen.findByRole('heading', { name });

describe('homepage for signed-in people', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens the homepage and moves between it and My Studio', async () => {
    render(<SubtitleTool accountUser={user} />);
    await heading('Homepage');

    fireEvent.click(screen.getByRole('button', { name: 'My Studio' }));
    await heading('My Studio page');

    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    await heading('Homepage');

    fireEvent.click(screen.getByRole('button', { name: 'My Studio' }));
    await heading('My Studio page');
    fireEvent.click(screen.getByRole('button', { name: 'Epic Hertz homepage' }));
    await heading('Homepage');
  });

  it('stays in My Studio after a refresh', async () => {
    render(<SubtitleTool accountUser={user} />);
    fireEvent.click(await screen.findByRole('button', { name: 'My Studio' }));
    await heading('My Studio page');
    cleanup();
    render(<SubtitleTool accountUser={user} />);
    await heading('My Studio page');
  });

  it('opens My Studio straight after signing in', async () => {
    rememberStartPage('studio');
    render(<SubtitleTool accountUser={user} />);
    await heading('My Studio page');
  });

  it('opens My Studio in the Windows app', async () => {
    vi.stubGlobal('epicDesktop', {});
    render(<SubtitleTool accountUser={user} />);
    await heading('My Studio page');
  });

  it('always shows signed-out visitors the homepage', async () => {
    rememberStartPage('studio');
    render(<SubtitleTool accountUser={null} />);
    await heading('Homepage');
    expect(screen.queryByRole('button', { name: 'My Studio' })).toBeNull();
  });
});
