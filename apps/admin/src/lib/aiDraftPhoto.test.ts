import { describe, expect, it, vi } from 'vitest';
import { aiPhotoToBillDocument, base64Bytes } from './aiDraftPhoto';

const T = '11111111-1111-4111-8111-111111111111';
const S = '22222222-2222-4222-8222-222222222222';
const D = '33333333-3333-4333-8333-333333333333';

describe('aiPhotoToBillDocument', () => {
  it('decodes Postgres base64 with line breaks', () => {
    expect([...base64Bytes('/9j/\n4A==')]).toEqual([255, 216, 255, 224]);
  });
  it('makes a normal bill photo under the draft id, saved on this device', async () => {
    const seen: File[] = [];
    const save = vi.fn(async () => {});
    const prepare = async (f: File) => {
      seen.push(f);
      return new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
    };
    const doc = await aiPhotoToBillDocument(
      { id: 'p', mime: 'image/jpeg', data: '/9j/4A==' },
      { tenantId: T, shopId: S, clientId: D, scope: 'scope:' },
      prepare,
      save,
    );
    expect(seen[0].type).toBe('image/jpeg');
    expect(seen[0].size).toBe(4);
    expect(doc.path).toMatch(new RegExp(`^${T}/${S}/${D}/[0-9a-f-]{36}\\.webp$`));
    expect(doc).toMatchObject({ mime: 'image/webp', size: 3, uploaded: false });
    expect(doc.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(save).toHaveBeenCalledWith('scope:', doc.id, expect.any(Blob));
  });
});
