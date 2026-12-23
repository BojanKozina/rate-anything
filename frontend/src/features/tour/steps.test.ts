import { describe, expect, it } from 'vitest';
import { isNewcomer, stepTo, stepsFor } from './steps';

const at = (steps: ReturnType<typeof stepsFor>, k: string) => steps.findIndex(s => s.key === k);

describe('the tour', () => {
  it('is offered once, to new accounts with an empty shelf', () => {
    expect(isNewcomer({ created_at: '2026-12-24T10:00:00Z', user_metadata: {} }, 0)).toBe(true);
    expect(isNewcomer({ created_at: '2026-12-24T10:00:00Z', user_metadata: { tour: true } }, 0)).toBe(false);
    expect(isNewcomer({ created_at: '2026-12-24T10:00:00Z' }, 2)).toBe(false);
    expect(isNewcomer({ created_at: '2026-11-02T10:00:00Z' }, 0)).toBe(false);
    expect(isNewcomer({}, 0)).toBe(false);
  });
  it('asks for three titles only when the map would have nothing to show', () => {
    expect(stepsFor(0)).toHaveLength(8);
    expect(stepsFor(2)).toHaveLength(8);
    expect(at(stepsFor(3), 'pick')).toBe(-1);
  });
  it('passes the moving step by in a narrow window, both ways', () => {
    const s = stepsFor(0);
    expect(stepTo(s, at(s, 'home'), 1, true)).toBe(at(s, 'pals'));
    expect(stepTo(s, at(s, 'pals'), -1, true)).toBe(at(s, 'home'));
    expect(stepTo(s, at(s, 'home'), 1, false)).toBe(at(s, 'move'));
  });
  it('never goes back into the picking or off the start', () => {
    const s = stepsFor(0);
    expect(stepTo(s, at(s, 'map'), -1, false)).toBe(at(s, 'map'));
    expect(stepTo(s, 0, -1, false)).toBe(0);
    expect(stepTo(s, s.length - 1, 1, false)).toBe(s.length);
  });
});
