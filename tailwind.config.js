/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Semantic surface hierarchy (dark theme, one elevation scale).
        // app = page background; card = raised panel; soft = recessed well
        // (inputs, table headers, note boxes). Border at two strengths.
        app: '#080c12',
        card: '#111923',
        'card-soft': '#192331',
        border: '#3b4b63',
        'border-strong': '#586a85',
        // Text roles: default body is slate-100; these name the two
        // de-emphasis levels so views stop reaching for raw slate values.
        muted: '#d0d7e2',
        faint: '#b9c2cf',
        // Bitcoin orange accent + its hover/highlight tint.
        accent: '#f2a900',
        'accent-soft': '#f9b935',
        success: '#3a8c5f',
        danger: '#c5302d',
      },
      fontSize: {
        // Comfort-first scale: ordinary reading and controls are 18–20px;
        // 12px remains only for chart axes.
        // display: the page-level headline number (plan income answer).
        // h1: page title. h2: section/chart titles. body: default copy.
        // small: secondary copy. micro: axis ticks, dense table cells.
        micro: ['0.75rem', { lineHeight: '1rem' }],
        small: ['1.125rem', { lineHeight: '1.75rem' }],
        body: ['1.25rem', { lineHeight: '1.875rem' }],
        h2: ['1.625rem', { lineHeight: '2.125rem', fontWeight: '600' }],
        h1: ['2.5rem', { lineHeight: '3rem', fontWeight: '700' }],
        display: ['3.75rem', { lineHeight: '4.25rem', fontWeight: '700' }],
      },
      maxWidth: {
        // Reading column for prose/status; the app uses width-shell (viewport-
        // percentage) for the page so content scales WITH the screen instead
        // of parking a fixed island in the middle of large monitors.
        reading: '72rem',
      },
      width: {
        // The dashboard deliberately uses the available display. Prose keeps
        // its own max-width; grids/charts need room on wide monitors.
        shell: 'clamp(20rem, 96vw, 180rem)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
}
