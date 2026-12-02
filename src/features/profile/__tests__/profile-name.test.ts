import { displayName, greetingFor, nameFromAccount, nameFromEmail, nameProblem } from '../profile-name';

describe('profile name', () => {
  it('guesses a name from an email address', () => {
    expect(nameFromEmail('nikhil.sharma92@gmail.com')).toEqual({ firstName: 'Nikhil', lastName: 'Sharma' });
    expect(nameFromEmail('rahulk1987@gmail.com')).toEqual({ firstName: 'Rahulk', lastName: '' });
    expect(nameFromEmail('42@x.com')).toEqual({ firstName: '', lastName: '' });
  });

  it('prefers the name saved by Finora, then Google’s, then the email’s', () => {
    expect(nameFromAccount({ first_name: 'Nikhil', last_name: 'Sharma', nickname: 'Nik', use_nickname: true }, 'a@b.com')).toMatchObject({
      firstName: 'Nikhil',
      nickname: 'Nik',
      useNickname: true,
      fromFinora: true,
    });
    expect(nameFromAccount({ given_name: 'Nikhil', family_name: 'Sharma', full_name: 'Nikhil Sharma' }, 'a@b.com')).toMatchObject({
      firstName: 'Nikhil',
      lastName: 'Sharma',
      fromFinora: false,
    });
    expect(nameFromAccount({ full_name: 'Nikhil Kumar Sharma' }, 'a@b.com')).toMatchObject({ firstName: 'Nikhil', lastName: 'Kumar Sharma' });
    expect(nameFromAccount({}, 'riya.verma@gmail.com')).toMatchObject({ firstName: 'Riya', lastName: 'Verma' });
  });

  it('greets with the nickname only when chosen', () => {
    const p = { firstName: 'Nikhil', lastName: 'Sharma', nickname: 'Nik', useNickname: false };
    expect(displayName(p)).toBe('Nikhil Sharma');
    expect(displayName({ ...p, useNickname: true })).toBe('Nik');
    expect(displayName({ ...p, useNickname: true, nickname: ' ' })).toBe('Nikhil Sharma');
  });

  it('needs a first name; the last name is optional', () => {
    expect(nameProblem({ firstName: ' ', lastName: 'Sharma', nickname: '' })).toBe('Enter your first name.');
    expect(nameProblem({ firstName: 'Nikhil', lastName: '', nickname: '' })).toBeNull();
  });

  it('picks the greeting from the local time', () => {
    expect(greetingFor(new Date(2026, 10, 29, 8))).toBe('Good morning');
    expect(greetingFor(new Date(2026, 10, 29, 14))).toBe('Good afternoon');
    expect(greetingFor(new Date(2026, 10, 29, 20))).toBe('Good evening');
  });
});
