import type { Config } from 'tailwindcss';

/**
 * Bold Green Fintech tokens (brand kit v2). Legacy names (paper, night, brand, cedi, ...) are kept
 * so existing screens inherit the new palette; new names (lime, cream, pink, green) are the kit's.
 */
const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        // kit names
        green: { 950: '#0B1A0F', 900: '#122315', 800: '#163300', 700: '#1F3A24', 600: '#2B4A31', 500: '#3C5C43', 200: '#C9D8CC', 100: '#E6EFE4' },
        // editorial neutrals: the warm paper stack (canvas -> linen -> paper)
        canvas: '#F3EDE4',
        linen: '#EAE3D8',
        hair: '#12231514',
        lime: { 500: '#4ED44A', 400: '#6FE06B', 300: '#9FE870', 100: '#E3F7D3' },
        cream: { 50: '#FAF7F2', 100: '#F3EDE4', 200: '#E9E1D3' },
        pink: { 500: '#E85DC8', 300: '#F4A6E0', 100: '#FCE4F5' },
        danger: { DEFAULT: '#FF5A4E', 100: '#FFE3E0' },
        warning: { DEFAULT: '#FFC83D', 100: '#FFF3CC' },
        // legacy aliases, remapped
        paper: '#F3EDE4',
        night: { DEFAULT: '#122315', 800: '#1F3A24', 700: '#2B4A31' },
        navy: '#0B1A0F',
        ink: { DEFAULT: '#122315', soft: '#2C3B2F', mute: '#4A5A4D' },
        sage: '#4A5A4D',
        moss: '#8A978C',
        river: '#9FE870',
        sun: '#FFC83D',
        lichen: '#6FE06B',
        frost: '#E9E1D3',
        brand: {
          50: '#F1FAE8',
          100: '#E3F7D3',
          200: '#C9EFA9',
          400: '#6FE06B',
          500: '#4ED44A',
          600: '#6FE06B', // hover: lighter, per kit
          700: '#1F7A1B', // green text on light surfaces
          900: '#122315',
        },
        gold: { 300: '#9FE870', 400: '#4ED44A', 500: '#4ED44A' },
        cedi: '#C2281C', // error text on light; use danger for fills on dark
      },
      fontFamily: {
        sans: ['var(--font-body)', 'Inter', 'system-ui', 'sans-serif'],
        serif: ['var(--font-display)', 'Impact', 'Haettenschweiler', 'Arial Narrow Bold', 'sans-serif'],
        wide: ['var(--font-wide)', '"Arial Black"', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      borderRadius: { sm: '8px', md: '12px', lg: '16px', xl: '24px' },
      maxWidth: { page: '1240px', prose: '68ch' },
      boxShadow: {
        card: 'none',
        cheque: '0 18px 48px rgba(11,26,15,.22)',
        chip: 'none',
        'glow-pink': '0 0 80px 10px rgba(232,93,200,.35)',
        'glow-lime': '0 0 80px 10px rgba(78,212,74,.30)',
        toast: '0 12px 32px rgba(0,0,0,.25)',
        focus: '0 0 0 2px #122315, 0 0 0 4px #4ED44A',
      },
      transitionTimingFunction: { brand: 'cubic-bezier(.2,.8,.2,1)' },
      keyframes: {
        rise: { '0%': { opacity: '0', transform: 'translateY(14px)' }, '100%': { opacity: '1', transform: 'none' } },
        float: { '0%,100%': { transform: 'translateY(0) rotate(-3deg)' }, '50%': { transform: 'translateY(-8px) rotate(-2deg)' } },
        bob: { '0%,100%': { transform: 'translateY(0) rotate(var(--r,0deg))' }, '50%': { transform: 'translateY(-8px) rotate(calc(var(--r,0deg) + 4deg))' } },
        stamp: { '0%': { opacity: '0', transform: 'scale(1.6) rotate(-14deg)' }, '100%': { opacity: '1', transform: 'scale(1) rotate(-8deg)' } },
        marquee: { '0%': { transform: 'translateX(0)' }, '100%': { transform: 'translateX(-50%)' } },
        dash: { to: { strokeDashoffset: '0' } },
        'pulse-soft': { '0%,100%': { opacity: '1' }, '50%': { opacity: '.45' } },
        'bounce-dot': {
          '0%,100%': { transform: 'translateY(0)', opacity: '.5' },
          '40%': { transform: 'translateY(-8px)', opacity: '1' },
        },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        pop: { from: { transform: 'scale(.4)', opacity: '0' }, to: { transform: 'scale(1)', opacity: '1' } },
        draw: { to: { strokeDashoffset: '0' } },
        'ring-pulse': {
          '0%': { boxShadow: '0 0 0 0 rgba(78,212,74,.55)', transform: 'scale(1)' },
          '70%': { boxShadow: '0 0 0 28px rgba(78,212,74,0)', transform: 'scale(1.06)' },
          '100%': { boxShadow: '0 0 0 0 rgba(78,212,74,0)', transform: 'scale(1)' },
        },
        travel: {
          '0%': { left: '0', opacity: '0' },
          '15%': { opacity: '1' },
          '85%': { opacity: '1' },
          '100%': { left: 'calc(100% - 16px)', opacity: '0' },
        },
        indet: { '0%': { transform: 'translateX(-100%)' }, '100%': { transform: 'translateX(300%)' } },
        toast: { from: { opacity: '0', transform: 'translate(-50%, 16px)' }, to: { opacity: '1', transform: 'translate(-50%, 0)' } },
      },
      animation: {
        rise: 'rise .5s cubic-bezier(.2,.8,.2,1) both',
        float: 'float 7s ease-in-out infinite',
        bob: 'bob 6s ease-in-out infinite',
        stamp: 'stamp .45s cubic-bezier(.2,.8,.2,1) both',
        marquee: 'marquee 36s linear infinite',
        dash: 'dash 2.4s ease-in-out infinite',
        'pulse-soft': 'pulse-soft 1.6s ease-in-out infinite',
        'bounce-dot': 'bounce-dot 1s ease-in-out infinite',
        pop: 'pop .45s cubic-bezier(.2,.8,.2,1) both',
        'ring-pulse': 'ring-pulse 1.2s cubic-bezier(.2,.8,.2,1) infinite',
        indet: 'indet 1.2s ease-in-out infinite',
        toast: 'toast .25s cubic-bezier(.2,.8,.2,1) both',
      },
    },
  },
  plugins: [],
};

export default config;
