/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Semantic surface hierarchy (dark theme, one elevation scale).
        // app = page background; card = raised panel; soft = recessed well
        // (inputs, table headers, note boxes). Border at two strengths.
        app: '#0a0e14',
        card: '#0f1419',
        'card-soft': '#161b26',
        border: '#2a3245',
        'border-strong': '#3b4559',
        // Text roles: default body is slate-100; these name the two
        // de-emphasis levels so views stop reaching for raw slate values.
        muted: '#8b95a7',
        faint: '#64748b',
        // Bitcoin orange accent + its hover/highlight tint.
        accent: '#f2a900',
        'accent-soft': '#f9b935',
        success: '#3a8c5f',
        danger: '#c5302d',
      },
      fontSize: {
        // Type scale — five named steps replace ad-hoc text-xs/sm/lg mixes.
        // display: the page-level headline number (plan income answer).
        // h1: page title. h2: section/chart titles. body: default copy.
        // small: secondary copy. micro: axis ticks, dense table cells.
        micro: ['0.75rem', { lineHeight: '1rem' }],
        small: ['0.8125rem', { lineHeight: '1.25rem' }],
        body: ['0.9375rem', { lineHeight: '1.5rem' }],
        h2: ['1.0625rem', { lineHeight: '1.5rem', fontWeight: '600' }],
        h1: ['1.375rem', { lineHeight: '1.75rem', fontWeight: '700' }],
        display: ['1.875rem', { lineHeight: '2.25rem', fontWeight: '700' }],
      },
      maxWidth: {
        // The stable content column. Wide enough for the scenario grid and
        // side-by-side cards, narrow enough that charts keep their shape on
        // large monitors (no edge-to-edge stretch on a 27" display).
        content: '72rem',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
}
