/**
 * Stands in for `iceberg-js` in the build (vite.config.ts): supabase-js carries it for Storage analytics buckets,
 * which this app never opens, and it cost every phone 1.1 KB. If the library ever needs more of it, the build fails.
 */
export class IcebergRestCatalog {
  constructor() {
    throw new Error('Storage analytics is not part of this app.');
  }
}
