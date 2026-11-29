import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const formatBytes = (bytes) => {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = units[0];
  for (let i = 1; value >= 1024 && i < units.length; i += 1) {
    value /= 1024;
    unit = units[i];
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${unit}`;
};

const iconFor = (file) => file.kind === 'pdf' ? 'PDF' : file.kind === 'image' ? file.extension.toUpperCase() : 'FILE';

export default function App() {
  const [files, setFiles] = useState([]);
  const [outputDir, setOutputDir] = useState('');
  const [format, setFormat] = useState('webp');
  const [taskMode, setTaskMode] = useState('convert');
  const [compressPdf, setCompressPdf] = useState(false);
  const [pdfName, setPdfName] = useState('photo-collection');
  const [quality, setQuality] = useState(82);
  const [maxWidth, setMaxWidth] = useState('');
  const [dragging, setDragging] = useState(false);
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState(null);
  const [results, setResults] = useState([]);
  const inputRef = useRef(null);

  const addPaths = useCallback(async (paths) => {
    const incoming = await window.localDrop.inspect(paths);
    setFiles((current) => {
      const seen = new Set(current.map((file) => file.path));
      return [...current, ...incoming.filter((file) => !seen.has(file.path))];
    });
    setResults([]);
  }, []);

  useEffect(() => window.localDrop.onProgress(setProgress), []);

  const imageCount = files.filter((file) => file.kind === 'image').length;
  const pdfCount = files.filter((file) => file.kind === 'pdf').length;
  const totalSize = files.filter((file) => taskMode !== 'images-to-pdf' || file.kind === 'image').reduce((sum, file) => sum + file.size, 0);
  const processCount = taskMode === 'images-to-pdf' ? imageCount : files.length;
  const ready = processCount > 0 && Boolean(outputDir) && !working;
  const finished = results.length > 0;
  const savedBytes = results.reduce((sum, result) => {
    const original = files.find((file) => file.path === result.path);
    const sourceBytes = result.inputSize || original?.size;
    if (result.outputSize && sourceBytes) return sum + Math.max(0, sourceBytes - result.outputSize);
    return sum;
  }, 0);

  const summaryText = useMemo(() => {
    const parts = [];
    if (imageCount) parts.push(`${imageCount} image${imageCount === 1 ? '' : 's'}`);
    if (pdfCount) parts.push(`${pdfCount} PDF${pdfCount === 1 ? '' : 's'}`);
    return parts.join(' · ');
  }, [imageCount, pdfCount]);

  const onDrop = async (event) => {
    event.preventDefault();
    setDragging(false);
    const paths = window.localDrop.getDroppedPaths([...event.dataTransfer.files]);
    await addPaths(paths);
  };

  const chooseFiles = async () => addPaths(await window.localDrop.pickFiles());

  const processFiles = async () => {
    setWorking(true);
    setResults([]);
    setProgress({ completed: 0, total: processCount });
    try {
      const batchResults = await window.localDrop.process({
        files,
        outputDir,
        options: { mode: taskMode, format, quality, maxWidth: Number(maxWidth) || null, pdfName, compressPdf },
      });
      setResults(batchResults);
    } catch (error) {
      setResults([{ error: error.message || 'The batch could not be completed.' }]);
    } finally {
      setProgress(null);
      setWorking(false);
    }
  };

  const successful = results.filter((result) => result.outputPath).length;
  const failed = results.filter((result) => result.error).length;
  const unchanged = results.filter((result) => result.skipped).length;

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="LocalDrop home">
          <span className="brand-mark"><span /><span /><span /></span>
          <span>localdrop</span>
        </a>
        <div className="local-badge"><span className="status-dot" /> Files stay on this device</div>
      </header>

      <section className="intro" id="top">
        <div className="eyebrow"><span className="eyebrow-line" /> PRIVATE FILE TOOLS</div>
        <h1>Your files.<br /><span>Your computer.</span></h1>
        <p>Convert images, combine photos into a compressed PDF, or optimize existing PDFs. Everything runs locally.</p>
      </section>

      <div className="task-switch" role="tablist" aria-label="Choose what to make">
        <button className={`task-option ${taskMode === 'convert' ? 'task-selected' : ''}`} onClick={() => { setTaskMode('convert'); setResults([]); }} role="tab" aria-selected={taskMode === 'convert'}>
          <span className="task-icon">↗</span><span><strong>Convert images</strong><small>Batch convert and resize</small></span>
        </button>
        <button className={`task-option ${taskMode === 'images-to-pdf' ? 'task-selected' : ''}`} onClick={() => { setTaskMode('images-to-pdf'); setResults([]); }} role="tab" aria-selected={taskMode === 'images-to-pdf'}>
          <span className="task-icon pdf-task-icon">▤</span><span><strong>Photos to PDF</strong><small>Combine and compress photos</small></span>
        </button>
      </div>

      <section
        className={`dropzone ${dragging ? 'dropzone-active' : ''} ${files.length ? 'dropzone-compact' : ''}`}
        onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
        onDrop={onDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') chooseFiles(); }}
      >
        <input ref={inputRef} type="file" multiple accept={taskMode === 'images-to-pdf' ? 'image/*' : 'image/png,image/jpeg,image/webp,image/tiff,image/avif,image/gif,application/pdf'} onChange={(event) => { addPaths(window.localDrop.getDroppedPaths([...event.target.files])); event.target.value = ''; }} />
        <div className="upload-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14v5h14v-5" /></svg></div>
        <div className="drop-copy">
          <strong>{files.length ? 'Drop more files here' : taskMode === 'images-to-pdf' ? 'Drop multiple photos here' : 'Drop files here'}</strong>
          <span>{taskMode === 'images-to-pdf' ? 'Each photo becomes a page in one compressed PDF' : 'PNG, JPG, WebP, TIFF, AVIF, GIF and PDF'}</span>
        </div>
        <button className="button button-dark" onClick={(event) => { event.stopPropagation(); chooseFiles(); }}>Browse files <span>↗</span></button>
      </section>

      {files.length > 0 && <>
        <section className="workspace-grid">
          <div className="panel file-panel">
            <div className="panel-heading">
              <div><span className="section-kicker">01 / YOUR FILES</span><h2>Batch queue <span className="count-pill">{files.length}</span></h2></div>
              <button className="text-button" onClick={() => { setFiles([]); setResults([]); }}>Clear all</button>
            </div>
            <div className="queue-summary"><span>{taskMode === 'images-to-pdf' ? `${imageCount} photo${imageCount === 1 ? '' : 's'} for your PDF` : summaryText || 'No supported files'}</span><span>{formatBytes(totalSize)} total</span></div>
            {taskMode === 'images-to-pdf' && pdfCount > 0 && <div className="mode-warning"><span>Existing PDFs aren’t included in photo exports.</span><button onClick={() => { setTaskMode('convert'); setResults([]); }}>Switch to Convert images →</button></div>}
            <div className="file-list">
              {files.map((file) => {
                const result = results.find((item) => item.path === file.path || item.sourcePaths?.includes(file.path));
                return <div className="file-row" key={file.path}>
                  <div className={`file-type ${file.kind === 'pdf' ? 'pdf-type' : ''}`}>{iconFor(file)}</div>
                  <div className="file-details"><strong title={file.name}>{file.name}</strong><span>{result?.error ? result.error : taskMode === 'images-to-pdf' && file.kind === 'pdf' ? 'Not included — choose photos only' : result?.sourcePaths?.includes(file.path) ? 'Included in the compressed PDF' : result?.skipped ? result.reason : result?.outputPath ? (file.kind === 'pdf' && compressPdf ? 'Compressed copy created' : 'Ready in output folder') : file.kind === 'pdf' ? (compressPdf ? 'Lossy PDF compression' : 'Lossless PDF optimization') : 'Image conversion'}</span></div>
                  <div className="file-size">{formatBytes(file.size)}{result?.outputSize && (!result.sourcePaths || result.path === file.path) ? <span>{formatBytes(result.outputSize)} output</span> : null}</div>
                  <button className="remove-button" aria-label={`Remove ${file.name}`} onClick={() => { setFiles((current) => current.filter((item) => item.path !== file.path)); setResults((current) => current.filter((item) => item.path !== file.path)); }}>×</button>
                </div>;
              })}
            </div>
            <div className="drop-footnote"><span className="tiny-lock">⌑</span> Drag in multiple files for one batch. Original files are never overwritten.</div>
          </div>

          <aside className="panel settings-panel">
            <div className="panel-heading"><div><span className="section-kicker">02 / OUTPUT</span><h2>Make it yours</h2></div></div>
            {taskMode === 'convert' ? <>
              <label className="field-label" htmlFor="format">Image format</label>
              <div className="format-picker" id="format">
                {['webp', 'jpg', 'png', 'avif'].map((item) => <button key={item} className={format === item ? 'format-option selected' : 'format-option'} onClick={() => setFormat(item)}>{item.toUpperCase()}</button>)}
              </div>
            </> : <>
              <label className="field-label" htmlFor="pdfName">PDF file name</label>
              <div className="input-with-unit pdf-name-input"><input id="pdfName" type="text" value={pdfName} onChange={(event) => setPdfName(event.target.value)} placeholder="photo-collection" /><span>.pdf</span></div>
            </>}
            <div className="range-label"><label className="field-label" htmlFor="quality">{taskMode === 'images-to-pdf' ? 'Photo quality & compression' : 'Quality'}</label><span>{quality}<small>/100</small></span></div>
            <input className="quality-range" id="quality" type="range" min="35" max="100" value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
            <div className="range-ends"><span>Smaller file</span><span>Sharper photos</span></div>
            {taskMode === 'convert' && pdfCount > 0 && <label className="pdf-compress-toggle">
              <input type="checkbox" checked={compressPdf} onChange={(event) => setCompressPdf(event.target.checked)} />
              <span><strong>Compress existing PDFs</strong><small>Re-render pages to reduce file size</small></span>
            </label>}
            <label className="field-label width-label" htmlFor="maxWidth">{taskMode === 'convert' && compressPdf && pdfCount > 0 ? 'Max page / photo width' : 'Max photo width'} <span>optional</span></label>
            <div className="input-with-unit"><input id="maxWidth" type="number" min="100" max="12000" placeholder="Keep original" value={maxWidth} onChange={(event) => setMaxWidth(event.target.value)} /><span>px</span></div>
            <div className="pdf-note"><span className="pdf-note-icon">↳</span><span>{taskMode === 'images-to-pdf' ? <><strong>One photo per PDF page</strong><br />Photos are recompressed at this quality. Originals stay untouched.</> : compressPdf && pdfCount > 0 ? <><strong>Pages become flat images</strong><br />Text is no longer searchable; links, forms, comments, and signatures are not preserved. Originals stay untouched.</> : <><strong>Existing PDFs stay lossless</strong><br />They may not shrink if already optimized.</>}</span></div>
            <div className="output-picker">
              <span className="field-label">Save finished files to</span>
              <button className="folder-button" onClick={async () => { const folder = await window.localDrop.chooseOutput(); if (folder) setOutputDir(folder); }}>
                <span className="folder-icon">▱</span><span className="folder-name">{outputDir || 'Choose a folder'}</span><span className="folder-chevron">↗</span>
              </button>
            </div>
            <button className="button button-primary process-button" disabled={!ready} onClick={processFiles}>
              {working ? `Processing ${progress?.completed || 0} of ${processCount}…` : taskMode === 'images-to-pdf' ? 'Create compressed PDF' : 'Process batch'} <span>→</span>
            </button>
            <div className="privacy-note"><span className="privacy-spark">✳</span> No uploads. No accounts. No surprises.</div>
          </aside>
        </section>

        {finished && <section className="result-banner">
          <div className="result-mark">✓</div>
          <div className="result-copy"><strong>{taskMode === 'images-to-pdf' && successful ? 'Photo PDF created' : 'Batch complete'}</strong><span>{taskMode === 'images-to-pdf' && successful ? `${results.find((result) => result.outputPath)?.sourceCount || imageCount} photos combined into one PDF` : `${successful} created${unchanged ? ` · ${unchanged} unchanged` : ''}${failed ? ` · ${failed} need attention` : ''}`}</span></div>
          <div className="result-saved"><span>{savedBytes > 0 ? `${formatBytes(savedBytes)} saved` : 'Results ready'}</span><button onClick={() => { const first = results.find((result) => result.outputPath); if (first) window.localDrop.reveal(first.outputPath); }}>Show output ↗</button></div>
        </section>}
      </>}

      <footer className="footer"><span>LOCALDROP <span className="footer-separator">/</span> A SMALL TOOL FOR BIG FILES</span><span><span className="footer-green" /> Processing happens on your device</span></footer>
    </main>
  );
}
