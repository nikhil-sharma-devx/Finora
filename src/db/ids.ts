import * as Crypto from 'expo-crypto';

/** Deterministic id for an imported statement line, so every device derives the same id for it. */
export async function importedTransactionId(dedupeKey: string): Promise<string> {
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, dedupeKey);
  return `imp-${hash.slice(0, 32)}`;
}

/** One budget per category; the id is the category, so devices agree on it. */
export function budgetId(categoryId: string | null): string {
  return `budget-${categoryId ?? 'overall'}`;
}
