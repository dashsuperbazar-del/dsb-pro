import assert from 'node:assert/strict';
import test from 'node:test';
import { storefrontHeaders } from './gen-storefront-headers.mjs';

test('the public shop cannot be framed, runs only its own script, and reaches only the shop server', () => {
  const h = storefrontHeaders({ VITE_SUPABASE_URL: 'https://abc.supabase.co/' });
  for (const part of [
    "frame-ancestors 'none'",
    "object-src 'none'",
    "script-src 'self';",
    "connect-src 'self' https://abc.supabase.co\n",
    "img-src 'self' data: https://dsb-pro.pages.dev https://abc.supabase.co;",
    'X-Frame-Options: DENY',
    'X-Content-Type-Options: nosniff',
  ])
    assert.ok(h.includes(part), part);
  assert.ok(!h.includes('unsafe-'));
});

test('another photo address is allowed when the build names one', () => {
  const h = storefrontHeaders({
    VITE_SUPABASE_URL: 'https://abc.supabase.co',
    VITE_SHOP_IMAGE_BASE: 'https://img.example.com/x',
  });
  assert.ok(h.includes('https://img.example.com '));
  assert.ok(!h.includes('dsb-pro.pages.dev'));
});
