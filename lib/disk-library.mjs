import { libraryBase64, replaceLibraryPayload } from './library.mjs';

export async function readLibraryApplication(html) {
  const payload = html.match(/id="library-data"[^>]*>([^<]+)/)?.[1];
  if (!payload) throw new Error('The selected GinkgoPlot.html has no embedded spectrum library.');
  const bytes = Uint8Array.from(atob(payload.trim()), char => char.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

export async function readDiskLibrary(root) {
  let appHandle, spectra;
  try {
    appHandle = await root.getFileHandle('GinkgoPlot.html');
    spectra = await root.getDirectoryHandle('spectra');
  } catch {
    throw new Error('Choose the GinkgoPlot folder containing both GinkgoPlot.html and the spectra folder, rather than the spectra folder itself.');
  }
  const html = await (await appHandle.getFile()).text();
  replaceLibraryPayload(html, ''); // Validate before reading or writing any sources.
  const files = [], folders = [''];
  async function walk(directory, prefix = '') {
    for await (const [name, handle] of directory.entries()) {
      const path = prefix + name;
      if (handle.kind === 'directory') { folders.push(path); await walk(handle, path + '/'); }
      else files.push({ path, read: async () => (await handle.getFile()).arrayBuffer() });
    }
  }
  await walk(spectra);
  return { appHandle, html, files, folders, spectra };
}

export async function libraryApplicationHtml(html, bundle) {
  const stream = new Blob([JSON.stringify(bundle)]).stream().pipeThrough(new CompressionStream('gzip'));
  const payload = libraryBase64(new Uint8Array(await new Response(stream).arrayBuffer()));
  return { html: replaceLibraryPayload(html, payload), payload };
}

export async function writeLibraryApplication(handle, text) {
  const writable = await handle.createWritable();
  try { await writable.write(text); await writable.close(); }
  catch (error) { try { await writable.abort(); } catch {} throw error; }
}

export async function copySpectrumToDisk(root, parts, bytes) {
  if (!parts.length || parts.some(part => !part || part === '.' || part === '..' || /[\\/:]/.test(part))) throw new Error('The spectrum has an invalid relative path.');
  let directory = await root.getDirectoryHandle('spectra');
  for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part, { create: true });
  const filename = parts[parts.length - 1], at = filename.lastIndexOf('.');
  const stem = at < 0 ? filename : filename.slice(0, at), extension = at < 0 ? '' : filename.slice(at);
  for (let count = 0; ; count++) {
    const name = count ? `${stem} (${count + 1})${extension}` : filename;
    let existing;
    try { existing = await directory.getFileHandle(name); }
    catch (error) { if (error.name !== 'NotFoundError') throw error; }
    const path = [...parts.slice(0, -1), name].join('/');
    if (existing) {
      const prior = new Uint8Array(await (await existing.getFile()).arrayBuffer());
      if (prior.length === bytes.length && prior.every((byte, i) => byte === bytes[i])) return { path, reused: true };
      continue;
    }
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    try { await writable.write(bytes); await writable.close(); }
    catch (error) { try { await writable.abort(); } catch {} throw error; }
    return { path, renamed: count > 0 };
  }
}
