import type { Config } from 'tailwindcss'

const FAMILIES = ['gray','slate','blue','red','amber','purple','green','violet','emerald','orange','teal','rose','pink','indigo','yellow']
const STOPS = [50,100,200,300,400,500,600,700,800,900]
const ramps = (set: 'b' | 't') => Object.fromEntries(FAMILIES.map(f => [f, Object.fromEntries(STOPS.map(n => [n, `rgb(var(--${set}-${f}-${n}) / <alpha-value>)`]))]))

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    // Shared class maps such as ticket-size colours live here.
    './src/lib/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      // Ramps resolve to CSS variables in src/app/theme.css, so they follow the system light/dark appearance.
      colors: ramps('b'),
      textColor: ramps('t'),
      placeholderColor: ramps('t'),
      backgroundColor: { white: 'rgb(var(--surface-rgb) / <alpha-value>)' },
      borderRadius: { lg: '10px', xl: '14px', '2xl': '18px' },
      fontWeight: { bold: '600', extrabold: '600', black: '600' },
      // One type scale for the whole app: 12 secondary, 13 body, then headings.
      fontSize: {
        xs: ['12px', '16px'],
        sm: ['13px', '20px'],
        base: ['15px', '22px'],
        lg: ['17px', '24px'],
        xl: ['19px', '26px'],
        '2xl': ['22px', '28px'],
        '3xl': ['26px', '32px'],
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', 'Inter', '"Segoe UI"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}

export default config
