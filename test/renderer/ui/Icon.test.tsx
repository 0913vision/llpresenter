import {render} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {Icon} from '@renderer/ui/Icon';
import {hasIcon, iconUrl} from '@renderer/ui/iconAssets';

function iconElement(container: HTMLElement): HTMLElement {
  const span = container.querySelector('span');
  if (span === null) throw new Error('Icon rendered no element');
  return span;
}

describe('Icon', () => {
  it('paints a known icon through a quoted mask URL', () => {
    const {container} = render(<Icon name="search" size={18} />);
    const span = iconElement(container);
    expect(span.getAttribute('aria-hidden')).toBe('true');
    expect(span.style.width).toBe('18px');
    expect(span.style.maskImage).toMatch(/^url\(".+"\)$/);
  });

  it('keeps its size but paints nothing for an unknown name', () => {
    const {container} = render(<Icon name="no-such-icon" />);
    const span = iconElement(container);
    expect(span.style.width).toBe('16px');
    expect(span.style.maskImage).toBe('');
  });

  it('selects the information drawing for each supported icon size', () => {
    const sizes = [12, 14, 16, 18, 24, 28] as const;
    const masks = sizes.map(size => {
      const {container} = render(<Icon name="info" size={size} />);
      const span = iconElement(container);
      expect(span.style.maskImage).toMatch(/^url\(".+"\)$/);
      expect(span.style.maskImage).toContain(iconUrl('info', size));
      return span.style.maskImage;
    });
    expect(new Set(masks).size).toBe(sizes.length);
  });

  it('preserves the base asset and excludes size drawings from icon names', () => {
    expect(iconUrl('info', 16)).toBe(iconUrl('info'));
    expect(iconUrl('search', 18)).toBe(iconUrl('search'));
    expect(iconUrl('min', 18)).toBe(iconUrl('min'));
    expect(hasIcon('plus')).toBe(true);
    expect(hasIcon('plus/16')).toBe(false);
    expect(hasIcon('info/18')).toBe(false);
    expect(iconUrl('info/18', 18)).toBeUndefined();
  });

  it.each([
    'plus',
    'min',
    'arrow',
    'arrow-left',
    'grid',
    'folder',
    'frame',
    'pause',
  ])('selects native drawings for %s without changing its base icon', name => {
    const urls = [14, 16, 28].map(size => iconUrl(name, size));
    for (const url of urls) expect(url).toBeDefined();
    expect(new Set([iconUrl(name), ...urls]).size).toBe(4);
  });
});
