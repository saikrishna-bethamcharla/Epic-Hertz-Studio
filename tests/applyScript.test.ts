import { describe, expect, it } from 'vitest';
import { applyScript, scriptNotice, scriptSettings } from '../src/subtitle-tool/utils/applyScript';
import type { Segment } from '../src/subtitle-tool/types';

/** One recognized segment. Words are half a second each unless a gap is given in seconds. */
function heard(...items: (string | number)[]): Segment[] {
  let clock = 0;
  const words = [];
  for (const item of items) {
    if (typeof item === 'number') clock += item;
    else words.push({ word: item, start: clock, end: (clock += 0.5) });
  }
  return [{ id: 'a', index: 1, start: 0, end: clock, text: '', words }];
}
const text = (segments: Segment[]) => segments.map((segment) => segment.text);
const words = (segments: Segment[]) => segments.flatMap((segment) => segment.words!);

describe('captions from a script', () => {
  it('uses the script spelling and punctuation on the recognized clock', () => {
    const { segments, missing, added } = applyScript(
      heard('Oke', 'granite', 'rayilo', 'chekkara.'),
      'Oke granite raayilo chekkaaru!',
    );
    expect(text(segments)).toEqual(['Oke granite raayilo chekkaaru!']);
    expect(words(segments).map(({ start }) => start)).toEqual([0, 0.5, 1, 1.5]);
    expect([missing, added]).toEqual([[], []]);
  });

  it('matches words the recognizer joined or separated', () => {
    const { segments } = applyScript(
      heard('కృష్ణానది', 'మీద', 'శాండ్', 'బాక్స్'),
      'కృష్ణా నది మీద శాండ్‌బాక్స్',
    );
    const result = words(segments);
    expect(result.map(({ word }) => word)).toEqual(['కృష్ణా', 'నది', 'మీద', 'శాండ్‌బాక్స్']);
    expect(result[1].end).toBe(0.5);
    expect(result[3]).toMatchObject({ start: 1, end: 2 });
  });

  it('matches digits with the same number written in words, in both directions', () => {
    const spoken = applyScript(
      heard('అందుకే', '1954', 'నుంచి'),
      'అందుకే పందొమ్మిది వందల యాభై నాలుగు నుంచి',
    );
    expect(spoken.missing).toEqual([]);
    expect(words(spoken.segments)).toHaveLength(6);
    const digits = applyScript(heard('Etthu', 'noota', 'iravai', 'meters'), 'Ettu 120 meters');
    expect(digits.added).toEqual([]);
    expect(words(digits.segments)[1]).toMatchObject({ word: '120', start: 0.5, end: 1.5 });
  });

  it('keeps unscripted speech and reports it', () => {
    const result = applyScript(
      heard('అడుగున', 'ఉంది', 'అని', 'మీకు', 'తెలుసా?', '18', 'మీటర్ల', 'ఎత్తు'),
      'అడుగున ఉంది!\n18 మీటర్ల ఎత్తు',
    );
    expect(text(result.segments)).toEqual(['అడుగున ఉంది!', 'అని మీకు తెలుసా?', '18 మీటర్ల ఎత్తు']);
    expect(result.added).toEqual(['అని', 'మీకు', 'తెలుసా?']);
    expect(scriptNotice(result)).toContain(
      'Heard but not in your script, so kept: అని మీకు తెలుసా?.',
    );
  });

  it('leaves out script words that were never spoken', () => {
    const result = applyScript(
      heard('Meeru', 'vellara', 'comment', 'cheyandi'),
      'Meeru vellara? Subscribe kuda cheyandi. Comment cheyandi',
    );
    expect(words(result.segments).map(({ word }) => word)).toEqual([
      'Meeru',
      'vellara?',
      'Comment',
      'cheyandi',
    ]);
    expect(result.missing).toEqual(['Subscribe', 'kuda', 'cheyandi.']);
  });

  it('keeps the speech when a whole line of the script was not what was said', () => {
    const result = applyScript(
      heard(
        'Avi',
        'kattaru',
        'Konda',
        'oka',
        'deevi',
        'ayipoyindi',
        'Ippudu',
        'boat',
        'lone',
        'vellali',
      ),
      'Avi kattaru.\nSubscribe chesukondi marchipokandi mitrulara\nIppudu boat lone vellali.',
    );
    expect(text(result.segments)).toEqual([
      'Avi kattaru.',
      'Konda oka deevi ayipoyindi',
      'Ippudu boat lone vellali.',
    ]);
    expect(result.missing).toHaveLength(4);
    expect(scriptNotice(result)).toContain('not heard, so left out: Subscribe');
  });

  it('trusts the script for one or two misheard words', () => {
    const { segments } = applyScript(
      heard('Ee', 'rayi', 'Ambar', 'baadu', 'daggara', 'undi'),
      'Ee rayi Nagaluti Veerabhadra daggara undi',
    );
    expect(text(segments).join(' ')).toBe('Ee rayi Nagaluti Veerabhadra daggara undi');
  });

  it('places a missed word in a gap that could hold it, marked for review', () => {
    const result = applyScript(
      heard('gudi', 'chala', 1, 'baruvu', 'undi'),
      'gudi chala ekkuva baruvu undi',
    );
    const placed = words(result.segments)[2];
    expect(placed).toMatchObject({ word: 'ekkuva', review: { reason: 'estimated-timing' } });
    expect(placed.start).toBeGreaterThanOrEqual(1);
    expect(placed.end).toBeLessThanOrEqual(2);
  });

  it('breaks at commas and never strands a number from its unit', () => {
    const { segments } = applyScript(
      heard('18', 'meters', 'ettu', 'dadapu', '350', 'tonnulu', 'oke', 'rayi'),
      '18 meters ettu, dadapu 350 tonnulu — oke rayi',
    );
    for (const line of text(segments)) expect(line).not.toMatch(/\d$/);
    expect(text(segments)[0]).toBe('18 meters ettu,');
  });

  it('returns the recognized captions when the script is for another video', () => {
    const segments = heard('Oke', 'granite', 'rayilo', 'chekkaru');
    const result = applyScript(segments, 'Motor ledu, current ledu. Mari neellu ela vellayi?');
    expect(result).toMatchObject({ matched: false, segments });
    expect(scriptNotice(result)).toContain('does not match this video');
    expect(applyScript(segments, ' — \n').matched).toBe(false);
  });

  it('asks speech recognition for the alphabet of the script', () => {
    expect(scriptSettings('ఈ sandbox టెక్నిక్ గుడి కింద', 'auto')).toEqual({
      spokenLanguage: 'te',
      scriptOutput: 'native',
    });
    expect(scriptSettings('Ee gudi', 'te')).toEqual({
      spokenLanguage: 'te',
      scriptOutput: 'romanized',
    });
    expect(scriptSettings('नमस्ते', 'hi')).toEqual({
      spokenLanguage: 'hi',
      scriptOutput: 'native',
    });
  });
});
