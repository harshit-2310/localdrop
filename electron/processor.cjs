const path = require('node:path');
const fs = require('node:fs/promises');
const existsSync = require('node:fs').existsSync;
const { pathToFileURL } = require('node:url');
const sharp = require('sharp');
const { PDFDocument } = require('pdf-lib');

function uniquePath(outputDir, base, extension) {
  let candidate = path.join(outputDir, `${base}.${extension}`);
  let index = 2;
  while (existsSync(candidate)) {
    candidate = path.join(outputDir, `${base}-${index}.${extension}`);
    index += 1;
  }
  return candidate;
}

async function convertImage(inputPath, outputDir, options) {
  const source = sharp(inputPath, { animated: false, failOn: 'error' });
  const metadata = await source.metadata();
  const format = options.format;
  let pipeline = source.rotate();
  if (options.maxWidth && metadata.width > options.maxWidth) {
    pipeline = pipeline.resize({ width: options.maxWidth, withoutEnlargement: true });
  }
  if (format === 'jpg') pipeline = pipeline.jpeg({ quality: options.quality, mozjpeg: true });
  else if (format === 'png') pipeline = pipeline.png({ compressionLevel: 9, palette: true, quality: options.quality });
  else if (format === 'webp') pipeline = pipeline.webp({ quality: options.quality });
  else if (format === 'avif') pipeline = pipeline.avif({ quality: options.quality });
  else throw new Error(`Unsupported output format: ${format}`);

  const outputPath = uniquePath(outputDir, path.basename(inputPath, path.extname(inputPath)), format);
  const result = await pipeline.toFile(outputPath);
  return { outputPath, outputSize: result.size };
}

async function optimizePdf(inputPath, outputDir) {
  const original = await fs.readFile(inputPath);
  const pdf = await PDFDocument.load(original, { updateMetadata: false });
  const optimized = await pdf.save({ useObjectStreams: true, addDefaultPage: false, objectsPerTick: 50 });
  if (optimized.byteLength >= original.byteLength) {
    return { skipped: true, outputSize: original.byteLength, reason: 'This PDF was already as small or smaller.' };
  }
  const outputPath = uniquePath(outputDir, `${path.basename(inputPath, path.extname(inputPath))}-optimized`, 'pdf');
  await fs.writeFile(outputPath, optimized);
  return { outputPath, outputSize: optimized.byteLength };
}

async function compressPdf(inputPath, outputDir, options) {
  const original = await fs.readFile(inputPath);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdfjsRoot = path.resolve(path.dirname(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')), '../..');
  const assetUrl = (folder) => pathToFileURL(`${path.join(pdfjsRoot, folder)}${path.sep}`).href;
  const loadingTask = getDocument({
    data: new Uint8Array(original),
    cMapUrl: assetUrl('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assetUrl('standard_fonts'),
    wasmUrl: assetUrl('wasm'),
    useSystemFonts: true,
    verbosity: 0,
  });

  try {
    const sourcePdf = await loadingTask.promise;
    const compressedPdf = await PDFDocument.create();
    const maxWidth = Number(options.maxWidth) || 1440;
    const quality = Math.max(35, Math.min(100, Number(options.quality) || 75)) / 100;

    for (let pageNumber = 1; pageNumber <= sourcePdf.numPages; pageNumber += 1) {
      const sourcePage = await sourcePdf.getPage(pageNumber);
      const pageSize = sourcePage.getViewport({ scale: 1 });
      const scale = Math.min(maxWidth / pageSize.width, 2);
      const viewport = sourcePage.getViewport({ scale });
      const canvasAndContext = sourcePdf.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
      try {
        await sourcePage.render({ canvasContext: canvasAndContext.context, viewport }).promise;
        const jpegBytes = canvasAndContext.canvas.toBuffer('image/jpeg', quality);
        const image = await compressedPdf.embedJpg(jpegBytes);
        const page = compressedPdf.addPage([pageSize.width, pageSize.height]);
        page.drawImage(image, { x: 0, y: 0, width: pageSize.width, height: pageSize.height });
      } finally {
        sourcePdf.canvasFactory.destroy(canvasAndContext);
        sourcePage.cleanup();
      }
    }

    const compressedBytes = await compressedPdf.save({ useObjectStreams: true });
    if (compressedBytes.byteLength >= original.byteLength) {
      return {
        skipped: true,
        outputSize: original.byteLength,
        reason: 'This PDF did not get smaller at these settings. Try a lower quality or page width.',
      };
    }
    const outputPath = uniquePath(outputDir, `${path.basename(inputPath, path.extname(inputPath))}-compressed`, 'pdf');
    await fs.writeFile(outputPath, compressedBytes);
    return { outputPath, outputSize: compressedBytes.byteLength };
  } finally {
    await loadingTask.destroy();
  }
}

function safePdfName(value) {
  const safeName = String(value || 'photo-collection')
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .trim()
    .replace(/^[. -]+|[. -]+$/g, '');
  return safeName || 'photo-collection';
}

async function createPdfFromImages(imageFiles, outputDir, options, onProgress = () => {}) {
  if (!imageFiles.length) throw new Error('Add at least one photo to create a PDF.');

  const pdf = await PDFDocument.create();
  const inputSize = imageFiles.reduce((sum, file) => sum + file.size, 0);
  const pageSizes = { portrait: [595.28, 841.89], landscape: [841.89, 595.28] };

  for (let index = 0; index < imageFiles.length; index += 1) {
    const file = imageFiles[index];
    let image = sharp(file.path, { animated: false, failOn: 'error' }).rotate().flatten({ background: '#ffffff' });
    const metadata = await image.metadata();
    if (options.maxWidth && metadata.width > options.maxWidth) {
      image = image.resize({ width: options.maxWidth, withoutEnlargement: true });
    }
    const { data, info } = await image.jpeg({ quality: options.quality, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    const embedded = await pdf.embedJpg(data);
    const [pageWidth, pageHeight] = info.width >= info.height ? pageSizes.landscape : pageSizes.portrait;
    const scale = Math.min(pageWidth / info.width, pageHeight / info.height);
    const drawWidth = info.width * scale;
    const drawHeight = info.height * scale;
    const page = pdf.addPage([pageWidth, pageHeight]);
    page.drawImage(embedded, {
      x: (pageWidth - drawWidth) / 2,
      y: (pageHeight - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
    });
    onProgress(index + 1, imageFiles.length, file.path);
  }

  const bytes = await pdf.save({ useObjectStreams: true });
  const outputPath = uniquePath(outputDir, safePdfName(options.pdfName), 'pdf');
  await fs.writeFile(outputPath, bytes);
  return {
    outputPath,
    outputSize: bytes.byteLength,
    inputSize,
    sourceCount: imageFiles.length,
    sourcePaths: imageFiles.map((file) => file.path),
  };
}

module.exports = { convertImage, optimizePdf, compressPdf, createPdfFromImages };
