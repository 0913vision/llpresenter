const ICON_PREFIX = './icons/';
const ICON_SUFFIX = '.svg';

const iconUrls = new Map(
  Object.entries(
    import.meta.glob<string>('./icons/*.svg', {
      query: '?url',
      import: 'default',
      eager: true,
    }),
  ).map(([path, url]) => [
    path.slice(ICON_PREFIX.length, -ICON_SUFFIX.length),
    url,
  ]),
);

/** The asset URL for a file name in `icons/` without the extension. */
export function iconUrl(name: string): string | undefined {
  return iconUrls.get(name);
}

/** Whether `icons/` has an icon with this file name. */
export function hasIcon(name: string): boolean {
  return iconUrls.has(name);
}
