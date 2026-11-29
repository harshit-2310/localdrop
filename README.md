# LocalDrop

LocalDrop is a macOS desktop file toolbox. It converts and compresses images in batches, performs lossless structural optimization on PDFs, and keeps all selected files on the user's device.

## What it does

- Drag in files or choose several at once.
- Convert images to WebP, JPG, PNG, or AVIF, with optional resizing and quality control.
- Combine selected photos into a single PDF, one photo per page, with adjustable JPEG quality and optional resizing.
- Re-save PDFs with object streams, and only create an output when the result is smaller.
- Optionally compress existing PDFs by re-rendering pages at a chosen quality and width.
- Review original and output sizes, processing status, and the total space saved.
- Choose an output folder. Originals are never overwritten.

## Privacy

File contents are processed by the desktop app on the local machine. LocalDrop does not upload files, require an account, or include analytics. The renderer has no direct Node.js access; file operations are exposed through a narrow preload bridge.

## Run locally

Requires Node.js 22.12+ (or 20.19+ for Vite 8) and npm.

```sh
npm install
npm run dev
```

Run the processing checks with `npm test` and create the macOS app, ZIP, and DMG with `npm run dist`.

## Create a compressed PDF from photos

1. Choose **Photos to PDF**.
2. Add several photos. Their queue order becomes the PDF page order.
3. Choose a PDF name and photo quality. Lower quality and a smaller max width usually produce a smaller PDF.
4. Choose an output folder and select **Create compressed PDF**.

Each photo becomes one page. The PDF uses JPEG-compressed photos; a lower quality setting can reduce visual quality. Original photos are never changed.

## Compress an existing PDF

1. Choose **Convert images** and add one or more PDF files.
2. Turn on **Compress existing PDFs**.
3. Adjust **Quality & compression** and, if needed, **Max page / photo width**.
4. Choose an output folder and select **Process batch**.

This stronger compression flattens each page into an image. Text is no longer searchable, and links, forms, comments, and signatures are not preserved. LocalDrop keeps the original file unchanged. Leave the setting off for lossless structural optimization.

## Build installers

```sh
npm run dist
```

Build the macOS package on macOS for the most reliable native dependency packaging. The Apple Silicon app, ZIP, and DMG are written to `dist/`.

## Current limits

- Optimizing an existing PDF is lossless and structural. PDFs that are already well optimized, or whose size comes mostly from embedded images, may not get smaller.
- The optional **Compress existing PDFs** setting renders each page to an image. This can shrink scanned or image-heavy PDFs, but text is no longer searchable and links, forms, comments, signatures, and accessibility structure are not preserved. It is off by default; originals are never overwritten.
- Creating a PDF from photos recompresses the photos as JPEG at the selected quality, so this can reduce file size with some image-quality loss. Original photos stay untouched.
- GIF input is treated as a still image (first frame).
- AVIF output support depends on the native image library bundled with the app.

## License

MIT. See `LICENSE`.
