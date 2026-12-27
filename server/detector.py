import base64
import io
import math
import os
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw, ImageFont, ImageOps, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 25_000_000


class InvalidImageError(ValueError):
    pass


class AppleDetector:
    def __init__(self, model_path: str | Path):
        self.model_path = Path(model_path)
        if not self.model_path.is_file():
            raise FileNotFoundError(f"ONNX model not found: {self.model_path}")

        threads = max(1, int(os.getenv("ONNX_THREADS", "2")))
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
        options.log_severity_level = 3
        self.session = ort.InferenceSession(
            str(self.model_path), sess_options=options, providers=["CPUExecutionProvider"]
        )
        self.input_name = self.session.get_inputs()[0].name
        shape = self.session.get_inputs()[0].shape
        if len(shape) != 4 or not isinstance(shape[2], int) or not isinstance(shape[3], int):
            raise ValueError("The ONNX model must have a static NCHW input shape")
        self.input_height = shape[2]
        self.input_width = shape[3]
        self.confidence = float(os.getenv("CONFIDENCE_THRESHOLD", "0.25"))
        self.apple_class_id = int(os.getenv("APPLE_CLASS_ID", "0"))

    def _letterbox(self, image: Image.Image) -> tuple[np.ndarray, float, float, float]:
        original_width, original_height = image.size
        scale = min(
            self.input_width / original_width,
            self.input_height / original_height,
        )
        resized_width = round(original_width * scale)
        resized_height = round(original_height * scale)
        pad_x = (self.input_width - resized_width) / 2
        pad_y = (self.input_height - resized_height) / 2
        left = round(pad_x - 0.1)
        top = round(pad_y - 0.1)

        canvas = Image.new("RGB", (self.input_width, self.input_height), (114, 114, 114))
        resized = image.resize((resized_width, resized_height), Image.Resampling.BILINEAR)
        canvas.paste(resized, (left, top))
        array = np.asarray(canvas, dtype=np.float32) / 255.0
        array = np.transpose(array, (2, 0, 1))[None, ...]
        return np.ascontiguousarray(array), scale, float(left), float(top)

    def _decode(self, output: np.ndarray) -> np.ndarray:
        predictions = np.squeeze(output, axis=0)
        if predictions.ndim != 2:
            raise ValueError(f"Unexpected ONNX output shape: {output.shape}")
        if predictions.shape[1] != 6 and predictions.shape[0] == 6:
            predictions = predictions.T
        if predictions.shape[1] != 6:
            raise ValueError(
                "Expected an NMS-free YOLO26 output with columns x1, y1, x2, y2, score, class"
            )
        return predictions

    def predict(self, data: bytes) -> dict:
        try:
            source = Image.open(io.BytesIO(data))
            source.load()
            image = ImageOps.exif_transpose(source).convert("RGB")
        except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as exc:
            raise InvalidImageError("Не удалось прочитать изображение") from exc

        original_width, original_height = image.size
        batch, scale, pad_x, pad_y = self._letterbox(image)
        started = time.perf_counter()
        output = self.session.run(None, {self.input_name: batch})[0]
        predictions = self._decode(output)
        inference_ms = (time.perf_counter() - started) * 1000

        mask = (predictions[:, 4] >= self.confidence) & (
            predictions[:, 5].astype(np.int32) == self.apple_class_id
        )
        detections = []
        for x1, y1, x2, y2, score, _ in predictions[mask]:
            left = float(np.clip((x1 - pad_x) / scale, 0, original_width))
            top = float(np.clip((y1 - pad_y) / scale, 0, original_height))
            right = float(np.clip((x2 - pad_x) / scale, 0, original_width))
            bottom = float(np.clip((y2 - pad_y) / scale, 0, original_height))
            width = max(0.0, right - left)
            height = max(0.0, bottom - top)
            if width < 1 or height < 1:
                continue
            detections.append(
                {
                    "confidence": round(float(score), 4),
                    "x": round(left, 2),
                    "y": round(top, 2),
                    "width": round(width, 2),
                    "height": round(height, 2),
                    "area": round(width * height, 2),
                    "size": round(math.sqrt(width * height), 2),
                }
            )

        detections.sort(key=lambda item: item["size"], reverse=True)
        for rank, detection in enumerate(detections, start=1):
            detection["rank"] = rank

        return {
            "image_width": original_width,
            "image_height": original_height,
            "count": len(detections),
            "inference_ms": round(inference_ms, 2),
            "detections": detections,
            "annotated_image": self._annotated_data_uri(image, detections),
        }

    def _annotated_data_uri(self, image: Image.Image, detections: list[dict]) -> str:
        annotated = image.copy()
        draw = ImageDraw.Draw(annotated)
        line_width = max(2, round(max(image.size) / 400))
        font_size = max(16, round(max(image.size) / 55))
        try:
            font = ImageFont.truetype("DejaVuSans-Bold.ttf", font_size)
        except OSError:
            font = ImageFont.load_default(size=font_size)

        for detection in detections:
            left = detection["x"]
            top = detection["y"]
            right = left + detection["width"]
            bottom = top + detection["height"]
            draw.rectangle((left, top, right, bottom), outline=(211, 47, 47), width=line_width)
            label = f'#{detection["rank"]} {detection["confidence"]:.0%}'
            text_box = draw.textbbox((left, top), label, font=font)
            label_width = text_box[2] - text_box[0] + 12
            label_height = text_box[3] - text_box[1] + 10
            label_top = max(0, top - label_height)
            draw.rectangle((left, label_top, left + label_width, label_top + label_height), fill=(211, 47, 47))
            draw.text((left + 6, label_top + 3), label, fill=(255, 255, 255), font=font)

        buffer = io.BytesIO()
        annotated.save(buffer, format="JPEG", quality=90, optimize=True)
        encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
        return f"data:image/jpeg;base64,{encoded}"
