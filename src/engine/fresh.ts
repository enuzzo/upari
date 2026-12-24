// Files of the day keep the same name every morning; the CDN in front of upari.earth may hold
// yesterday's copy for a while. Each build carries its own mark: asking for a file with it
// reaches the copy that came with this very build.

declare const __BUILD__: string;

export const fresh = (path: string) => `${path}${path.includes('?') ? '&' : '?'}b=${__BUILD__}`;

/** A file that has to be there: an error page is not data. */
const found = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getJson = async (url: string): Promise<any> => (await found(url)).json();
export const getBuffer = async (url: string) => (await found(url)).arrayBuffer();
