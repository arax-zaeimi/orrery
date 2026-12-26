import { describe, expect, it } from 'vitest';
import { imageFromDataUrl } from '../web/src/lib/pastedImage';

describe('image of a draft', () => {
  it('comes back from its data URL as it was pasted', () => {
    const url = 'data:image/png;base64,iVBORw0KGgo=';

    expect(imageFromDataUrl(url)).toEqual({ mimeType: 'image/png', data: 'iVBORw0KGgo=', url });
  });

  it('leaves the URL of a sent image to be fetched', () => {
    expect(imageFromDataUrl('/api/runs/r1/images/1.png')).toBeUndefined();
    expect(imageFromDataUrl('data:text/html;base64,PGI+')).toBeUndefined();
  });
});
