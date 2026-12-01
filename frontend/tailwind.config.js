/** IRONGRID blueprint tokens, ported from the legacy :root CSS variables. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        // Brand palette lives in src/index.css (:root / [data-theme="dark"]); change colours there.
        brand: {
          DEFAULT: 'var(--brand)',
          bright: 'var(--brand-bright)',
          soft: 'var(--brand-soft)',
          header: 'var(--brand-header)',
          deep: 'var(--brand-deep)',
          yellow: 'var(--yellow)',
        },
        accent: 'var(--accent-ink)', // brand-coloured text that stays legible in dark mode
        hdr: {
          field: 'var(--hdr-field)',
          border: 'var(--hdr-border)',
          line: 'var(--hdr-line)',
          hover: 'var(--hdr-hover)',
          muted: 'var(--hdr-muted)',
          placeholder: 'var(--hdr-placeholder)',
          soft: 'var(--hdr-soft)',
          kbd: 'var(--hdr-kbd)',
        },
        'on-yellow': 'var(--on-yellow)',
        backdrop: { DEFAULT: 'var(--backdrop)', light: 'var(--backdrop-light)' },
        canvas: 'var(--bg-canvas)',
        surface: { DEFAULT: 'var(--bg-surface)', 2: 'var(--bg-surface-2)', hover: 'var(--bg-hover)' },
        ink: { primary: 'var(--ink-primary)', secondary: 'var(--ink-secondary)', muted: 'var(--ink-muted)' },
        crisp: 'var(--border-crisp)',
        strong: 'var(--border-strong)',
        ok: { DEFAULT: 'var(--emerald)', soft: 'var(--emerald-soft)' },
        warn: { DEFAULT: 'var(--amber)', soft: 'var(--amber-soft)' },
        danger: { DEFAULT: 'var(--crimson)', soft: 'var(--crimson-soft)' },
      },
      boxShadow: { card: 'var(--shadow-card)', modal: 'var(--shadow-modal)' },
    },
  },
  plugins: [],
};
