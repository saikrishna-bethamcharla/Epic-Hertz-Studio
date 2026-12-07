const vowels = {
  అ: 'a',
  ఆ: 'aa',
  ఇ: 'i',
  ఈ: 'ee',
  ఉ: 'u',
  ఊ: 'oo',
  ఋ: 'ru',
  ౠ: 'roo',
  ఌ: 'lu',
  ౡ: 'loo',
  ఎ: 'e',
  ఏ: 'ee',
  ఐ: 'ai',
  ఒ: 'o',
  ఓ: 'oo',
  ఔ: 'au',
};

const vowelSigns = {
  'ా': 'aa',
  'ి': 'i',
  'ీ': 'ee',
  'ు': 'u',
  'ూ': 'oo',
  'ృ': 'ru',
  'ౄ': 'roo',
  'ౢ': 'lu',
  'ౣ': 'loo',
  'ె': 'e',
  'ే': 'ee',
  'ై': 'ai',
  'ొ': 'o',
  'ో': 'oo',
  'ౌ': 'au',
  '్': '',
};

const consonants = {
  క: 'k',
  ఖ: 'kh',
  గ: 'g',
  ఘ: 'gh',
  ఙ: 'ng',
  చ: 'ch',
  ఛ: 'chh',
  జ: 'j',
  ఝ: 'jh',
  ఞ: 'ny',
  ట: 't',
  ఠ: 'th',
  డ: 'd',
  ఢ: 'dh',
  ణ: 'n',
  త: 't',
  థ: 'th',
  ద: 'd',
  ధ: 'dh',
  న: 'n',
  ప: 'p',
  ఫ: 'ph',
  బ: 'b',
  భ: 'bh',
  మ: 'm',
  య: 'y',
  ర: 'r',
  ఱ: 'r',
  ల: 'l',
  ళ: 'l',
  ఴ: 'zh',
  వ: 'v',
  శ: 'sh',
  ష: 'sh',
  స: 's',
  హ: 'h',
  ౘ: 'ts',
  ౙ: 'dz',
};

// Convert only Telugu characters. The recognition result owns word boundaries,
// and English words, punctuation, and other scripts pass through unchanged.
export function romanizeTeluguWord(word) {
  const chars = [...word.normalize('NFC')];
  let result = '';
  for (let index = 0; index < chars.length; index++) {
    const char = chars[index];
    const next = chars[index + 1];
    if (Object.hasOwn(consonants, char)) {
      result += consonants[char];
      if (Object.hasOwn(vowelSigns, next)) {
        result += vowelSigns[next];
        index++;
      } else {
        result += 'a';
      }
    } else if (char === 'ం' || char === 'ఁ' || char === 'ఀ') {
      result +=
        /^[పఫబభమ]$/u.test(next ?? '') || !next || !Object.hasOwn(consonants, next) ? 'm' : 'n';
    } else if (char === 'ః') {
      result += 'h';
    } else if (char >= '౦' && char <= '౯') {
      result += String(char.codePointAt(0) - '౦'.codePointAt(0));
    } else if (!Object.hasOwn(vowelSigns, char)) {
      result += vowels[char] ?? char;
    }
  }
  return result;
}
