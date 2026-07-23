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
        // Type scale — readable finance UI: inputs/body never fall below 16px,
        // supporting detail stays 14px, and the plan answer is unmistakable.
        // display: the page-level headline number (plan income answer).
        // h1: page title. h2: section/chart titles. body: default copy.
        // small: secondary copy. micro: axis ticks, dense table cells.
        micro: ['0.75rem', { lineHeight: '1rem' }],
        small: ['0.875rem', { lineHeight: '1.375rem' }],
        body: ['1rem', { lineHeight: '1.5rem' }],
        h2: ['1.25rem', { lineHeight: '1.75rem', fontWeight: '600' }],
        h1: ['1.75rem', { lineHeight: '2.25rem', fontWeight: '700' }],
        display: ['2.5rem', { lineHeight: '3rem', fontWeight: '700' }],
      },
      maxWidth: {
        // Reading column for prose/status; the app uses width-shell (viewport-
        // percentage) for the page so content scales WITH the screen instead
        // of parking a fixed island in the middle of large monitors.
        reading: '72rem',
      },
      width: {
        // The page shell: 92% of the viewport, clamped so phones keep real
        // gutters and very wide monitors stop before lines get unreadable.
        // Small screens see ~full width; a 27" display gets ~2300px of app.
        shell: 'clamp(20rem, 92vw, 90rem)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
}
