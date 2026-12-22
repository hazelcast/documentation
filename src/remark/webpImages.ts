// Point each local PNG or JPG Markdown image at a WebP copy, so the build bundles `<name>-<hash>.webp` instead.
//
// Runs in `beforeDefaultRemarkPlugins`: Docusaurus's transformImage then hashes, emits, and sizes the WebP file as usual.
// Copies are cached in node_modules/.cache (which Netlify keeps between builds), keyed by source content and quality.
// An image keeps its original file when the WebP copy is not smaller.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

type Node = {type: string; url?: string; children?: Node[]};
type VFile = {path: string};

// Above sharp's default of 80, because many images are diagrams with small text.
const QUALITY = 85;
const RASTER_RE = /\.(png|jpe?g)$/i;

// Relative paths only: transformImage resolves `/x.png` from static/, which has no hashed copy to replace.
const isLocalRaster = (url: string) => !/^([a-z]+:|\/|@|#)/i.test(url) && !/[?#]/.test(url) && RASTER_RE.test(url);

export async function webpCopy(source: string, cacheDir: string): Promise<string | null> {
  const input = await fs.promises.readFile(source);
  const key = crypto.createHash('sha256').update(input).update(`q${QUALITY}`).digest('hex').slice(0, 16);
  const target = path.join(cacheDir, key, path.basename(source).replace(RASTER_RE, '.webp'));
  if (!fs.existsSync(target)) {
    const webp = await sharp(input).webp({quality: QUALITY}).toBuffer();
    await fs.promises.mkdir(path.dirname(target), {recursive: true});
    // Pages in several versions share an image; a rename keeps parallel compilers from reading a half-written file.
    const tmp = `${target}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.promises.writeFile(tmp, webp);
    await fs.promises.rename(tmp, target);
  }
  return fs.statSync(target).size < input.length ? target : null;
}

export default function webpImages({siteDir = path.resolve(__dirname, '../..')}: {siteDir?: string} = {}) {
  const cacheDir = path.join(siteDir, 'node_modules/.cache/webp-images');
  return async (tree: Node, file: VFile) => {
    const images: Node[] = [];
    const walk = (node: Node): void => {
      if (node.type === 'image' && node.url && isLocalRaster(node.url)) images.push(node);
      for (const child of node.children ?? []) walk(child);
    };
    walk(tree);
    await Promise.all(images.map(async (node) => {
      const source = path.resolve(path.dirname(file.path), decodeURIComponent(node.url!));
      // A missing file is left for transformImage, which fails the build with a clear message.
      if (!fs.existsSync(source)) return;
      const target = await webpCopy(source, cacheDir);
      if (target) node.url = `@site/${path.relative(siteDir, target).split(path.sep).join('/')}`;
    }));
  };
}
