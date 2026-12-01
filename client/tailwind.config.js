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
          bg: '#121317',
          surface: '#181a20',
          card: '#1e2028',
          elevated: '#262934',
          border: '#2d303d',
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
