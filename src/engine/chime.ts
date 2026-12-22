// The sound between two chapters: soft, bright, in the key of the score (E-flat major pentatonic),
// with a long hall around it. No blows and nothing below 300 Hz: the lows belong to the music.

const NOTE = { Eb5: 622.3, F5: 698.5, Bb5: 932.3, C6: 1046.5, G6: 1568, Bb6: 1864.7 };

/** A large bright room; what is played goes into the node it returns. */
export function hall(ctx: BaseAudioContext, out: AudioNode): AudioNode {
  const rate = ctx.sampleRate, n = Math.floor(rate * 3.6), echo = ctx.createBuffer(2, n, rate);
  for (let c = 0; c < 2; c++) {
    const d = echo.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-1.8 * i) / rate) * Math.min(1, i / rate / 0.04);
  }
  const input = ctx.createGain(), cut = ctx.createBiquadFilter(), room = ctx.createConvolver(), soft = ctx.createBiquadFilter(), wet = ctx.createGain(), dry = ctx.createGain();
  cut.type = 'highpass'; cut.frequency.value = 300;
  soft.type = 'lowpass'; soft.frequency.value = 7000;
  room.buffer = echo; wet.gain.value = 0.55; dry.gain.value = 0.5;
  input.connect(cut);
  cut.connect(dry).connect(out);
  cut.connect(room).connect(soft).connect(wet).connect(out);
  return input;
}

/** One pure tone that comes up in `attack` seconds and dies away in about `decay`. */
function tone(ctx: BaseAudioContext, out: AudioNode, hz: number, at: number, attack: number, decay: number, level: number, pan: number, cents = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
  o.frequency.value = hz; o.detune.value = cents; p.pan.value = pan;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(level, at + attack);
  g.gain.setTargetAtTime(0, at + attack, decay / 4);
  o.connect(g).connect(p).connect(out);
  o.start(at); o.stop(at + attack + decay * 1.6);
}

const bell = (ctx: BaseAudioContext, out: AudioNode, hz: number, at: number, level: number, pan: number) => {
  tone(ctx, out, hz, at, 0.012, 2.2, level, pan);
  tone(ctx, out, hz * 2, at, 0.01, 1.2, level * 0.15, pan);
  tone(ctx, out, hz * 2.756, at, 0.008, 0.6, level * 0.12, pan);
};
const glass = (ctx: BaseAudioContext, out: AudioNode, hz: number, at: number, level: number) => {
  for (const c of [-6, 5]) tone(ctx, out, hz, at, 1.6, 4, level, Math.sign(c) * 0.7, c);
};

/** Light that comes up from the horizon: a breath of glass, and two far bells. It is heard some
 *  eighteen times in a story, so it stays just at the edge of hearing (chosen by the maintainer
 *  over small bells, a harp and the score alone). */
export function chime(ctx: BaseAudioContext, out: AudioNode, at: number, force: number) {
  const { Eb5, Bb5, G6, F5, Bb6, C6 } = NOTE;
  [Eb5, F5, Bb5, C6].forEach((hz, i) => glass(ctx, out, hz, at + i * 0.35, force * 0.0286 / (1 + i * 0.25)));
  bell(ctx, out, G6, at + 1.9, force * 0.0111, -0.5);
  bell(ctx, out, Bb6, at + 2.6, force * 0.0079, 0.5);
}
