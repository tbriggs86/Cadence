import { device } from './store.js';
const SIZES = { small: '93.75%', default: '100%', large: '112.5%', xlarge: '125%' };
export async function applyAppearance() {
  const theme = await device.get('theme', 'system');
  const size = await device.get('textSize', 'default');
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.fontSize = SIZES[size] || '100%';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? '#1c1218' : '#fbf6f3';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyAppearance());
