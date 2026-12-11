/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      // One accent colour for actions; everything else stays neutral.
      colors: {
        accent: {
          50: '#eefdf3',
          100: '#d6f9e1',
          200: '#aef2c6',
          300: '#77e6a3',
          400: '#3ed07c',
          500: '#18b45f',
          600: '#0d914c',
          700: '#0d733f',
          800: '#0f5b35',
          900: '#0e4a2d',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 32px -16px rgba(15, 23, 42, 0.18)',
      },
    },
  },
  plugins: [],
};
