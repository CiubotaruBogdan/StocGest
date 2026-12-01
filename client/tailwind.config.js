/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        pastel: {
          sky: '#e0f2fe',
          mint: '#d1fae5',
          lavender: '#ede9fe',
          peach: '#fef3c7',
          rose: '#ffe4e6',
          slate: '#f1f5f9',
        },
        night: {
          bg: '#0f141e',
          surface: '#161d2b',
          card: '#1c2436',
          border: '#28334a',
        },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
