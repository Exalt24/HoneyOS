// Same mapping as lib/core/account_rules.dart in the Flutter app: a username is the hex of its
// lower-cased UTF-8 bytes at a reserved domain, so the console signs in the same accounts.
export const ACCOUNT_EMAIL_DOMAIN = 'honeyos.invalid';

export function usernameToEmail(username: string): string {
  const bytes = new TextEncoder().encode(username.trim().toLowerCase());
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex}@${ACCOUNT_EMAIL_DOMAIN}`;
}
