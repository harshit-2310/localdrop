const { afterEach, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { PDFDocument } = require('pdf-lib');
const {
  convertImage,
  optimizePdf,
  compressPdf,
  createPdfFromImages,
} = require('../electron/processor.cjs');

let root;
let inputDir;
let outputDir;
let photos;

async function makePhoto(name, { width = 640, height = 480, alpha = false } = {}) {
  const channels = alpha ? 4 : 3;
  const pixels = Buffer.alloc(width * height * channels);
  let seed = 0x12345678;
  for (let index = 0; index < pixels.length; index += channels) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    pixels[index] = seed >>> 24;
    pixels[index + 1] = seed >>> 16;
    pixels[index + 2] = seed >>> 8;
    if (alpha) pixels[index + 3] = seed & 0xff;
  }
  const filePath = path.join(inputDir, name);
  await sharp(pixels, { raw: { width, height, channels } }).png().toFile(filePath);
  const stat = await fs.stat(filePath);
  return { path: filePath, name, size: stat.size, kind: 'image', extension: 'png' };
}

async function makeOnePagePdf(filePath, { withImage = false, pageCount = 1 } = {}) {
  const pdf = await PDFDocument.create();
  let image;
  if (withImage) {
    const imageBytes = await sharp(photos[0].path).jpeg({ quality: 92 }).toBuffer();
    image = await pdf.embedJpg(imageBytes);
  }
  for (let index = 0; index < pageCount; index += 1) {
    const page = pdf.addPage([595, 842]);
    if (withImage) {
    page.drawImage(image, { x: 0, y: 0, width: 595, height: 446 });
    }
  }
  await fs.writeFile(filePath, await pdf.save());
}

async function loadPdf(filePath) {
  return PDFDocument.load(await fs.readFile(filePath));
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'localdrop-test-'));
  inputDir = path.join(root, 'input');
  outputDir = path.join(root, 'output');
  await fs.mkdir(inputDir);
  await fs.mkdir(outputDir);
  photos = [await makePhoto('photo-one.png'), await makePhoto('photo-two.png', { width: 400, height: 600, alpha: true })];
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('image conversion', () => {
  for (const format of ['webp', 'jpg', 'png', 'avif']) {
    it(`converts and resizes a photo to ${format}`, async () => {
      const sourceBefore = await fs.readFile(photos[0].path);
      const result = await convertImage(photos[0].path, outputDir, { format, quality: 62, maxWidth: 320 });
      const metadata = await sharp(result.outputPath).metadata();
      assert.equal(metadata.width, 320);
      assert.equal(metadata.height, 240);
      assert.equal(metadata.format, format === 'jpg' ? 'jpeg' : format === 'avif' ? 'heif' : format);
      assert.equal(metadata.mediaType, { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', avif: 'image/avif' }[format]);
      assert.equal(result.outputSize, (await fs.stat(result.outputPath)).size);
      assert.deepEqual(await fs.readFile(photos[0].path), sourceBefore, 'source image must stay unchanged');
    });
  }

  it('keeps the original dimensions when no resize is requested', async () => {
    const result = await convertImage(photos[0].path, outputDir, { format: 'png', quality: 90, maxWidth: null });
    const metadata = await sharp(result.outputPath).metadata();
    assert.deepEqual([metadata.width, metadata.height], [640, 480]);
  });

  it('adds a suffix instead of overwriting an existing output', async () => {
    const first = await convertImage(photos[0].path, outputDir, { format: 'webp', quality: 80 });
    const second = await convertImage(photos[0].path, outputDir, { format: 'webp', quality: 45 });
    assert.notEqual(first.outputPath, second.outputPath);
    assert.match(second.outputPath, /photo-one-2\.webp$/);
  });

  it('rejects unsupported formats and corrupt image files', async () => {
    await assert.rejects(convertImage(photos[0].path, outputDir, { format: 'gif', quality: 80 }), /Unsupported output format/);
    const corruptPath = path.join(inputDir, 'broken.png');
    await fs.writeFile(corruptPath, 'not an image');
    await assert.rejects(convertImage(corruptPath, outputDir, { format: 'png', quality: 80 }));
  });

  for (const inputFormat of ['jpeg', 'webp', 'tiff', 'avif', 'gif']) {
    it(`accepts ${inputFormat} input`, async () => {
      const extension = inputFormat === 'jpeg' ? 'jpg' : inputFormat;
      const filePath = path.join(inputDir, `source.${extension}`);
      await sharp(photos[0].path).toFormat(inputFormat).toFile(filePath);
      const result = await convertImage(filePath, outputDir, { format: 'webp', quality: 70 });
      assert.equal((await sharp(result.outputPath).metadata()).format, 'webp');
    });
  }
});

describe('photos to PDF', () => {
  it('creates one page per photo and reports progress in input order', async () => {
    const progress = [];
    const result = await createPdfFromImages(photos, outputDir, { quality: 58, maxWidth: 720, pdfName: 'travel/photos?.pdf' }, (...args) => progress.push(args));
    const pdf = await loadPdf(result.outputPath);
    assert.equal(pdf.getPageCount(), 2);
    assert.equal(result.sourceCount, 2);
    assert.equal(result.inputSize, photos[0].size + photos[1].size);
    assert.deepEqual(result.sourcePaths, photos.map((photo) => photo.path));
    assert.deepEqual(progress, [[1, 2, photos[0].path], [2, 2, photos[1].path]]);
    assert.match(path.basename(result.outputPath), /^travel-photos\.pdf$/);
    assert.equal(result.outputSize, (await fs.stat(result.outputPath)).size);
    assert.ok(pdf.getPages()[0].getWidth() > pdf.getPages()[0].getHeight(), 'landscape image should produce a landscape page');
    assert.ok(pdf.getPages()[1].getHeight() > pdf.getPages()[1].getWidth(), 'portrait image should produce a portrait page');
  });

  it('uses a safe default name, avoids collisions, and rejects an empty photo list', async () => {
    const first = await createPdfFromImages([photos[0]], outputDir, { quality: 75, pdfName: '../' });
    const second = await createPdfFromImages([photos[0]], outputDir, { quality: 75, pdfName: '../' });
    assert.match(first.outputPath, /photo-collection\.pdf$/);
    assert.match(second.outputPath, /photo-collection-2\.pdf$/);
    await assert.rejects(createPdfFromImages([], outputDir, {}, () => {}), /at least one photo/);
  });
});

describe('existing PDF processing', () => {
  it('safely skips lossless optimization when a photo PDF would not get smaller', async () => {
    const sourcePath = path.join(inputDir, 'source.pdf');
    await makeOnePagePdf(sourcePath, { withImage: true, pageCount: 2 });
    const result = await optimizePdf(sourcePath, outputDir);
    assert.equal(result.skipped, true);
    assert.equal(result.outputSize, (await fs.stat(sourcePath)).size);
    assert.match(result.reason, /already as small/);
  });

  it('rejects invalid PDFs for both optimization paths', async () => {
    const invalidPath = path.join(inputDir, 'broken.pdf');
    await fs.writeFile(invalidPath, 'not a PDF');
    await assert.rejects(optimizePdf(invalidPath, outputDir));
    await assert.rejects(compressPdf(invalidPath, outputDir, { quality: 45, maxWidth: 600 }));
  });

  it('compresses an image-heavy PDF while preserving page count and source file', async () => {
    const sourcePath = path.join(inputDir, 'image-heavy.pdf');
    await makeOnePagePdf(sourcePath, { withImage: true, pageCount: 2 });
    const original = await fs.readFile(sourcePath);
    const result = await compressPdf(sourcePath, outputDir, { quality: 40, maxWidth: 600 });
    assert.equal(result.skipped, undefined);
    assert.ok(result.outputSize < original.length);
    assert.equal((await loadPdf(result.outputPath)).getPageCount(), 2);
    assert.deepEqual(await fs.readFile(sourcePath), original, 'source PDF must stay unchanged');
  });

  it('safely skips compression when a tiny blank PDF would grow', async () => {
    const sourcePath = path.join(inputDir, 'blank.pdf');
    await makeOnePagePdf(sourcePath);
    const result = await compressPdf(sourcePath, outputDir, { quality: 40, maxWidth: 600 });
    assert.equal(result.skipped, true);
    assert.equal(result.outputSize, (await fs.stat(sourcePath)).size);
    assert.match(result.reason, /did not get smaller/);
  });
});
