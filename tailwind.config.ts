import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        gray: { 50: '#f7f9fc', 100: '#edf1f6', 200: '#e3e9f1', 300: '#c9d3e0', 400: '#617189', 500: '#5c6d84', 600: '#52627a', 700: '#3b4c65', 800: '#283a52', 900: '#1d2a40' },
        blue: { 50: '#edf3ff', 100: '#dce9ff', 200: '#bed4fb', 300: '#92b6f0', 400: '#6897e5', 500: '#427bdc', 600: '#2364d5', 700: '#1b55b9', 800: '#204992', 900: '#233f73' },
      },
      fontWeight: { bold: '600', extrabold: '600', black: '600' },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}

export default config
