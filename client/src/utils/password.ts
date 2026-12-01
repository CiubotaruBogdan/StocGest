export interface PasswordCheck {
  valid: boolean;
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  score: number;
}

export const STRONG_PASSWORD_MIN_LENGTH = 12;

export function checkStrongPassword(password: string): PasswordCheck {
  const minLength = password.length >= STRONG_PASSWORD_MIN_LENGTH;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);

  const checks = [minLength, hasUpper, hasLower, hasNumber, hasSpecial];
  const score = checks.filter(Boolean).length;

  return {
    valid: score === 5,
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSpecial,
    score,
  };
}

export function generateClientStrongPassword(length = 16): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const specials = '!@#$%&*()-_=+[]?';
  const all = upper + lower + digits + specials;

  const randIndex = (max: number) => {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] % max;
  };

  const pick = (charset: string) => charset[randIndex(charset.length)];

  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(specials),
    pick(specials),
  ];

  while (chars.length < Math.max(12, length)) {
    chars.push(pick(all));
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = randIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}
