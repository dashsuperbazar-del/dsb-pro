import { getSupabaseClient } from './client';

/** 0115: what broke on a phone. No names, amounts or words of a bill; the server refuses anything but this form. */
export type CrashReport = {
  id: string;
  kind: string;
  what: string;
  place: string;
  page: string;
  version: string;
  phone: string;
  times: number;
  /** Seconds since it happened: the time itself is the server's, whatever the phone's clock says. */
  ago: number;
};
export type KeptCrash = Omit<CrashReport, 'ago'> & { at: string };

export async function reportCrashes(reports: CrashReport[]): Promise<void> {
  const { error } = await getSupabaseClient().rpc('report_crashes', { p_reports: reports });
  if (error) throw error;
}

/** The newest 50 of the last 30 days (owner and manager). */
export async function listCrashes(): Promise<KeptCrash[]> {
  const { data, error } = await getSupabaseClient()
    .from('crash_reports')
    .select('id,kind,what,place,page,version:app_version,phone,times,at:happened_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data;
}
