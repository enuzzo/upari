import { lang } from '../i18n';

// The words of a chapter as they are said: a narration is written in parts, one for each scene,
// divided by a bar in the dictionaries ("First scene.|Second scene."). Every language has the
// same number of parts for the same chapter (words.test.ts), so the pictures change with the
// words whatever the language.

const DENSE = /^(zh|ja)$/;

/** The parts of a narration. */
export const parts = (text: string) => text.split('|').map((p) => p.trim()).filter(Boolean);

/** The panel's text in paragraphs: the main one, then what has no scene of its own. */
export const more = (...text: (string | null | false | undefined)[]) => text.filter(Boolean).join('\n\n');

/** Seconds a line needs on screen to be read without hurry. */
export function readingTime(text: string, code: string = lang) {
  const perSecond = DENSE.test(code) ? 6 : code === 'ko' ? 7.5 : 15;
  return 2 + text.length / perSecond;
}
