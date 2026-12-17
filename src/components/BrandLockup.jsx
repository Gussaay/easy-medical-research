// The product name as the owner set it on 18 Dec 2026: the Arabic name in the
// interface, with the Latin name kept in the logo, as the line under it.
import { BRAND } from '../lib/brand.js';

export default function BrandLockup({
  nameClass = 'text-[19px] font-semibold leading-7',
  latinClass = 'text-[9px] leading-3',
  showLatin = true,
  nameTag: NameTag = 'p',
}) {
  return (
    <div className="min-w-0">
      <NameTag className={`truncate ${nameClass}`} dir="rtl" lang="ar">{BRAND.arabicName}</NameTag>
      {showLatin && (
        <p className={`truncate font-semibold uppercase tracking-[0.18em] opacity-70 ${latinClass}`} dir="ltr">{BRAND.latinName}</p>
      )}
    </div>
  );
}
