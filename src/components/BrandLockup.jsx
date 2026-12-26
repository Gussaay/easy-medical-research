// The product name beside the logo: the name in the reader's language first,
// the other one as the line under it (both set by the owner, 26 Dec 2026).
import { BRAND } from '../lib/brand.js';
import { useStore } from '../lib/store.js';

export default function BrandLockup({
  nameClass = 'text-[19px] font-semibold leading-6',
  underClass = 'text-[13px] leading-5',
  nameTag: NameTag = 'p',
}) {
  const [settings] = useStore('settings', {});
  const arabic = { text: BRAND.arabicName, dir: 'rtl', lang: 'ar' };
  const latin = { text: BRAND.latinName, dir: 'ltr', lang: 'en' };
  const [name, under] = settings?.lang === 'ar' ? [arabic, latin] : [latin, arabic];
  return (
    <div className="min-w-0">
      <NameTag className={nameClass}><bdi dir={name.dir} lang={name.lang}>{name.text}</bdi></NameTag>
      <p className={`opacity-80 ${underClass}`}><bdi dir={under.dir} lang={under.lang}>{under.text}</bdi></p>
    </div>
  );
}
