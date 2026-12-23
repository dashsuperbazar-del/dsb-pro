/**
 * Stands in, in the build only (vite.config.ts), for parts of the Supabase library this app never opens and every
 * phone would otherwise download: passkeys, crypto-wallet sign-in, Edge Functions and Storage analytics buckets.
 * Signing in by email and password does not touch them. If the library ever needs more of them, the build fails.
 */
const no = (): never => {
  throw new Error('This part of Supabase is not in the app (lib/notUsed.ts).');
};

// @supabase/auth-js ./lib/webauthn. The sign-in client makes a WebAuthnApi at start, so that one must be allowed.
export class WebAuthnApi {}
export const browserSupportsWebAuthn = () => false;
export const webAuthnAbortService = { createNewAbortSignal: no, cancelCeremony: () => undefined };
export const createCredential = no;
export const getCredential = no;
export const deserializeCredentialCreationOptions = no;
export const deserializeCredentialRequestOptions = no;
export const serializeCredentialCreationResponse = no;
export const serializeCredentialRequestResponse = no;

// @supabase/auth-js ./lib/web3/ethereum
export const createSiweMessage = no;
export const fromHex = no;
export const getAddress = no;
export const toHex = no;

// @supabase/functions-js
export class FunctionsClient {
  constructor() {
    no();
  }
}
export class FunctionsError extends Error {}
export class FunctionsFetchError extends FunctionsError {}
export class FunctionsHttpError extends FunctionsError {}
export class FunctionsRelayError extends FunctionsError {}
export const FunctionRegion = {};

// iceberg-js
export class IcebergRestCatalog {
  constructor() {
    no();
  }
}
