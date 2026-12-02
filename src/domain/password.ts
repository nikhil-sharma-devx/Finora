/** Password rules for creating an account or setting a new password. */
export const PASSWORD_RULES = [
  { id: 'length', label: 'At least 8 characters', test: (p: string) => p.length >= 8 },
  { id: 'lower', label: 'A small letter (a–z)', test: (p: string) => /[a-z]/.test(p) },
  { id: 'upper', label: 'A capital letter (A–Z)', test: (p: string) => /[A-Z]/.test(p) },
  { id: 'number', label: 'A number (0–9)', test: (p: string) => /\d/.test(p) },
  { id: 'special', label: 'A special character (e.g. ! @ # $ %)', test: (p: string) => /[^A-Za-z0-9\s]/.test(p) },
] as const;

export function passwordChecks(password: string): { id: string; label: string; ok: boolean }[] {
  return PASSWORD_RULES.map((r) => ({ id: r.id, label: r.label, ok: r.test(password) }));
}

/** Why the new password can't be used yet, or null when it is strong and both entries match. */
export function newPasswordProblem(password: string, confirm: string): string | null {
  const missing = passwordChecks(password).filter((c) => !c.ok);
  if (missing.length > 0) return `Password needs: ${missing.map((c) => c.label.charAt(0).toLowerCase() + c.label.slice(1)).join(', ')}.`;
  if (confirm !== password) return 'The two passwords don’t match.';
  return null;
}
