/**
 * WhatsApp needs the full international number without "+" or spaces.
 * Local Indian numbers ("98765 43210", "098765 43210") get the 91 country code.
 */
export function toWhatsAppNumber(phone: string): string | null {
  const raw = phone.trim();
  let digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (!raw.startsWith('+')) {
    if (digits.startsWith('00')) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('0')) digits = '91' + digits.slice(1);
    else if (digits.length === 10) digits = '91' + digits;
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

// ---------------------------------------------------------------------------- numbers said aloud

const DIGIT_WORDS: Record<string, string> = {
  // English
  // (Not "to"/"for"/"o": they appear in normal sentences like "save it to contacts".)
  zero: '0', oh: '0', nil: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7',
  eight: '8', nine: '9',
  // Hindi (Devanagari and as recognisers often write it)
  'शून्य': '0', 'ज़ीरो': '0', 'जीरो': '0', 'एक': '1', 'दो': '2', 'तीन': '3', 'चार': '4', 'पांच': '5', 'पाँच': '5',
  'छह': '6', 'छः': '6', 'छे': '6', 'सात': '7', 'आठ': '8', 'नौ': '9',
  // Kannada
  'ಸೊನ್ನೆ': '0', 'ಶೂನ್ಯ': '0', 'ಒಂದು': '1', 'ಎರಡು': '2', 'ಮೂರು': '3', 'ನಾಲ್ಕು': '4', 'ಐದು': '5', 'ಆರು': '6',
  'ಏಳು': '7', 'ಎಂಟು': '8', 'ಒಂಬತ್ತು': '9',
};
const TENS_WORDS: Record<string, number> = { ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const TEEN_WORDS: Record<string, string> = {
  eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19',
};
const REPEAT_WORDS: Record<string, number> = { double: 2, triple: 3, 'डबल': 2, 'ट्रिपल': 3, 'ಡಬಲ್': 2, 'ಟ್ರಿಪಲ್': 3 };
const SCRIPT_DIGITS = /[०-९೦-೯]/g;

/**
 * The digits in what was said: "98450 11111", "nine eight four five", "double five", "ninety eight",
 * "नौ आठ चार", "ಒಂಬತ್ತು ಎಂಟು", and Devanagari/Kannada digits. Other words are ignored.
 */
export function spokenDigits(text: string): string {
  const normal = text
    .replace(SCRIPT_DIGITS, ch => String((ch.charCodeAt(0) - (ch >= '೦' ? 0x0ce6 : 0x0966)) % 10))
    .toLowerCase()
    .replace(/[-,.;:]/g, ' ');
  let out = '';
  let repeat = 1;
  const words = normal.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let piece = '';
    if (/^\+?\d+$/.test(w)) piece = w.replace('+', '');
    else if (REPEAT_WORDS[w]) {
      repeat = REPEAT_WORDS[w];
      continue;
    } else if (DIGIT_WORDS[w] !== undefined) piece = DIGIT_WORDS[w];
    else if (TEEN_WORDS[w]) piece = TEEN_WORDS[w];
    else if (TENS_WORDS[w] !== undefined) {
      // "ninety eight" → 98; a lone "ninety" → 90
      const next = words[i + 1];
      const unit = next && DIGIT_WORDS[next] !== undefined && next !== 'oh' ? DIGIT_WORDS[next] : null;
      piece = unit && unit !== '0' ? String(TENS_WORDS[w] + Number(unit)) : String(TENS_WORDS[w]);
      if (unit && unit !== '0') i++;
    } else continue;
    out += repeat > 1 && piece.length === 1 ? piece.repeat(repeat) : piece;
    repeat = 1;
  }
  return out;
}

/** Strips an Indian country code / trunk zero: "919845011111" or "09845011111" → "9845011111". */
export function normalizeMobile(digits: string): string {
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

/** "9845011111" → "9 8 4 5 0, 1 1 1 1 1": read one digit at a time, with a pause in the middle. */
export function spellDigits(digits: string): string {
  const d = digits.replace(/\D/g, '');
  const parts = d.length === 10 ? [d.slice(0, 5), d.slice(5)] : [d];
  return parts.map(p => p.split('').join(' ')).join(', ');
}

/** "9845011111" → "98450 11111" for showing on screen. */
export function formatMobile(digits: string): string {
  const d = digits.replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}

/** "his name is Ravi Kumar" → "Ravi Kumar"; "नाम रवि है" → "रवि". */
export function cleanContactName(text: string): string {
  const n = text
    .trim()
    .replace(/^(?:ok(?:ay)?|yes|so)[,\s]+/i, '')
    .replace(/^(?:(?:his|her|their|the|my)\s+)?name\s+(?:is\s+)?|^(?:save\s+(?:it|this|him|her|them)?\s*as|call\s+(?:it|him|her)|it'?s|it\s+is)\s+/i, '')
    .replace(/^(?:इसका|उसका|इनका|उनका)?\s*नाम\s*/, '')
    .replace(/\s*(?:है|हैं|रखो|रख दो|सेव करो)\s*[।.]?$/, '')
    .replace(/^(?:ಹೆಸರು)\s*/, '')
    .replace(/\s*(?:ಎಂದು ಉಳಿಸು|ಅಂತ ಸೇವ್ ಮಾಡು)\s*$/, '')
    .replace(/[.!?।]+$/, '')
    .trim();
  // Title-case Latin names ("ravi kumar" → "Ravi Kumar"); other scripts are left as said.
  return n.replace(/\b([a-z])([a-z']*)/g, (_, a: string, b: string) => a.toUpperCase() + b).slice(0, 60);
}
