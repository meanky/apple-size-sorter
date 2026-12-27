const fileInput = document.querySelector('#file-input');
const fileName = document.querySelector('#file-name');
const analyzeButton = document.querySelector('#analyze');
const previewPanel = document.querySelector('#preview-panel');
const previewImage = document.querySelector('#preview-image');
const statusText = document.querySelector('#status');
const errorText = document.querySelector('#error');
const results = document.querySelector('#results');
const resultsBody = document.querySelector('#results-body');
const tableContainer = document.querySelector('#table-container');
const emptyResult = document.querySelector('#empty-result');
const maxFileSize = 10 * 1024 * 1024;
const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
let currentFile = null;
let previewUrl = null;

function showError(message = '') {
  errorText.textContent = message;
  errorText.hidden = !message;
}

function clearPreviewUrl() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
}

function setFile(file) {
  showError();
  statusText.textContent = '';
  results.hidden = true;
  if (!allowedTypes.includes(file.type)) {
    showError('Выберите JPEG, PNG или WebP.');
    return;
  }
  if (file.size > maxFileSize) {
    showError('Размер файла не должен превышать 10 МБ.');
    return;
  }

  clearPreviewUrl();
  currentFile = file;
  previewUrl = URL.createObjectURL(file);
  fileName.textContent = file.name;
  previewImage.src = previewUrl;
  previewPanel.hidden = false;
  analyzeButton.disabled = false;
}

function addCell(row, value) {
  const cell = document.createElement('td');
  cell.textContent = value;
  row.append(cell);
}

function renderResults(data) {
  clearPreviewUrl();
  previewImage.src = data.annotated_image;
  resultsBody.replaceChildren();
  for (const item of data.detections) {
    const row = document.createElement('tr');
    addCell(row, item.rank);
    addCell(row, `${Math.round(item.confidence * 100)}%`);
    addCell(row, item.width.toFixed(1));
    addCell(row, item.height.toFixed(1));
    addCell(row, item.area.toFixed(0));
    addCell(row, item.size.toFixed(1));
    resultsBody.append(row);
  }

  tableContainer.hidden = data.count === 0;
  emptyResult.hidden = data.count !== 0;
  results.hidden = false;
  statusText.textContent = `Найдено яблок: ${data.count}`;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  results.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
}

async function analyze() {
  if (!currentFile || analyzeButton.disabled) return;
  const form = new FormData();
  form.append('file', currentFile);
  analyzeButton.disabled = true;
  analyzeButton.textContent = 'Поиск…';
  statusText.textContent = 'Обработка…';
  showError();
  results.hidden = true;

  try {
    const response = await fetch('/api/predict', { method: 'POST', body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'Не удалось выполнить анализ.');
    renderResults(data);
  } catch (error) {
    statusText.textContent = '';
    showError(error.message || 'Проверьте соединение и повторите попытку.');
  } finally {
    analyzeButton.disabled = false;
    analyzeButton.textContent = 'Найти яблоки';
  }
}

fileInput.addEventListener('click', () => {
  fileInput.value = '';
});
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) setFile(fileInput.files[0]);
});
analyzeButton.addEventListener('click', analyze);
