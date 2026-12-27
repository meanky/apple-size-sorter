const fileInput = document.querySelector('#file-input');
const chooseFile = document.querySelector('#choose-file');
const dropzone = document.querySelector('#dropzone');
const removeFile = document.querySelector('#remove-file');
const analyzeButton = document.querySelector('#analyze');
const analyzeLabel = document.querySelector('#analyze-label');
const selectedFile = document.querySelector('#selected-file');
const fileName = document.querySelector('#file-name');
const fileMeta = document.querySelector('#file-meta');
const previewImage = document.querySelector('#preview-image');
const imagePlaceholder = document.querySelector('#image-placeholder');
const statusText = document.querySelector('#status');
const errorText = document.querySelector('#error');
const results = document.querySelector('#results');
const resultsBody = document.querySelector('#results-body');
const newPhoto = document.querySelector('#new-photo');
const modelState = document.querySelector('#model-state');
const maxFileSize = 10 * 1024 * 1024;
const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
let currentFile = null;
let previewUrl = null;

function readableSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.ceil(bytes / 1024)} КБ`;
}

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
  if (!allowedTypes.includes(file.type)) {
    showError('Выберите изображение в формате JPEG, PNG или WebP.');
    return;
  }
  if (file.size > maxFileSize) {
    showError('Файл больше 10 МБ. Уменьшите изображение и попробуйте снова.');
    return;
  }

  clearPreviewUrl();
  currentFile = file;
  previewUrl = URL.createObjectURL(file);
  fileName.textContent = file.name;
  fileName.title = file.name;
  fileMeta.textContent = readableSize(file.size);
  selectedFile.hidden = false;
  previewImage.src = previewUrl;
  previewImage.hidden = false;
  imagePlaceholder.hidden = true;
  analyzeButton.disabled = false;
  results.hidden = true;
  statusText.textContent = 'Фотография готова к анализу.';
}

function resetSelection() {
  clearPreviewUrl();
  currentFile = null;
  fileInput.value = '';
  selectedFile.hidden = true;
  previewImage.hidden = true;
  previewImage.removeAttribute('src');
  imagePlaceholder.hidden = false;
  analyzeButton.disabled = true;
  analyzeLabel.textContent = 'Найти и измерить';
  statusText.textContent = '';
  showError();
}

function addCell(row, label, value) {
  const cell = document.createElement('td');
  cell.dataset.label = label;
  cell.textContent = value;
  row.append(cell);
}

function renderResults(data) {
  document.querySelector('#apple-count').textContent = data.count;
  document.querySelector('#inference-time').textContent = Math.round(data.inference_ms);
  document.querySelector('#image-size').textContent = `${data.image_width}×${data.image_height}`;
  const annotatedImage = document.querySelector('#annotated-image');
  annotatedImage.src = data.annotated_image;
  document.querySelector('#download').href = data.annotated_image;
  resultsBody.replaceChildren();

  for (const item of data.detections) {
    const row = document.createElement('tr');
    addCell(row, 'Место', `#${item.rank}`);
    addCell(row, 'Уверенность', `${Math.round(item.confidence * 100)}%`);
    addCell(row, 'Ширина, px', item.width.toFixed(1));
    addCell(row, 'Высота, px', item.height.toFixed(1));
    addCell(row, 'Площадь, px²', item.area.toFixed(0));
    addCell(row, 'Размер, px', item.size.toFixed(1));
    resultsBody.append(row);
  }

  document.querySelector('#table-wrap').hidden = data.count === 0;
  document.querySelector('#empty-result').hidden = data.count !== 0;
  results.hidden = false;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  results.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
}

async function analyze() {
  if (!currentFile || analyzeButton.disabled) return;
  const form = new FormData();
  form.append('file', currentFile);
  analyzeButton.disabled = true;
  analyzeLabel.textContent = 'Анализируем…';
  removeFile.disabled = true;
  chooseFile.disabled = true;
  statusText.textContent = 'Модель обрабатывает фотографию. Это может занять несколько секунд.';
  showError();

  try {
    const response = await fetch('/api/predict', { method: 'POST', body: form });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || 'Не удалось выполнить анализ.');
    renderResults(data);
    statusText.textContent = `Готово: найдено объектов — ${data.count}.`;
  } catch (error) {
    showError(error.message || 'Проверьте соединение и повторите попытку.');
    statusText.textContent = 'Анализ не завершён.';
  } finally {
    analyzeButton.disabled = false;
    analyzeLabel.textContent = 'Найти и измерить';
    removeFile.disabled = false;
    chooseFile.disabled = false;
  }
}

async function checkHealth() {
  try {
    const response = await fetch('/health');
    const data = await response.json();
    if (!response.ok || !data.model_loaded) throw new Error();
    modelState.classList.add('is-ready');
    modelState.querySelector('span:last-child').textContent = 'Модель загружена и готова к работе';
  } catch {
    modelState.classList.add('is-error');
    modelState.querySelector('span:last-child').textContent = 'Модель недоступна';
  }
}

chooseFile.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) setFile(fileInput.files[0]);
});
removeFile.addEventListener('click', resetSelection);
analyzeButton.addEventListener('click', analyze);
newPhoto.addEventListener('click', () => {
  resetSelection();
  results.hidden = true;
  document.querySelector('#analysis-title').scrollIntoView({ behavior: 'auto', block: 'start' });
  chooseFile.focus();
});

for (const eventName of ['dragenter', 'dragover']) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add('is-dragging');
  });
}
for (const eventName of ['dragleave', 'drop']) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove('is-dragging');
  });
}
dropzone.addEventListener('drop', (event) => {
  const file = event.dataTransfer.files[0];
  if (file) setFile(file);
});

checkHealth();
