// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const fonts = vi.hoisted(() => ({ loaded: (_fonts: never[]) => {} }));
vi.mock('../src/subtitle-tool/utils/projectStorage', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listCustomFonts: () => ({
    then: (callback: (loaded: never[]) => void) => {
      fonts.loaded = callback;
    },
  }),
}));

import LibraryPanel from '../src/subtitle-tool/v2/LibraryPanel';
import { DEFAULT_STYLE } from '../src/subtitle-tool/engine/presets';

it('ignores saved fonts that finish loading after the panel has closed', () => {
  const { unmount } = render(
    <LibraryPanel
      leftTab="brand"
      onTabChange={vi.fn()}
      segments={[]}
      activeId={null}
      onSelectSegment={vi.fn()}
      onSegmentsChange={vi.fn()}
      onSeek={vi.fn()}
      style={DEFAULT_STYLE}
      onStyleChange={vi.fn()}
      spokenLanguage="te"
      scriptOutput="native"
      scope="all"
    />,
  );
  unmount();

  // React reads window on every state update, so a late update fails without it.
  vi.stubGlobal('window', undefined);
  try {
    expect(() => fonts.loaded([])).not.toThrow();
  } finally {
    vi.unstubAllGlobals();
  }
});
