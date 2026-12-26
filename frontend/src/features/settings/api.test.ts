// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
const { rpc, remove, profileName } = vi.hoisted(() => ({ rpc: vi.fn(), remove: vi.fn(), profileName: { v: 'shelf' } }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    rpc,
    from: () => {
      const q = { select: () => q, eq: () => q, single: async () => ({ data: { username: profileName.v }, error: null }) };
      return q;
    },
    storage: { from: () => ({ list: async () => ({ data: [{ name: 'a.png' }] }), remove }) }
  }
}));
import { deleteAccount, deviceName, forgetLocal, strength, takenEmail, toCsv } from './api';

describe('deleteAccount', () => {
  const pwOk = (ok: boolean) =>
    rpc.mockImplementation(async (name: string) => ({ data: name === 'password_ok' ? ok : null, error: null }));

  it('keeps the avatar when the password is wrong', async () => {
    rpc.mockReset();
    remove.mockReset();
    pwOk(false);
    await expect(deleteAccount('me', 'shelf', 'bad')).rejects.toThrow();
    expect(remove).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalledWith('delete_my_account', expect.anything());
  });

  it('keeps the avatar when the username does not match', async () => {
    rpc.mockReset();
    remove.mockReset();
    pwOk(true);
    await expect(deleteAccount('me', 'other', 'pw')).rejects.toThrow('doesn’t match');
    expect(remove).not.toHaveBeenCalled();
  });

  it('removes avatar files then deletes the account when both checks pass', async () => {
    rpc.mockReset();
    remove.mockReset();
    pwOk(true);
    await deleteAccount('me', 'Shelf', 'pw');
    expect(remove).toHaveBeenCalledWith(['me/a.png']);
    expect(rpc).toHaveBeenCalledWith('delete_my_account', { confirm_username: 'Shelf', pw: 'pw' });
  });
});

it('forgets what this account left here, and nobody else’s', () => {
  localStorage.clear();
  for (const k of ['ra:recent:me', 'ra:bingo:me:2026-12', 'ra:recent:you', 'ra:last-version']) localStorage.setItem(k, '1');
  forgetLocal('me');
  expect(Object.keys(localStorage).sort()).toEqual(['ra:last-version', 'ra:recent:you']);
});

describe('settings helpers', () => {
  it('names devices from their user agent', () => {
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0').name).toBe('Edge on Windows');
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile Safari/604.1')).toEqual({ name: 'Safari on iPhone', kind: 'phone' });
    expect(deviceName(null).name).toBe('Unknown device');
  });

  it('quotes CSV cells that need it', () => {
    const csv = toCsv([{ title: 'Hello, "World"', type: 'book', rating: 4 }]);
    expect(csv.split('\n')[1]).toBe('"Hello, ""World""",book,,4,,,,');
  });

  it('treats only the "already registered" answer as taken', () => {
    expect(takenEmail({ code: 'email_exists', status: 422 })).toBe(true);
    expect(takenEmail({ status: 422, message: 'A user with this email address has already been registered' })).toBe(true);
    expect(takenEmail({ status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 60 seconds.' })).toBe(false);
    expect(takenEmail({ status: 422, code: 'validation_failed', message: 'Unable to validate email address: invalid format' })).toBe(false);
  });

  it('scores passwords 0–4', () => {
    expect(strength('')).toBe(0);
    expect(strength('abc')).toBe(1);
    expect(strength('Abcdefgh')).toBe(2);
    expect(strength('Abcdefgh12!long')).toBe(4);
  });
});
