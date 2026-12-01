export interface PasswordPolicyCheck {
  valid: boolean;
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  errors: string[];
}

export const STRONG_PASSWORD_MIN_LENGTH = 12;

export function validateStrongPassword(password: string): PasswordPolicyCheck {
  const minLength = password.length >= STRONG_PASSWORD_MIN_LENGTH;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);

  const errors: string[] = [];
  if (!minLength) {
    errors.push(`minim ${STRONG_PASSWORD_MIN_LENGTH} caractere`);
  }
  if (!hasUpper) {
    errors.push('cel puțin o literă mare (A-Z)');
  }
  if (!hasLower) {
    errors.push('cel puțin o literă mică (a-z)');
  }
  if (!hasNumber) {
    errors.push('cel puțin o cifră (0-9)');
  }
  if (!hasSpecial) {
    errors.push('cel puțin un caracter special (!@#$%^&* etc.)');
  }

  return {
    valid: errors.length === 0,
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSpecial,
    errors,
  };
}

export function formatPasswordPolicyError(check: PasswordPolicyCheck): string {
  if (check.valid) return '';
  return `Parola trebuie să conțină: ${check.errors.join(', ')}.`;
}
