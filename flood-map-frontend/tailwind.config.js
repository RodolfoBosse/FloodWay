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
        'nc-papel': '#f6f1e3', 'nc-branco': '#fffdf4', 'nc-tinta': '#04303f',
        'nc-tinta2': '#063f50', 'nc-rio': '#0b7a6b', 'nc-lima': '#d8f651',
        'nc-latao': '#b98a2f', 'nc-texto': '#17251f', 'nc-sec': '#5d6b60',
        'nc-filete': '#ddd3ba', 'nc-normal': '#177245', 'nc-atencao': '#a85b06',
        'nc-alerta': '#bc4309', 'nc-inundacao': '#b42318',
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
