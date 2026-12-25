// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { storedUserId } from './storedUser';

afterEach(() => { localStorage.clear(); sessionStorage.clear(); });

it('finds the login that is kept, in either place, and nobody after a sign-out', () => {
  expect(storedUserId()).toBeNull();
  sessionStorage.setItem('sb-abc-auth-token', JSON.stringify({ user: { id: 'u1' } }));
  localStorage.setItem('sb-abc-auth-token-code-verifier', '"x"');
  expect(storedUserId()).toBe('u1');
  sessionStorage.setItem('sb-abc-auth-token', 'not json');
  expect(storedUserId()).toBeNull();
});
