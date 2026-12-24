// Sizes of the points drawn on the planet, shared by every shader that draws them (one uniform, one place
// to set it: the renderer lowers its resolution on a slow device, and the points must follow).

/** Device pixels to a CSS pixel. */
export const PIXEL = { value: 1 };
/** Device pixels to a unit of dot. On a phone the planet is half as wide as on a desk: dots of the same
 *  size would run into one another and burn the picture out, so they shrink with it. */
export const DOT = { value: 1 };

export function setPixels(ratio: number, w: number, h: number) {
  PIXEL.value = ratio;
  DOT.value = ratio * Math.min(1, Math.max(0.5, Math.min(w, h) / 720));
}
