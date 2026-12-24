/**
 * Theme mode handling — pure helpers, no React.
 *
 * The token layer (@akechi/ui tokens.css) already resolves colours three ways:
 *   - no `data-theme` attribute → follow the OS via `prefers-color-scheme`
 *   - `data-theme="light"` / `"dark"` → explicit override in BOTH directions
 *
 * So "system" mode means: remove the attribute. "light"/"dark" means: set it.
 * These helpers own that contract and the localStorage persistence key; the React
 * hook and the no-flash script both call into them so there is one source of truth.
 */

export const THEME_KEY = 'akechi-theme';

export type ThemeMode = 'light' | 'dark' | 'system';

const MODES: readonly ThemeMode[] = ['light', 'dark', 'system'];

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

/** Read a persisted mode from a storage value; anything invalid falls back to "system". */
export function parseThemeMode(value: string | null | undefined): ThemeMode {
  return isThemeMode(value) ? value : 'system';
}

/**
 * Resolve a mode against the OS preference to the concrete theme that will paint.
 * `prefersDark` is the result of `matchMedia('(prefers-color-scheme: dark)').matches`.
 */
export function resolveTheme(mode: ThemeMode, prefersDark: boolean): 'light' | 'dark' {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

/** The next mode when the user clicks the cycle toggle: light → dark → system → light. */
export function nextThemeMode(mode: ThemeMode): ThemeMode {
  const order: ThemeMode[] = ['light', 'dark', 'system'];
  return order[(order.indexOf(mode) + 1) % order.length] ?? 'system';
}

/**
 * Apply a mode to the document root. `system` removes the attribute so the media
 * query governs; explicit modes set it. Safe to call on the server (no-op).
 */
export function applyThemeMode(mode: ThemeMode, root?: HTMLElement): void {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : undefined);
  if (!el) return;
  if (mode === 'system') el.removeAttribute('data-theme');
  else el.setAttribute('data-theme', mode);
}

/**
 * The inline script body run before first paint to avoid a theme flash. Kept as a
 * string so it can be injected verbatim into a <script>. Mirrors applyThemeMode.
 */
export const NO_FLASH_SCRIPT = `(function(){try{var m=localStorage.getItem('${THEME_KEY}');if(m==='light'||m==='dark'){document.documentElement.setAttribute('data-theme',m);}}catch(e){}})();`;
