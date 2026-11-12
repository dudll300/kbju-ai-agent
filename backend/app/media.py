"""Validate original uploads and keep files outside public static mounts."""

import io
import uuid
from fastapi import HTTPException
from PIL import Image, UnidentifiedImageError

ALLOWED = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}


def validate_image(content, settings):
    if not content or len(content) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, "Пустой файл или превышен максимальный размер фото")
    try:
        with Image.open(io.BytesIO(content)) as image:
            if image.format not in ALLOWED:
                raise HTTPException(415, "Поддерживаются JPEG, PNG, WEBP")
            if image.width * image.height > 25_000_000:
                raise HTTPException(413, "Слишком большое разрешение изображения")
            extension = ALLOWED[image.format]
            image.verify()
    except (
        UnidentifiedImageError,
        OSError,
        ValueError,
        SyntaxError,
        Image.DecompressionBombError,
    ):
        raise HTTPException(400, "Не удалось открыть изображение") from None
    return extension


def save_image(content, extension, settings):
    root = settings.media_root.resolve()
    root.mkdir(parents=True, exist_ok=True)
    name = uuid.uuid4().hex + extension
    path = root / name
    try:
        path.write_bytes(content)
    except OSError:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    return name


def photo_path(name, settings):
    path = (settings.media_root / name).resolve()
    if path.parent != settings.media_root.resolve() or not path.is_file():
        raise HTTPException(404, "Фото не найдено")
    return path


def image_for_ai(path):
    import base64

    with Image.open(path) as image:
        image = image.convert("RGB")
        image.thumbnail((1600, 1600))
        output = io.BytesIO()
        image.save(output, format="JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(output.getvalue()).decode(
        "ascii"
    )
