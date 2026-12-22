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
  const perSecond = DENSE.test(code) ? 8.5 : code === 'ko' ? 10 : 20;
  return 0.8 + text.length / perSecond;
}

/** Roll the digits of a figure into place, the first ones settling first. */
export function rollNumber(el: HTMLElement, value: string, seconds = 1.1) {
  const digits = Array.from(value).filter((c) => /\d/.test(c)).length;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!digits || still) { el.textContent = value; return () => {}; }
  let frame = 0;
  const start = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / (seconds * 1000));
    let k = 0;
    el.textContent = Array.from(value).map((c) => {
      if (!/\d/.test(c)) return c;
      const settled = p >= (k++ + 1) / (digits + 0.5);
      return settled || p >= 1 ? c : String(Math.floor(Math.random() * 10));
    }).join('');
    if (p < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
