import './styles.css';
import { inspectBytes, removeC2pa } from './c2pa';
import type { FileReport } from './types';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('App root is missing');

let reports: FileReport[] = [];
let busy = false;

const escapeHtml = (value: string) => value.replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char] ?? char);
const formatBytes = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const outputName = (name: string) => name.replace(/(\.[^.]+)?$/, '-without-c2pa$1');
document.documentElement.dataset.theme = localStorage.getItem('c2pa-theme') === 'dark' ? 'dark' : 'light';

function render() {
  const detected = reports.filter((report) => report.hasC2pa).length;
  const cleaned = reports.filter((report) => report.status === 'cleaned').length;
  const dark = document.documentElement.dataset.theme === 'dark';
  app!.innerHTML = `
    <main class="shell">
      <header class="topbar">
        <div class="brand-mark" aria-hidden="true"><span>C</span></div>
        <div class="brand-copy"><strong>C2PA Remover</strong><span>Private by default</span></div>
        <button class="theme-button" id="theme-toggle" title="${dark ? 'Use light mode' : 'Use dark mode'}" aria-label="${dark ? 'Use light mode' : 'Use dark mode'}">${dark ? '☀' : '☾'}</button>
        <button class="icon-button" id="clear" title="Clear all files" ${reports.length ? '' : 'disabled'}>×</button>
      </header>
      <section class="hero">
        <div class="eyebrow"><span class="live-dot"></span> Local file utility</div>
        <h1>Inspect. Read. Clean.</h1>
        <p>Remove C2PA provenance metadata from images and videos without uploading a byte.</p>
      </section>
      <section class="dropzone ${reports.length ? 'has-files' : ''}" id="dropzone" tabindex="0">
        <input id="file-input" type="file" multiple accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,.png,.jpg,.jpeg,.webp,.mp4,.mov" hidden>
        <div class="upload-icon">＋</div>
        <strong>${reports.length ? 'Add more files' : 'Drop files here'}</strong>
        <span>or choose from your device</span>
        <small>PNG · JPEG · WebP · MP4 · MOV</small>
      </section>
      ${reports.length ? `
        <section class="summary">
          <div><strong>${reports.length}</strong><span>files</span></div>
          <div><strong>${detected}</strong><span>with C2PA</span></div>
          <div><strong>${cleaned}</strong><span>cleaned</span></div>
        </section>
        <section class="file-list" aria-live="polite">
          ${reports.map((report) => `
            <article class="file-card ${report.status}">
              <div class="file-icon ${report.kind}">${report.kind === 'video' ? '▶' : '▧'}</div>
              <div class="file-main">
                <div class="file-title"><strong title="${escapeHtml(report.file.name)}">${escapeHtml(report.file.name)}</strong><span>${formatBytes(report.file.size)}</span></div>
                <div class="file-state ${report.hasC2pa ? 'found' : 'clear'}">${statusLabel(report)}</div>
                ${report.error ? `<div class="error-text">${escapeHtml(report.error)}</div>` : ''}
                ${report.hasC2pa ? `<details><summary>Read metadata signals</summary><div class="metadata">${report.hits.map((hit) => `<div><span>${escapeHtml(hit.label)}</span><code>0x${hit.offset.toString(16).padStart(6, '0')}</code></div>`).join('')}${report.readable.length ? `<p>${report.readable.map(escapeHtml).join('<br>')}</p>` : '<p class="muted">Manifest payload detected; no readable text fields found.</p>'}</div></details>` : ''}
              </div>
              <button class="remove-file" data-id="${escapeHtml(report.id)}" title="Remove file">×</button>
            </article>
          `).join('')}
        </section>
        <button class="primary-button" id="clean-all" ${busy || !detected ? 'disabled' : ''}>
          <span>${busy ? 'Cleaning files…' : detected ? `Remove C2PA from ${detected} file${detected === 1 ? '' : 's'}` : 'No C2PA metadata found'}</span><b>↗</b>
        </button>
        ${cleaned ? `<button class="download-button" id="download-all">Download cleaned files <span>↓</span></button>` : ''}
      ` : `
        <div class="feature-row"><span><b>01</b> Detect</span><span><b>02</b> Read</span><span><b>03</b> Clean</span></div>
      `}
      <footer><span>Your files stay on this device.</span><span>Local-only processing</span></footer>
    </main>
  `;
  bindEvents();
}

function statusLabel(report: FileReport): string {
  if (report.status === 'cleaned') return 'Cleaned · ready to download';
  if (report.status === 'skipped') return 'No C2PA metadata found';
  if (report.status === 'error') return 'Could not process this file';
  if (report.hasC2pa) return `${report.hits.length} C2PA signal${report.hits.length === 1 ? '' : 's'} detected`;
  return 'No C2PA metadata found';
}

async function addFiles(files: FileList | File[]) {
  const next = Array.from(files);
  for (const file of next) {
    if (reports.some((report) => report.file.name === file.name && report.file.size === file.size && report.file.lastModified === file.lastModified)) continue;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      reports.push(inspectBytes(file, bytes));
    } catch {
      reports.push({ id: `${file.name}-${Date.now()}`, file, kind: 'unknown', hasC2pa: false, hits: [], readable: [], status: 'error', error: 'The file could not be read locally.' });
    }
  }
  render();
}

async function cleanAll() {
  if (busy) return;
  busy = true;
  render();
  for (let index = 0; index < reports.length; index += 1) {
    const report = reports[index];
    if (!report.hasC2pa || report.status === 'cleaned') { if (!report.hasC2pa) report.status = 'skipped'; continue; }
    try {
      const bytes = new Uint8Array(await report.file.arrayBuffer());
      report.output = removeC2pa(report, bytes);
      report.outputName = outputName(report.file.name);
      report.status = 'cleaned';
    } catch {
      report.status = 'error';
      report.error = 'The C2PA segment could not be removed safely.';
    }
    render();
  }
  busy = false;
  render();
}

function downloadAll() {
  for (const report of reports.filter((item) => item.status === 'cleaned' && item.output && item.outputName)) {
    const url = URL.createObjectURL(report.output!);
    const link = document.createElement('a');
    link.href = url;
    link.download = report.outputName!;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

function bindEvents() {
  const zone = document.querySelector<HTMLElement>('#dropzone');
  const input = document.querySelector<HTMLInputElement>('#file-input');
  zone?.addEventListener('click', () => input?.click());
  zone?.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') input?.click(); });
  zone?.addEventListener('dragover', (event) => { event.preventDefault(); zone.classList.add('dragging'); });
  zone?.addEventListener('dragleave', () => zone.classList.remove('dragging'));
  zone?.addEventListener('drop', (event) => { event.preventDefault(); zone.classList.remove('dragging'); if (event.dataTransfer?.files) void addFiles(event.dataTransfer.files); });
  input?.addEventListener('change', () => { if (input.files) void addFiles(input.files); input.value = ''; });
  document.querySelector('#clear')?.addEventListener('click', () => { reports = []; render(); });
  document.querySelector('#theme-toggle')?.addEventListener('click', () => {
    document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('c2pa-theme', document.documentElement.dataset.theme);
    render();
  });
  document.querySelector('#clean-all')?.addEventListener('click', () => void cleanAll());
  document.querySelector('#download-all')?.addEventListener('click', downloadAll);
  document.querySelectorAll<HTMLButtonElement>('.remove-file').forEach((button) => button.addEventListener('click', (event) => { event.stopPropagation(); reports = reports.filter((report) => report.id !== button.dataset.id); render(); }));
}

render();
