import { z } from 'zod';

// Password rules (BUILD_PLAN.md 13.2): 12 characters minimum, not on the list of common passwords.
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 200;

// Passwords that people choose most often, in the forms that fit 12 characters or more, plus the shorter roots that people pad.
// Compared in lower case, with and without punctuation, so "Password123!" and "pass-word-123" are both caught.
export const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password12', 'password123', 'password1234', 'password12345', 'password123456', 'passw0rd', 'passw0rd123', 'p@ssw0rd', 'p@ssword', 'p@ssword123',
  '123456', '1234567', '12345678', '123456789', '1234567890', '12345678910', '123456789012', '1234567890123', '0123456789', '111111111111', '000000000000', '123123123123',
  'qwerty', 'qwerty123', 'qwertyuiop', 'qwertyuiop123', 'qwerty123456', 'qwertyuiopasdf', 'asdfghjkl', 'asdfghjkl123', 'zxcvbnm', 'zxcvbnm123', '1q2w3e4r5t6y', '1qaz2wsx3edc',
  'abc123', 'abc12345', 'abcdefgh', 'abcdefghijkl', 'abcd1234', 'iloveyou', 'iloveyou123', 'iloveyou1234', 'iloveyou12345', 'letmein', 'letmein123', 'welcome', 'welcome123', 'welcome1234', 'welcome12345',
  'admin', 'admin123', 'admin1234', 'admin12345', 'administrator', 'administrator1', 'administrator123', 'adminadmin', 'adminadmin123', 'root', 'root1234', 'toor',
  'changeme', 'changeme123', 'changeme1234', 'changemenow', 'change_me', 'default', 'default123', 'secret', 'secret123', 'secret1234', 'letmein1234', 'trustno1', 'trustno1234',
  'monkey', 'dragon', 'master', 'sunshine', 'princess', 'football', 'baseball', 'superman', 'batman', 'starwars', 'whatever', 'freedom', 'shadow', 'michael', 'jordan23',
  'football123', 'baseball123', 'sunshine123', 'princess123', 'superman123', 'monkey123', 'dragon123', 'master123', 'shadow123', 'freedom123', 'whatever123',
  'philippines', 'philippines1', 'philippines123', 'pilipinas', 'pilipinas123', 'pilipinas1234', 'manila123', 'manila1234', 'nagacity', 'nagacity123', 'nagacity1234', 'bicol123', 'bicolano',
  'tinago', 'tinago123', 'tinago1234', 'tinago12345', 'barangay', 'barangay123', 'barangay1234', 'barangaytinago', 'healthcenter', 'healthcenter1', 'healthcenter123', 'healthworker', 'healthworker1', 'healthworker123',
  'bhw', 'bhw123', 'bhw1234', 'bhw12345', 'bhw123456', 'bhwtinago', 'bhwtinago123', 'bhcsystem', 'bhcsystem123', 'bhc123456', 'bhc1234567', 'demo12345', 'demo123456', 'demo#12345', 'demopassword',
  'test1234', 'test12345', 'test123456', 'testing123', 'testtest', 'testtest123', 'testpassword', 'testpassword1', 'temp1234', 'temp12345', 'temp123456', 'temporary', 'temporary1', 'temporary123',
  'passwordpassword', 'passwordpassword1', 'password1password', 'mypassword', 'mypassword1', 'mypassword12', 'mypassword123', 'myPassword123', 'newpassword', 'newpassword1', 'newpassword123',
  'welcome2024', 'welcome2025', 'welcome2026', 'password2024', 'password2025', 'password2026', 'january2026', 'february2026', 'december2026', 'summer2026', 'winter2026',
  'happy123', 'happy1234', 'lovelove', 'lovelove123', 'loveyou123', 'ilovemyself', 'forever123', 'angel123', 'angel1234', 'jesus123', 'jesuschrist', 'godisgood', 'blessed123', 'blessed1234',
].map((p) => p.toLowerCase()));

const flatten = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** True when the password, as typed or with punctuation removed, is on the list. */
const FLAT_COMMON = new Set([...COMMON_PASSWORDS].map(flatten));
export function isCommonPassword(password) {
  const lower = String(password).toLowerCase();
  return COMMON_PASSWORDS.has(lower) || FLAT_COMMON.has(flatten(lower));
}

/** Returns a plain message when the password breaks a rule, or null when it is fine. */
export function passwordProblem(password, { username } = {}) {
  const p = String(password ?? '');
  if (p.length < MIN_PASSWORD_LENGTH) return `The password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (p.length > MAX_PASSWORD_LENGTH) return `The password must be at most ${MAX_PASSWORD_LENGTH} characters.`;
  if (isCommonPassword(p)) return 'This password is too common. Choose a longer phrase that is hard to guess.';
  if (username && username.length >= 3 && p.toLowerCase().includes(username.toLowerCase())) return 'The password must not contain the username.';
  if (/^(.)\1+$/.test(p)) return 'The password must not repeat one character.';
  return null;
}

/** For zod schemas: a new password that follows the rules. */
export const newPasswordSchema = z.string({ required_error: 'Password is required' }).superRefine((value, ctx) => {
  const problem = passwordProblem(value);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});
