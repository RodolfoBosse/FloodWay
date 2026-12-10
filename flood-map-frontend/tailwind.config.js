/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx}",
  ],
  theme: {
    extend: {
      fontFamily: { sans: ['Nunito','ui-rounded','system-ui','sans-serif'] },
      colors: {
        'flood-normal': '#15803d',
        'flood-alert': '#b45309',
        'nacota-navy': '#06406e',
        'nacota-teal': '#0f766e',
        'flood-critical': '#b91c1c',
        'flood-severe': '#7c2d12',    // Dark red
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      }
    },
  },
  plugins: [],
}
