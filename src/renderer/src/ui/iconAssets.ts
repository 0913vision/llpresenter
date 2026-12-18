const ICON_PREFIX = './icons/';
const ICON_SUFFIX = '.svg';

const iconUrls = new Map(
  Object.entries(
    import.meta.glob<string>('./icons/**/*.svg', {
      query: '?url',
      import: 'default',
      eager: true,
    }),
  ).map(([path, url]) => [
    path.slice(ICON_PREFIX.length, -ICON_SUFFIX.length),
    url,
  ]),
);

/** The asset URL for an icon, preferring a drawing at its requested size. */
export function iconUrl(name: string, size?: number): string | undefined {
  if (name.includes('/')) return undefined;
  const base = iconUrls.get(name);
  if (base === undefined || size === undefined) return base;
  return iconUrls.get(`${name}/${size}`) ?? base;
}

/** Whether `icons/` has an icon with this file name. */
export function hasIcon(name: string): boolean {
  return iconUrl(name) !== undefined;
}
