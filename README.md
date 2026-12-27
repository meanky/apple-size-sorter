# Детектирование и сортировка яблок

Веб-приложение принимает фотографию, находит яблоки с помощью ONNX-модели YOLO26n и сортирует их по видимому размеру ограничивающей рамки.

## Публичная версия

- Сайт: https://apple-size-sorter.onrender.com/
- Репозиторий: https://github.com/meanky/apple-size-sorter
- Документация API: https://apple-size-sorter.onrender.com/docs

## Состав

- `server/main.py` — FastAPI, маршруты, проверка входного файла.
- `server/detector.py` — подготовка изображения, ONNX-инференс, расчёт размеров и разметка.
- `index.html`, `src/` — адаптивный интерфейс без сборки.
- `model/best.onnx` — итоговая модель, дообученная на собственном датасете студента.
- `Dockerfile`, `render.yaml` — локальный контейнер и деплой на Render.

## Локальный запуск

Требуются Python 3.11 и файл `model/best.onnx`.

```bash
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn server.main:app --host 0.0.0.0 --port 8000
```

Открыть `http://localhost:8000`. Документация API: `http://localhost:8000/docs`.

Для проверки с другой NMS-free ONNX-моделью YOLO26:

```bash
MODEL_PATH=/absolute/path/model.onnx APPLE_CLASS_ID=0 uvicorn server.main:app --port 8000
```

У предобученной COCO-модели класс `apple` имеет идентификатор `47`; у итоговой одноклассовой модели — `0`.

## Docker

```bash
docker build -t apple-size-sorter .
docker run --rm -p 8000:8000 -e PORT=8000 apple-size-sorter
curl http://localhost:8000/health
```

## API

### `POST /api/predict`

Multipart-форма с полем `file`: JPEG, PNG или WebP размером до 10 МБ. Ответ JSON содержит:

- `image_width`, `image_height` — размер исходного изображения после EXIF-поворота;
- `count` — число обнаруженных яблок;
- `inference_ms` — время ONNX-инференса на сервере;
- `detections` — массив, отсортированный по `size` по убыванию;
- `annotated_image` — размеченное JPEG-изображение в Data URL.

Для каждого объекта возвращаются `rank`, `confidence`, `x`, `y`, `width`, `height`, `area`, `size`. Координаты и размеры измеряются в пикселях исходного изображения. Используются формулы:

```text
area = width * height
size = sqrt(width * height)
```

Пример запроса:

```bash
curl -X POST -F "file=@photo.jpg" http://localhost:8000/api/predict
```

Коды ошибок: `400` — пустой или повреждённый файл, `413` — превышен размер, `415` — неподдерживаемый формат, `503` — модель недоступна.

### `GET /health`

Возвращает готовность модели и размер её входного изображения.

## Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---:|---|
| `MODEL_PATH` | `model/best.onnx` | Путь к NMS-free ONNX-модели |
| `APPLE_CLASS_ID` | `0` | Идентификатор класса яблока |
| `CONFIDENCE_THRESHOLD` | `0.25` | Минимальная уверенность |
| `ONNX_THREADS` | `2` | Число потоков ONNX Runtime |
| `MAX_UPLOAD_MB` | `10` | Лимит размера загрузки |
| `PORT` | `8000` | Порт веб-сервера в Docker |

## Render

Репозиторий содержит `render.yaml`. В Render нужно создать Blueprint из GitHub-репозитория или Web Service с Docker, выбрать план Free и указать health check `/health`. Сервис слушает порт из автоматически установленной переменной `PORT`.

Бесплатный сервис останавливается после 15 минут без входящего трафика, а следующий запрос может запускать его около минуты. Загруженные фотографии обрабатываются в памяти и не сохраняются.
