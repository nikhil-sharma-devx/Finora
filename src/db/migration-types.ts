import type { SQLiteDatabase } from 'expo-sqlite';

export type Migration = (db: SQLiteDatabase) => Promise<void>;
