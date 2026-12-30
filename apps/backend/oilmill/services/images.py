"""The images uploaded by the staff that the backend and the browsers decode (the mill's logo, the
organic logo of the labels): their size is read from the header and bounded before any decoding, so
that a few KB of PNG never become gigabytes of pixels (a decompression bomb)."""

import warnings

from ..errors import DomainError

# a logo: 4096 pixels are 35 cm at 300 dpi; decoded, at most 64 MiB
MAX_SIDE = 4096


class ImageError(DomainError):
    default_detail = "Immagine non valida."


def check_size(upload, *, field):
    """400 ``image_too_large`` when a side of ``upload`` exceeds MAX_SIDE; what Pillow cannot read is left to the
    caller's format checks. The upload is read from where it was, and left there."""
    from PIL import Image  # reportlab's dependency

    position = upload.tell()
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(upload) as image:  # the header only: nothing is decoded
                width, height = image.size
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        width = height = None  # over Pillow's own limit (MAX_IMAGE_PIXELS), far above MAX_SIDE
    except Exception:  # not an image Pillow reads: the format is the caller's check
        return
    finally:
        upload.seek(position)
    if width is None or max(width, height) > MAX_SIDE:
        raise ImageError(400, "image_too_large", f"L'immagine è troppo grande: al massimo {MAX_SIDE} pixel per lato.",
                         field=field, max_side=MAX_SIDE)
