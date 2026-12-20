// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { fmtNum, fmtVnd, noNegZero } from './format.ts';

describe('Định dạng số không hiện -0', () => {
  it('số 0 âm và số âm làm tròn về 0', () => {
    expect(Object.is(noNegZero(-0), 0)).toBe(true);
    expect(Object.is(noNegZero(Math.round(-0.4), 0), 0)).toBe(true);
    expect(fmtVnd(-0)).not.toMatch(/-|−/);
    expect(fmtVnd(-0.4)).not.toMatch(/-|−/);
    expect(fmtNum(-0)).not.toMatch(/-|−/);
    expect(fmtVnd(-5000)).toMatch(/-|−/);
  });
});
