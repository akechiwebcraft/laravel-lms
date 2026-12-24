import { describe, expect, it } from 'vitest';
import { donutSegments, linePath, niceScale, scaleValue, thinLabels } from './chart';

describe('niceScale', () => {
  it('rounds up to a readable maximum', () => {
    expect(niceScale(87).max).toBe(100);
    // 30 with ticks at 0/10/20/30, not 25 — a max of 25 over four ticks needs a step of 6.25,
    // which is exactly the sort of number the 1/2/2.5/5 ladder exists to avoid.
    expect(niceScale(23)).toEqual({ max: 30, ticks: [0, 10, 20, 30] });
    expect(niceScale(4).max).toBe(4);
  });

  it('always starts at zero', () => {
    // A bar chart whose axis starts at 90 turns a 2% difference into a visual doubling. The
    // product refuses to fabricate numbers; it must not fabricate impressions either.
    expect(niceScale(100).ticks[0]).toBe(0);
    expect(niceScale(0.4).ticks[0]).toBe(0);
  });

  it('puts ticks on numbers people read easily', () => {
    expect(niceScale(100)).toEqual({ max: 100, ticks: [0, 25, 50, 75, 100] });
    expect(niceScale(10)).toEqual({ max: 10, ticks: [0, 2.5, 5, 7.5, 10] });
  });

  it('does not accumulate floating-point noise on the axis', () => {
    // Naive `t += step` puts 0.30000000000000004 on a chart.
    for (const tick of niceScale(1).ticks) {
      expect(String(tick)).not.toContain('000000');
    }
  });

  it('survives degenerate input rather than dividing by zero', () => {
    // A chart of a metric nobody has recorded yet is a normal state, not an error.
    expect(niceScale(0)).toEqual({ max: 1, ticks: [0, 1] });
    expect(niceScale(-5)).toEqual({ max: 1, ticks: [0, 1] });
    expect(niceScale(Number.NaN)).toEqual({ max: 1, ticks: [0, 1] });
  });

  it('scales small and large magnitudes alike', () => {
    // The ladder is magnitude-relative, so a fraction of a percent and a crore get the same
    // treatment: 0.037 → 0.04 in steps of 0.01, and 1.23M → 1.5M in steps of 500k.
    expect(niceScale(0.037).max).toBeCloseTo(0.04, 5);
    expect(niceScale(1_234_567)).toEqual({ max: 1_500_000, ticks: [0, 500_000, 1_000_000, 1_500_000] });
  });
});

describe('scaleValue', () => {
  it('returns the fraction of the maximum', () => {
    expect(scaleValue(50, 100)).toBe(0.5);
  });

  it('clamps rather than overflowing the plot', () => {
    expect(scaleValue(150, 100)).toBe(1);
    expect(scaleValue(-10, 100)).toBe(0);
  });

  it('is zero when there is no scale', () => {
    expect(scaleValue(5, 0)).toBe(0);
  });
});

describe('linePath', () => {
  it('spans the viewBox and inverts y for SVG', () => {
    // SVG y grows downward; a value at the maximum must sit at the top (y = 0).
    const path = linePath(
      [
        { label: 'a', value: 0 },
        { label: 'b', value: 100 },
      ],
      100,
    );
    expect(path).toBe('M 0 100 L 100 0');
  });

  it('draws a flat line for a single point rather than nothing', () => {
    // One month of data is a normal early state; an empty chart reads as "broken".
    expect(linePath([{ label: 'a', value: 50 }], 100)).toBe('M 0 50 L 100 50');
  });

  it('returns an empty path for no points', () => {
    expect(linePath([], 100)).toBe('');
  });
});

describe('donutSegments', () => {
  it('converts values to percentages with running offsets', () => {
    const segments = donutSegments([
      { label: 'a', value: 25 },
      { label: 'b', value: 75 },
    ]);
    expect(segments.map((s) => [s.percent, s.offset])).toEqual([
      [25, 0],
      [75, 25],
    ]);
  });

  it('draws a whole ring for a single category', () => {
    // The dasharray form handles this; an arc from a point back to itself renders as nothing.
    expect(donutSegments([{ label: 'only', value: 9 }])).toEqual([
      { label: 'only', value: 9, percent: 100, offset: 0 },
    ]);
  });

  it('drops zero and negative slices instead of drawing invisible ones', () => {
    const segments = donutSegments([
      { label: 'a', value: 10 },
      { label: 'b', value: 0 },
      { label: 'c', value: -4 },
    ]);
    expect(segments.map((s) => s.label)).toEqual(['a']);
  });

  it('renders nothing when there is nothing to show', () => {
    expect(donutSegments([])).toEqual([]);
    expect(donutSegments([{ label: 'a', value: 0 }])).toEqual([]);
  });
});

describe('thinLabels', () => {
  it('keeps every label when they fit', () => {
    expect(thinLabels(['a', 'b', 'c'], 8)).toEqual(['a', 'b', 'c']);
  });

  it('thins to roughly the budget and always keeps the last', () => {
    // The last label is the most recent period — the one a reader looks for first.
    const result = thinLabels(
      Array.from({ length: 24 }, (_, i) => `m${i}`),
      6,
    );
    expect(result).toHaveLength(24);
    expect(result[0]).toBe('m0');
    expect(result[23]).toBe('m23');
    expect(result.filter(Boolean).length).toBeLessThanOrEqual(8);
  });
});
