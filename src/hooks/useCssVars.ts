import { useSyncExternalStore } from 'react';

function subscribe(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-kind', 'data-palette', 'style'],
  });
  return () => observer.disconnect();
}

/**
 * Current values of CSS variables of the theme, read again when `useTheme` changes `<html>`.
 * React tip: reading them during the render is not enough, `useTheme` applies the theme in a
 * layout effect, after the render: the component would keep the colours of the previous theme.
 * `useSyncExternalStore` compares snapshots with `Object.is`, hence one string and not an array,
 * which would be new (so "changed") on every call.
 */
export function useCssVars(names: readonly string[]): string[] {
  const values = useSyncExternalStore(subscribe, () => {
    const style = getComputedStyle(document.documentElement);
    return names.map((name) => style.getPropertyValue(name).trim()).join('|');
  });
  return values.split('|');
}
