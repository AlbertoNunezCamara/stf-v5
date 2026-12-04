"""Quita el fondo de las imágenes de objetos (public/img/objetos/*.jpg) y guarda recortes PNG con
transparencia en public/img/objetos/recorte/, más recorte.json con el ángulo del eje largo de cada objeto
(para colocarlo en la mano) y su tamaño. Las .webp ya traen transparencia: solo se recortan.
Uso: python tools/recortar_objetos.py
"""
import json, math, pathlib
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

RAIZ = pathlib.Path(__file__).resolve().parent.parent / "public" / "img" / "objetos"
SALIDA = RAIZ / "recorte"
SALIDA.mkdir(exist_ok=True)
PASO = 9.0      # diferencia máxima entre píxeles vecinos del fondo (el fondo es un degradado suave)


def fondo(rgb: np.ndarray) -> np.ndarray:
    """Crece desde los bordes mientras el color cambia poco de un píxel al vecino."""
    h, w, _ = rgb.shape
    a = rgb.astype(np.float32)
    vis = np.zeros((h, w), bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            vis[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            vis[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        c = a[y, x]
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not vis[ny, nx]:
                if np.abs(a[ny, nx] - c).max() < PASO:
                    vis[ny, nx] = True; q.append((ny, nx))
    return vis


info = {}
for f in sorted(RAIZ.iterdir()):
    if f.suffix not in (".jpg", ".webp"):
        continue
    im = Image.open(f).convert("RGBA")
    rgba = np.array(im)
    if f.suffix == ".jpg":
        bg = fondo(rgba[..., :3])
        obj = ~bg
        # apertura (quita motas sueltas del borde); los huecos interiores ya quedan dentro (el fondo sale de los bordes)
        m = Image.fromarray((obj * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
        obj = np.array(m) > 128
        alfa = Image.fromarray((obj * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
        rgba[..., 3] = np.array(alfa)
    m = rgba[..., 3] > 128
    ys, xs = np.nonzero(m)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    rec = Image.fromarray(rgba[y0:y1, x0:x1])
    esc = 384 / max(rec.size)
    if esc < 1:
        rec = rec.resize((round(rec.size[0] * esc), round(rec.size[1] * esc)), Image.LANCZOS)
    nombre = f.stem
    rec.save(SALIDA / (nombre + ".png"), optimize=True)
    # eje largo (PCA) en coordenadas de imagen: x a la derecha, y hacia arriba
    cx, cy = xs.mean(), ys.mean()
    cov = np.cov(np.vstack([xs - cx, -(ys - cy)]))
    val, vec = np.linalg.eigh(cov)
    v = vec[:, 1]
    ang = math.atan2(v[1], v[0])
    info[nombre] = {"ancho": rec.size[0], "alto": rec.size[1], "angulo": round(ang, 4),
                    "largo": round(float(math.sqrt(val[1]) * 4 / max(x1 - x0, y1 - y0)), 3)}
    print(nombre, rec.size, round(math.degrees(ang), 1))

(SALIDA / "recorte.json").write_text(json.dumps(info, indent=1), encoding="utf-8")
