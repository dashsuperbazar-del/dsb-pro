import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';

export type BackupHealth = {
  status: string;
  finished_at: string | null;
  destinations: { name: string; verified: boolean }[];
  app_version: string | null;
  schema_version: number | null;
};
const friendly = (error: unknown) => errorMessage(classifyError(error), error);
/** Bytes used by the whole database and by this shop's stored files; null until MIG 0103 is live. */
export async function getSpaceUsage(): Promise<{
  databaseBytes: number;
  fileBytes: number;
} | null> {
  const { data, error } = await getSupabaseClient().rpc('get_space_usage');
  if (error) {
    if (error.code === 'PGRST202') return null;
    throw new Error(friendly(error));
  }
  const u = data as { databaseBytes?: unknown; fileBytes?: unknown } | null;
  const databaseBytes = Number(u?.databaseBytes),
    fileBytes = Number(u?.fileBytes);
  return Number.isFinite(databaseBytes) && Number.isFinite(fileBytes)
    ? { databaseBytes, fileBytes }
    : null;
}
export async function getLatestBackupHealth(): Promise<BackupHealth | null> {
  const { data, error } = await getSupabaseClient().rpc('get_latest_backup_status');
  if (error) throw new Error(friendly(error));
  const rows = (data ?? []) as BackupHealth[];
  return rows[0] ?? null;
}
