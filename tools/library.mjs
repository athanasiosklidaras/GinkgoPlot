import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';

export const spectrumFile = name => /\.(csv|tsv|txt)$/i.test(name);
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const relativePath = (folder, file) => path.relative(folder, file).split(path.sep).join('/');

export function spectrumFiles(directory, onDirectory, onUnsupported) {
  if (onDirectory) onDirectory(directory);
  return fs.readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .flatMap(entry => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return spectrumFiles(file, onDirectory, onUnsupported);
      // Documentation, images, archives and Windows folder settings are ancillary.
      if (entry.isFile() && !spectrumFile(entry.name) && !/\.(md|pdf|zip|rar|7z|png|jpe?g|gif|svg|ini|db)$/i.test(entry.name)) onUnsupported?.(file);
      return entry.isFile() && spectrumFile(entry.name) ? [file] : [];
    });
}
