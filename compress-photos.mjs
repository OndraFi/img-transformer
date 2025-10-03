import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { globby } from 'globby';

const argv = process.argv.slice(2);

// --- jednoduchý parsing argů ---
const inputDirs = [];
const opts = {
  out: path.resolve('output'),
  max: 4000,
  quality: 80,
  format: 'webp', // 'webp' | 'jpg'
  maxFileMB: null, // např. 20
  recursive: false,
};

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--out') opts.out = path.resolve(argv[++i]);
  else if (a === '--max') opts.max = parseInt(argv[++i], 10);
  else if (a === '--quality') opts.quality = parseInt(argv[++i], 10);
  else if (a === '--format') opts.format = argv[++i].toLowerCase();
  else if (a === '--maxFileMB') opts.maxFileMB = parseFloat(argv[++i]);
  else if (a === '--recursive') opts.recursive = true;
  else inputDirs.push(a);
}

if (inputDirs.length === 0) {
  console.error('Použití: node compress-photos.mjs <složka1> [složka2 ...] --out <výstup>');
  process.exit(1);
}

if (!fs.existsSync(opts.out)) fs.mkdirSync(opts.out, { recursive: true });

const IMAGE_GLOB = opts.recursive ? '**/*.{jpg,jpeg,png}' : '*.{jpg,jpeg,png}';

const bytesToMB = (b) => b / (1024 * 1024);

async function processFile(srcPath, baseDir) {
  const rel = path.relative(baseDir, srcPath);
  const relNoExt = rel.replace(/\.[^.]+$/, '');
  const outDir = path.join(opts.out, path.dirname(rel));
  const outExt = opts.format === 'jpg' ? '.jpg' : '.webp';
  const outPath = path.join(outDir, relNoExt + outExt);

  fs.mkdirSync(outDir, { recursive: true });

  // načti a připrav
  let img = sharp(srcPath, { failOn: 'none' }).rotate(); // EXIF orientace
  const meta = await img.metadata();

  // resize jen když je třeba
  const needResize = Math.max(meta.width || 0, meta.height || 0) > opts.max;
  if (needResize) {
    img = img.resize({ width: meta.width >= meta.height ? opts.max : null,
                       height: meta.height > meta.width ? opts.max : null,
                       fit: 'inside',
                       withoutEnlargement: true });
  }

  // defaultní encoder
  const encode = (q) => {
    if (opts.format === 'jpg') {
      return img
        .jpeg({ quality: q, mozjpeg: true, progressive: true, chromaSubsampling: '4:2:0' })
        .toFile(outPath);
    } else {
      return img
        .webp({ quality: q, effort: 4 }) // effort vyšší = pomalejší, menší soubor
        .toFile(outPath);
    }
  };

  // primární export
  let q = opts.quality;
  let result = await encode(q);

  // případné dolaďování velikosti (pokud je nastaven maxFileMB)
  if (opts.maxFileMB) {
    while (bytesToMB(result.size) > opts.maxFileMB && q > 55) {
      q -= 5;
      result = await encode(q);
    }
  }

  // info do konzole
  const finalMB = bytesToMB(result.size).toFixed(2);
  const dim = `${result.width}x${result.height}`;
  console.log(`[OK] ${rel} -> ${path.relative(opts.out, outPath)}  ${dim}  ${finalMB} MB  (q=${q})`);
}

(async () => {
  for (const dir of inputDirs) {
    const baseDir = path.resolve(dir);
    const files = await globby(IMAGE_GLOB, { cwd: baseDir, absolute: true, caseSensitiveMatch: false });
    if (!files.length) {
      console.warn(`[!] Ve složce nic nenalezeno: ${baseDir}`);
      continue;
    }
    console.log(`Zpracovávám ${files.length} souborů z ${baseDir}…`);
    for (const f of files) {
      try {
        await processFile(f, baseDir);
      } catch (e) {
        console.error(`[ERR] ${f}:`, e.message);
      }
    }
  }
  console.log('Hotovo ✅');
})();