import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTheme, DEFAULT_LOOK, skyPhase, THEMES, VISIONS, type Look, type ThemeId, type Vision } from './look.ts';

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('every theme is readable (WCAG AA, 4.5:1) in light and dark', () => {
  for (const theme of Object.keys(THEMES) as ThemeId[]) for (const vision of Object.keys(VISIONS) as Vision[])
    for (const mode of ['light', 'dark'] as const) {
      const { c } = buildTheme({ theme, vision, mode }, false);
      const pairs: [string, string, string][] = [
        ['text/bg', c.text, c.bg], ['text/card', c.text, c.card], ['text/tint', c.text, c.tint],
        ['muted/bg', c.muted, c.bg], ['muted/card', c.muted, c.card], ['muted/tint', c.muted, c.tint],
        ['primary/bg', c.primary, c.bg], ['primary/tint', c.primary, c.tint], ['primary button', c.onPrimary, c.primary],
        ['accent button', c.onAccent, c.accent], ['hero start', c.onHero, c.hero[0]], ['hero end', c.onHero, c.hero[1]], 
        ...Object.entries(c.sky).flatMap(([phase, colors]) => colors.flatMap((color): [string, string, string][] => [[`${phase} sky`, c.onHero, color], [`${phase} sky muted`, c.onHeroMuted, color]])),
        ['good', c.onStatus, c.good], ['bad', c.onStatus, c.bad], ['warn', c.onStatus, c.warn],
        ['bad/card', c.bad, c.card], ['bad/bg', c.bad, c.bg], ['warn/card', c.warn, c.card], ['good/card', c.good, c.card],
      ];
      for (const [name, a, b] of pairs) assert.ok(contrast(a, b) >= 4.5, `${theme} ${vision} ${mode} ${name}: ${contrast(a, b).toFixed(2)}`);
    }
});

test('the sky follows the clock', () => {
  assert.deepEqual([0, 4.9, 5, 6.9, 7, 16.9, 17, 18.9, 19, 23].map(skyPhase), ['night', 'night', 'dawn', 'dawn', 'day', 'day', 'sunset', 'sunset', 'night', 'night']);
});

// Machado et al. 2009, full severity, on linear RGB
const SIMULATE: Record<string, number[][]> = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
  gray: Array(3).fill([0.2126, 0.7152, 0.0722]),
};
const seen = (hex: string, as: string) => {
  const lin = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return SIMULATE[as].map((row) => Math.min(1, Math.max(0, row.reduce((s, k, i) => s + k * lin[i], 0)))).map((v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
};
const distance = (a: string, b: string, as: string) => Math.hypot(...seen(a, as).map((v, i) => v - seen(b, as)[i]));

test('taken and missed look clearly different to the eyes each palette is made for', () => {
  const eyes: [Vision, string][] = [['redGreen', 'protan'], ['redGreen', 'deutan'], ['blueYellow', 'tritan'], ['mono', 'gray']];
  for (const [vision, as] of eyes) for (const mode of ['light', 'dark'] as const) {
    const { c } = buildTheme({ vision, mode }, false);
    for (const [name, a, b, min] of [['taken/missed', c.good, c.bad, 100], ['taken/snoozed', c.good, c.warn, 45], ['missed/snoozed', c.bad, c.warn, 45]] as const)
      assert.ok(distance(a, b, as) >= min, `${as} ${mode} ${name}: ${distance(a, b, as).toFixed(0)}`);
    assert.ok(distance(c.answer[0], c.decline[0], as) >= 100, `${as} answer/decline`);
  }
});

test('damaged saved settings fall back to the default look', () => {
  const broken = { theme: 'gone', vision: 'z', text: 'x', shape: 'y' } as unknown as Look;
  assert.deepEqual(buildTheme(broken, false).c, buildTheme(DEFAULT_LOOK, false).c);
  assert.equal(buildTheme(broken, false).fs(14), 14);
  assert.equal(buildTheme({ mode: 'system' }, true).dark, true);
});
