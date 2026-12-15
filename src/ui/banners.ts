// Top banners: on phones, a note that the editor is made for desktop browsers; in the Chinese interface, a reminder
// to switch the input method to English before typing pinyin. Whether each shows is decided before the first paint
// by the inline script in index.html; closing one is remembered.
import { save } from './prefs.ts';

/** Per banner: the root attribute that shows it, and the setting that remembers it was closed (both also used by
 * the inline script in index.html). */
const BANNERS: Record<string, { flag: 'bannerMobile' | 'bannerIme'; key: string }> = {
  mobile: { flag: 'bannerMobile', key: 'zerolatex-banner-mobile' },
  ime: { flag: 'bannerIme', key: 'zerolatex-banner-ime' },
};

export function setupBanners(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-banner]')) {
    const banner = BANNERS[el.dataset.banner!];
    el.querySelector('button')?.addEventListener('click', () => {
      delete document.documentElement.dataset[banner.flag];
      save(banner.key, 'closed');
    });
  }
}
