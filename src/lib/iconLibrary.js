import { useEffect, useState } from 'react';

// The Health Icons set loads only when a figure or the icon library needs it.
let cache = null;
let loading = null;

export function loadIcons() {
  if (cache) return Promise.resolve(cache);
  if (!loading) {
    loading = import('./healthicons.js').then((m) => {
      const list = m.default.map(([cat, name, svg]) => ({ key: `${cat}/${name}`, cat, name, label: name.replace(/[-_]+/g, ' '), svg }));
      cache = { list, byKey: new Map(list.map((i) => [i.key, i])) };
      return cache;
    });
  }
  return loading;
}

export function useIcons() {
  const [icons, setIcons] = useState(cache);
  useEffect(() => {
    let live = true;
    if (!cache) loadIcons().then((c) => { if (live) setIcons(c); });
    return () => { live = false; };
  }, []);
  return icons;
}

export const ICON_CREDIT = 'Icons: Health Icons (healthicons.org), CC0';

// Search by words in the name or the category.
export function searchIcons(list, query, category = '') {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((i) => (!category || i.cat === category)
    && words.every((w) => i.label.includes(w) || i.cat.includes(w)));
}

export const iconSvgFile = (icon, color = '#000000') => (
  `<?xml version="1.0" encoding="UTF-8"?>\n<!-- ${icon.label}. Health Icons (healthicons.org), CC0 1.0 public domain. -->\n`
  + `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="480" height="480" color="${color}" fill="${color}">${icon.svg}</svg>`
);
