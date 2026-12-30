/** What `crash.js` notes on this phone (0115). It is loaded before the app, so it may only be asked for with `?.`. */
export type CrashKind = 'page' | 'background' | 'shown' | 'load' | 'reader' | 'closed';
export type Crash = {
  id: string;
  kind: CrashKind;
  text: string;
  code: string;
  stack: string;
  page: string;
  version: string | undefined;
  at: number;
  times: number;
  /** How often it had happened when it was sent. */
  sent?: number;
};
declare global {
  var dsbCrash:
    | {
        (kind: CrashKind, e?: unknown, was?: Pick<Crash, 'page' | 'version' | 'at'>): void;
        reading: (on: boolean) => void;
      }
    | undefined;
}
