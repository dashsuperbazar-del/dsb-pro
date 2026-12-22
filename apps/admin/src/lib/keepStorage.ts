// Sales made offline wait in this browser's storage. Unless the browser is asked to keep that storage, a phone
// short of space may clear it without a word, and unsent sales would go with it.
type Keeper = { persisted?: () => Promise<boolean>; persist?: () => Promise<boolean> };

/** Asks once per call; true = kept, false = the browser may clear it, null = this browser cannot say. */
export async function keepStorage(
  storage: Keeper | undefined = typeof navigator === 'undefined' ? undefined : navigator.storage,
): Promise<boolean | null> {
  if (!storage?.persist) return null;
  try {
    return (await storage.persisted?.()) || (await storage.persist());
  } catch {
    return null;
  }
}
