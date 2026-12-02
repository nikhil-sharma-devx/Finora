/**
 * The user's name: first (required), last (optional), and an optional nickname, with a choice of which
 * one Home greets them with. Kept on the phone (works signed out) and, when signed in, in the account's
 * metadata so it follows them to another phone.
 */
export interface ProfileName {
  firstName: string;
  lastName: string;
  nickname: string;
  /** Greet with the nickname instead of the full name. */
  useNickname: boolean;
}

export const EMPTY_PROFILE: ProfileName = { firstName: '', lastName: '', nickname: '', useNickname: false };

export const PROFILE_KEYS = {
  firstName: 'profile_first_name',
  lastName: 'profile_last_name',
  nickname: 'profile_nickname',
  useNickname: 'profile_use_nickname',
} as const;

const titleCase = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** "nikhil.sharma92@gmail.com" -> Nikhil / Sharma: a starting point for people who sign up with email. */
export function nameFromEmail(email: string | null | undefined): { firstName: string; lastName: string } {
  const local = (email ?? '').split('@')[0] ?? '';
  const parts = local
    .replace(/\d+/g, ' ')
    .split(/[._\-+\s]+/)
    .filter((p) => p.length > 1);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  return { firstName: titleCase(parts[0]), lastName: parts.length > 1 ? titleCase(parts[parts.length - 1]) : '' };
}

type Metadata = Record<string, unknown> | undefined;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * The name an account already carries: what Finora saved, else what Google gave (given/family name or
 * full name), else one guessed from the email address.
 */
export function nameFromAccount(metadata: Metadata, email: string | null | undefined): ProfileName & { fromFinora: boolean } {
  if (str(metadata?.first_name)) {
    return {
      firstName: str(metadata?.first_name),
      lastName: str(metadata?.last_name),
      nickname: str(metadata?.nickname),
      useNickname: metadata?.use_nickname === true,
      fromFinora: true,
    };
  }
  const given = str(metadata?.given_name);
  const family = str(metadata?.family_name);
  if (given) return { firstName: given, lastName: family, nickname: '', useNickname: false, fromFinora: false };
  const full = str(metadata?.full_name) || str(metadata?.name);
  if (full) {
    const [first, ...rest] = full.split(/\s+/);
    return { firstName: first, lastName: rest.join(' '), nickname: '', useNickname: false, fromFinora: false };
  }
  return { ...nameFromEmail(email), nickname: '', useNickname: false, fromFinora: false };
}

export function toMetadata(p: ProfileName): Record<string, unknown> {
  return { first_name: p.firstName.trim(), last_name: p.lastName.trim(), nickname: p.nickname.trim(), use_nickname: p.useNickname };
}

/** What Home greets the user with: the nickname when chosen, else "First Last"; empty when unknown. */
export function displayName(p: ProfileName): string {
  if (p.useNickname && p.nickname.trim()) return p.nickname.trim();
  return [p.firstName.trim(), p.lastName.trim()].filter(Boolean).join(' ');
}

export function nameProblem(p: Pick<ProfileName, 'firstName' | 'lastName' | 'nickname'>): string | null {
  if (!p.firstName.trim()) return 'Enter your first name.';
  if (p.firstName.trim().length > 40 || p.lastName.trim().length > 40 || p.nickname.trim().length > 30) return 'That name is too long.';
  return null;
}

/** "Good morning" by the phone's local time (its time zone). */
export function greetingFor(date: Date): string {
  const h = date.getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
