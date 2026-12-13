/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx}",
  ],
  theme: {
    extend: {
      fontFamily: { sans: ['"Plus Jakarta Sans"','system-ui','sans-serif'], mono: ['"IBM Plex Mono"','monospace'] },
      colors: {
        'flood-normal': '#177245',
        'flood-alert': '#a85b06',
        'nacota-navy': '#04303f',
        'nacota-papel': '#f6f1e3',
        'nacota-lima': '#d8f651',
        'nacota-latao': '#b98a2f',
        'nacota-teal': '#0b7a6b',
        'flood-critical': '#b42318',
        'flood-severe': '#7c2d12',    // Dark red
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      }
    },
  },
  plugins: [],
}
