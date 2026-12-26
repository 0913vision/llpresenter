import {useLayoutEffect, useRef, useState} from 'react';

/** Keep the two ends of a folder path within the available text width. */
export function fitFolderPath(
  path: string,
  width: number,
  measure: (text: string) => number,
): string {
  if (measure(path) <= width) return path;
  const characters = Array.from(path);
  let low = 0;
  let high = characters.length - 1;
  let fitted = '…';
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const start = characters.slice(0, Math.floor(count / 2)).join('');
    const end = characters
      .slice(characters.length - Math.ceil(count / 2))
      .join('');
    const candidate = `${start}…${end}`;
    if (measure(candidate) <= width) {
      fitted = candidate;
      low = count + 1;
    } else {
      high = count - 1;
    }
  }
  return fitted;
}

export function useFolderPath(path: string) {
  const ref = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState({path, fitted: path});
  useLayoutEffect(() => {
    const input = ref.current;
    if (!input || typeof ResizeObserver === 'undefined') {
      return;
    }
    const context = document.createElement('canvas').getContext('2d');
    if (!context) {
      return;
    }
    const measure = (): void => {
      context.font = getComputedStyle(input).font;
      setResult({
        path,
        fitted: fitFolderPath(
          path,
          input.clientWidth,
          text => context.measureText(text).width,
        ),
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(input);
    return () => observer.disconnect();
  }, [path]);
  return {ref, fitted: result.path === path ? result.fitted : path};
}
