/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Bitcoin orange palette (re-implemented from SteadyStack's dark theme tokens)
        accent: '#f2a900',
        'accent-soft': '#f9b935',
        card: '#0f1419',
        'card-soft': '#161b26',
        border: '#2a3245',
        muted: '#8b95a7',
        success: '#3a8c5f',
        danger: '#c5302d',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
}
