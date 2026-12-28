import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureFonts } from '../src/subtitle-tool/engine/fonts';
import { getCachedTextWidth } from '../src/subtitle-tool/engine/lowerThirds';
import { PRESETS } from '../src/subtitle-tool/engine/presets';
import { getFontMetricsCached, measureTextCached } from '../src/subtitle-tool/engine/render';

describe('text measured before its font has loaded', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is measured again once the font arrives', async () => {
    let width = 10;
    const ctx = {
      font: '',
      measureText: () => ({
        width,
        fontBoundingBoxAscent: width,
        fontBoundingBoxDescent: width,
      }),
    } as unknown as CanvasRenderingContext2D;
    const measure = () => [
      measureTextCached(ctx, ' ', '800 40px Poppins'),
      getFontMetricsCached(ctx, '800 40px Poppins', 40).asc,
      getCachedTextWidth(ctx, 'Name', '800 40px Poppins'),
    ];
    expect(measure()).toEqual([10, 10, 10]);

    width = 19;
    vi.stubGlobal(
      'FontFace',
      class {
        load = () => Promise.resolve(this);
      },
    );
    vi.stubGlobal('document', { fonts: { add: vi.fn() } });
    await ensureFonts(PRESETS[0].style);

    expect(measure()).toEqual([19, 19, 19]);
  });
});
