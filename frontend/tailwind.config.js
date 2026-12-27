/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: '#4F46E5', dark: '#4338CA', soft: '#EEF0FE', ring: '#C7CBFB' },
        accent: { DEFAULT: '#F59E0B', soft: '#FEF3C7' },
        success: { DEFAULT: '#16A34A', soft: '#DCFCE7' },
        danger: { DEFAULT: '#DC2626', soft: '#FEE2E2' },
        warning: { DEFAULT: '#D97706', soft: '#FEF3C7' },
        ink: { DEFAULT: '#1F2937', soft: '#4B5563', mute: '#6B7280', faint: '#9CA3AF' },
        surface: { DEFAULT: '#F4F5F7', card: '#FFFFFF', line: '#E5E7EB' },
      },
      borderRadius: { card: '14px', panel: '18px', pill: '999px' },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,.04), 0 8px 24px -12px rgba(16,24,40,.12)',
        pop: '0 12px 40px -12px rgba(16,24,40,.24)',
        sticky: '0 -8px 24px -16px rgba(16,24,40,.28)',
      },
      fontFamily: {
        sans: ['Inter', 'IBM Plex Sans Arabic', 'Noto Sans Arabic', 'system-ui', 'sans-serif'],
        arabic: ['IBM Plex Sans Arabic', 'Noto Sans Arabic', 'Inter', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        'fade-up': { '0%': { opacity: '0', transform: 'translateY(6px)' }, '100%': { opacity: '1', transform: 'none' } },
      },
      animation: { 'fade-up': 'fade-up .28s ease-out both' },
    },
  },
  plugins: [],
};
