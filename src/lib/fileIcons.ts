// File-type icons of the explorer (Material Icon Theme subset, scripts/file-icons.mjs).
import {
  FILE_ICON_DEFAULTS,
  FILE_ICON_EXTENSIONS,
  FILE_ICON_LIGHT,
  FILE_ICON_NAMES,
  FOLDER_ICONS,
  FOLDER_ICONS_OPEN,
} from './fileIconMap.generated';

/**
 * Icon of a file or folder, by name: exact file name first (`package.json`, `Dockerfile`), then
 * the longest known extension (`d.ts` before `ts`), then the default icon.
 */
export function fileIconName(name: string, isDir: boolean, open = false): string {
  const lower = name.toLowerCase();
  if (isDir)
    return (
      (open ? FOLDER_ICONS_OPEN[lower] : FOLDER_ICONS[lower]) ??
      (open ? FILE_ICON_DEFAULTS.folderOpen : FILE_ICON_DEFAULTS.folder)
    );
  const byName = FILE_ICON_NAMES[lower];
  if (byName) return byName;
  const parts = lower.split('.');
  for (let i = 1; i < parts.length; i++) {
    const icon = FILE_ICON_EXTENSIONS[parts.slice(i).join('.')];
    if (icon) return icon;
  }
  return FILE_ICON_DEFAULTS.file;
}

/** URL of an icon (public/file-icons), with its light theme variant when there is one. */
export const fileIconUrl = (icon: string, light: boolean) =>
  `/file-icons/${(light && FILE_ICON_LIGHT[icon]) || icon}.svg`;
