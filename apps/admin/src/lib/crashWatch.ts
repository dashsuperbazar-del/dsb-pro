import { crash } from './crash';

// First in main.tsx, so a fault in any other file of the app is seen too. A file of its own: only the first page needs it.
// Without an error object it is a remark of the browser, or a script that is not ours.
addEventListener('error', (e) => e.error && crash('page', e.error));
addEventListener('unhandledrejection', (e) => crash('background', e.reason));
