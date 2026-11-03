// Preview of a non-string resource of the `.resx` editor (issue #62): an image (embedded in
// base64, or a linked file read through the engine) as a thumbnail, otherwise its type and its
// file. The value itself is never changed here (a linked file can be replaced from the menu).
import { File, FileImage, FileQuestion } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { joinPath } from '../../lib/explorerTree';
import { onDisk } from '../../lib/locations';
import { IMAGE_FILE, imageMime, type Resource } from '../../lib/resx/resx';

/** Thumbnails of linked files, by root and path: read once per session. */
const linked = new Map<string, Promise<string | null>>();

const MIME: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  webp: 'image/webp',
};

function linkedImage(root: string, path: string): Promise<string | null> {
  const key = `${root}\n${path}`;
  let pending = linked.get(key);
  if (!pending) {
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    pending = backend.readBase64(...onDisk(root, path)).then(
      (data) => `data:${MIME[ext] ?? 'application/octet-stream'};base64,${data}`,
      () => null,
    );
    linked.set(key, pending);
  }
  return pending;
}

export const ResourcePreview = memo(function ResourcePreview({
  root,
  dir,
  resource,
  value,
}: {
  root: string;
  /** Folder of the `.resx`: linked files are relative to it. */
  dir: string;
  resource: Resource;
  value: string;
}) {
  const t = useT();
  const embedded = resource.kind === 'binary' ? imageMime(value) : null;
  const filePath =
    resource.kind === 'file' ? value.split(';')[0].trim().replace(/\\/g, '/') : undefined;
  const target = filePath ? joinPath(dir, filePath) : undefined;
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    if (!target || !IMAGE_FILE.test(target)) return;
    let current = true;
    void linkedImage(root, target).then((url) => {
      if (current) setImage(url);
    });
    return () => {
      current = false;
    };
  }, [root, target]);
  const src = embedded ? `data:${embedded};base64,${value.replace(/\s+/g, '')}` : image;
  const type = resource.valueType ?? resource.type?.split(',')[0] ?? '';
  const Icon = src ? FileImage : filePath ? File : FileQuestion;
  const label = filePath
    ? t('resx.preview.file', { path: filePath, type })
    : t('resx.preview.binary', { type: type || resource.mimetype || '' });
  return (
    <span className="resx-preview" data-tip={label}>
      {src ? (
        <img className="resx-thumb" src={src} alt={label} width={20} height={20} />
      ) : (
        <Icon size={14} aria-hidden />
      )}
      <span className="ellipsis faint">{filePath ?? type}</span>
    </span>
  );
});
