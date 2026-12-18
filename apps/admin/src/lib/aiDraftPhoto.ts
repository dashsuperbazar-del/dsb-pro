import { billDocumentHash, billDocumentPath, type BillDocument } from '@dsb-pro/adapters';
import { prepareBillDocument } from './prepareBillDocument';
import { saveLocalDocument } from './billDocumentStore';

/** Base64 (newlines allowed, as Postgres writes it) → bytes. */
export function base64Bytes(data: string): Uint8Array<ArrayBuffer> {
  const text = atob(data.replace(/\s+/g, ''));
  const out = new Uint8Array(new ArrayBuffer(text.length));
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

/**
 * 0098: the AI's bill photo becomes a normal New Bill photo: the same checks and compression as a photo
 * taken in the shop, kept on this device, uploaded with the bill when it posts (path uses the draft id,
 * which is the bill's client_id).
 */
export async function aiPhotoToBillDocument(
  photo: { id: string; mime: 'image/jpeg' | 'image/png' | 'image/webp'; data: string },
  ids: { tenantId: string; shopId: string; clientId: string; scope: string },
  prepare: (f: File) => Promise<Blob> = prepareBillDocument,
  save: (scope: string, id: string, blob: Blob) => Promise<void> = saveLocalDocument,
): Promise<BillDocument> {
  const ext = photo.mime === 'image/png' ? 'png' : photo.mime === 'image/webp' ? 'webp' : 'jpg';
  const name = `bill-photo.${ext}`;
  const body = await prepare(new File([base64Bytes(photo.data)], name, { type: photo.mime }));
  const id = crypto.randomUUID();
  const doc: BillDocument = {
    id,
    name,
    mime: body.type as BillDocument['mime'],
    size: body.size,
    sha256: await billDocumentHash(body),
    path: billDocumentPath(ids.tenantId, ids.shopId, ids.clientId, id, body.type),
    uploaded: false,
  };
  await save(ids.scope, id, body);
  return doc;
}
