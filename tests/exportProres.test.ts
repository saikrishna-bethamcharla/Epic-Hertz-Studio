import { describe, expect, it } from 'vitest';
import { nearestRate } from '../src/subtitle-tool/utils/exportProres';
import { outputSize } from '../src/subtitle-tool/utils/exportVideo';

describe('nearestRate', () => {
  it.each([
    [30, [30, 1]],
    [29.97, [30000, 1001]],
    [23.976, [24000, 1001]],
    [24, [24, 1]],
    [25, [25, 1]],
    [59.94, [60000, 1001]],
    // Phone videos drift around a standard rate
    [29.6, [30000, 1001]],
    [30.4, [30, 1]],
  ])('maps %d fps to the exact standard rate', (fps, expected) => {
    expect(nearestRate(fps)).toEqual(expected);
  });
});

describe('outputSize', () => {
  it('keeps the source size without a cap, and never enlarges', () => {
    expect(outputSize(1080, 1920)).toEqual({ width: 1080, height: 1920 });
    expect(outputSize(1080, 1920, 2160)).toEqual({ width: 1080, height: 1920 });
  });

  it('caps the short side and stays even', () => {
    expect(outputSize(1080, 1920, 720)).toEqual({ width: 720, height: 1280 });
    const { width, height } = outputSize(1081, 1921);
    expect([width % 2, height % 2]).toEqual([0, 0]);
  });
});
