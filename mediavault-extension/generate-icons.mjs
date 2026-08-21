import sharp from 'sharp';
import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';

const cwd = process.cwd();
const src = join(cwd, '..', 'frontend', 'public', 'mediavault-logo.png');
const destDir = join(cwd, 'public');

if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true });

const sizes = [16, 32, 48, 128];
for (const size of sizes) {
  await sharp(src)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(join(destDir, `icon${size}.png`));
  console.log(`icon${size}.png`);
}

// Also copy full logo for HomeView
await sharp(src).png().toFile(join(destDir, 'mediavault-logo.png'));
console.log('mediavault-logo.png');
console.log('All icons generated.');
