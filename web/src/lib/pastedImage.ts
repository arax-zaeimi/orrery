export interface PastedImage {
  mimeType: string;
  /** Base64 without the data: prefix. */
  data: string;
  url: string;
}

/**
 * The image in a base64 `data:` URL; undefined for any other URL. Read here and not with fetch(), which the app's
 * Content Security Policy blocks for `data:` URLs.
 */
export function imageFromDataUrl(url: string): PastedImage | undefined {
  const match = /^data:(image\/[\w.+-]+);base64,/i.exec(url);
  return match ? { mimeType: match[1], data: url.slice(match[0].length), url } : undefined;
}
