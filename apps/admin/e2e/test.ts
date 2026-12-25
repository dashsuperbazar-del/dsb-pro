// The browser applies a page.route set on an already open page late (seen up to 0.4 s), also when it was awaited: a
// request meant to be "lost" then simply went through. 24 Dec: 29 of 183 openings let some through, none of 181 with
// interception on from the start. A route added later then only changes what is matched. Use this `test` in every spec
// that sets a route.
import { test as base } from '@playwright/test';

export * from '@playwright/test';

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route('**/interception-is-on', (route) => route.fallback());
    await use(context);
  },
});
