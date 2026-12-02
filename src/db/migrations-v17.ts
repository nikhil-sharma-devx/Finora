import type { Migration } from './migration-types';

/**
 * Schema changes for app version 1.7. Append only: a migration that has shipped must never be edited,
 * because devices that already ran it will not run it again. Tables here are local to the phone.
 */
export const V17_MIGRATIONS: readonly Migration[] = [];

/** Tables created above (names only). They are cleared by "delete my data"; give each `id`, `updated_at`, `dirty` and `deleted_at` columns so backups include them. */
export const V17_TABLES: readonly string[] = [];
