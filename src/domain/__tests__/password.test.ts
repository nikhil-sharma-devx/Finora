import { newPasswordProblem, passwordChecks } from '../password';

describe('password rules', () => {
  it('needs small and capital letters, a number, a special character and 8+ characters', () => {
    expect(newPasswordProblem('Finora@2026', 'Finora@2026')).toBeNull();
    expect(passwordChecks('finora').filter((c) => !c.ok).map((c) => c.id)).toEqual(['length', 'upper', 'number', 'special']);
    expect(newPasswordProblem('finora2026', 'finora2026')).toBe('Password needs: a capital letter (A–Z), a special character (e.g. ! @ # $ %).');
  });

  it('needs the password typed the same twice', () => {
    expect(newPasswordProblem('Finora@2026', 'Finora@2025')).toBe('The two passwords don’t match.');
  });
});
