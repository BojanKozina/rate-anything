import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
import { deviceName, strength, takenEmail, toCsv } from './api';

describe('settings helpers', () => {
  it('names devices from their user agent', () => {
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0').name).toBe('Edge on Windows');
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile Safari/604.1')).toEqual({ name: 'Safari on iPhone', kind: 'phone' });
    expect(deviceName(null).name).toBe('Unknown device');
  });

  it('quotes CSV cells that need it', () => {
    const csv = toCsv([{ title: 'Hello, "World"', type: 'book', rating: 4 }]);
    expect(csv.split('\n')[1]).toBe('"Hello, ""World""",book,,4,,,');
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
