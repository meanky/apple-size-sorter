import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from .detector import AppleDetector, InvalidImageError

BASE_DIR = Path(__file__).resolve().parent.parent
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "10")) * 1024 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI):
    model_path = os.getenv("MODEL_PATH", str(BASE_DIR / "model" / "best.onnx"))
    app.state.detector = AppleDetector(model_path)
    yield
    app.state.detector = None


app = FastAPI(
    title="Детектирование и сортировка яблок",
    version="1.0.0",
    description="API находит яблоки на фотографии и сортирует их по видимому размеру.",
    lifespan=lifespan,
)
app.mount("/src", StaticFiles(directory=BASE_DIR / "src"), name="static")


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(BASE_DIR / "index.html")


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return FileResponse(BASE_DIR / "src" / "favicon.svg", media_type="image/svg+xml")


@app.get("/robots.txt", include_in_schema=False)
def robots():
    return PlainTextResponse("User-agent: *\nDisallow:\n")


@app.get("/health")
def health():
    detector = getattr(app.state, "detector", None)
    return {
        "status": "ok" if detector else "unavailable",
        "model_loaded": detector is not None,
        "input_size": [detector.input_width, detector.input_height] if detector else None,
    }


@app.post("/api/predict")
async def predict(file: UploadFile = File(...)):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=415, detail="Поддерживаются JPEG, PNG и WebP")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    await file.close()
    if not data:
        raise HTTPException(status_code=400, detail="Загружен пустой файл")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Размер файла превышает 10 МБ")

    detector = getattr(app.state, "detector", None)
    if detector is None:
        raise HTTPException(status_code=503, detail="Модель временно недоступна")

    try:
        return await run_in_threadpool(detector.predict, data)
    except InvalidImageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
