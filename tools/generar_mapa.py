"""Genera el mapa de STF V5 a partir de un mapa de alturas (1 px = 1 m, 440x440 m).

El diseño (montañas, ríos, carreteras) se escribe en un espacio de 600 unidades y se escala a 440 m.
Los spots son mesetas cuadradas alineadas con la rejilla de construcción (5 m) a una altura de nivel (1 + 4k m).

Salidas (en docs/):
  mapa_v2.png       render del mapa con relieve, ríos, carreteras, spots y leyenda
  mapa_altura.png   mapa de alturas en 16 bits (0..65535 = -10..90 m), base del terreno del juego

Uso: python tools/generar_mapa.py
"""
import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(RAIZ, "docs")
N_DIS = 600                 # tamaño del espacio de diseño
N = 440                     # metros = píxeles del mapa de alturas real
K = N / N_DIS               # metros por unidad de diseño
ESC = 2                     # escala del render (px por unidad de diseño)
TILE, PISO, Y0 = 5.0, 4.0, 1.0   # rejilla de construcción
rng = np.random.default_rng(42)

YM, XM = np.mgrid[0:N, 0:N].astype(np.float64) + 0.5     # metros
Y, X = YM / K, XM / K                                     # unidades de diseño


def hd(x, y):
    """Altura en un punto dado en unidades de diseño."""
    return h[min(N - 1, int(y * K)), min(N - 1, int(x * K))]


# ---------------------------------------------------------------- ruido
def ruido_valor(celdas, semilla):
    r = np.random.default_rng(semilla)
    g = r.random((celdas + 2, celdas + 2))
    c = np.arange(N) / N * celdas
    i = np.floor(c).astype(int)
    f = c - i
    u = f * f * (3 - 2 * f)
    iy, ix = i[:, None], i[None, :]
    uy, ux = u[:, None], u[None, :]
    a = g[iy, ix] * (1 - ux) + g[iy, ix + 1] * ux
    b = g[iy + 1, ix] * (1 - ux) + g[iy + 1, ix + 1] * ux
    return a * (1 - uy) + b * uy


def fbm(celdas, octavas, semilla, persist=0.5):
    tot, amp, norm = np.zeros((N, N)), 1.0, 0.0
    for o in range(octavas):
        tot += amp * ruido_valor(celdas * 2 ** o, semilla + o * 101)
        norm += amp
        amp *= persist
    return tot / norm


def suavizar(pts, pasos=12, meandro=0.0, semilla=0):
    """Catmull-Rom con un poco de meandro aleatorio."""
    r = np.random.default_rng(semilla)
    p = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for k in range(1, len(p) - 2):
        p0, p1, p2, p3 = map(np.array, p[k - 1:k + 3])
        for s in range(pasos):
            t = s / pasos
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                       + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
            out.append(q)
    out.append(np.array(pts[-1], float))
    out = np.array(out, float)
    if meandro:
        d = np.gradient(out, axis=0)
        nrm = np.stack([-d[:, 1], d[:, 0]], 1)
        nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9
        w = np.cumsum(r.normal(0, 1, len(out)))
        w = np.convolve(w - np.linspace(w[0], w[-1], len(w)), np.ones(9) / 9, "same")
        w = w / (np.abs(w).max() + 1e-9) * meandro
        w[:3] = w[-3:] = 0
        out = out + nrm * w[:, None]
    return out


def dist_polilinea(pl):
    """Distancia de cada píxel a la polilínea y parámetro t (0..1) a lo largo de ella."""
    d = np.full((N, N), 1e9)
    t = np.zeros((N, N))
    seg = np.linalg.norm(np.diff(pl, axis=0), axis=1)
    acum = np.concatenate([[0], np.cumsum(seg)])
    total = acum[-1]
    for k in range(len(pl) - 1):
        ax, ay = pl[k]
        bx, by = pl[k + 1]
        vx, vy = bx - ax, by - ay
        L2 = vx * vx + vy * vy + 1e-9
        s = np.clip(((X - ax) * vx + (Y - ay) * vy) / L2, 0, 1)
        dk = np.hypot(X - (ax + s * vx), Y - (ay + s * vy))
        m = dk < d
        d[m] = dk[m]
        t[m] = (acum[k] + s[m] * seg[k]) / total
    return d, t


def gauss_polilinea(pl, w):
    d, _ = dist_polilinea(pl)
    return np.exp(-(d * d) / (2 * w * w))


def suave(a, b, x):
    x = np.clip((x - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)


# ---------------------------------------------------------------- isla
ang = np.arctan2(Y - 300, X - 300)
rad = np.hypot(X - 300, Y - 300)
borde = 292 + 10 * np.sin(3 * ang + 0.7) + 8 * np.sin(5 * ang + 2.1) + 6 * np.sin(9 * ang + 0.3)
F = 1 - rad / borde + 0.26 * (fbm(6, 6, 1) - 0.5)
# bahía del puerto (oeste) y una cala al este
F -= 0.22 * np.exp(-((X - 22) ** 2 + (Y - 165) ** 2) / (2 * 26 ** 2))
F -= 0.30 * np.exp(-((X - 590) ** 2 + (Y - 215) ** 2) / (2 * 30 ** 2))
F -= 0.25 * np.exp(-((X - 260) ** 2 + (Y - 600) ** 2) / (2 * 35 ** 2))
F += 0.10 * np.exp(-((X - 545) ** 2 + (Y - 545) ** 2) / (2 * 40 ** 2))   # península SE
F += 0.16 * np.exp(-((X - 495) ** 2 + (Y - 60) ** 2) / (2 * 75 ** 2))   # macizo de Altamira (NE)
F -= 0.45 * suave(34, 4, np.minimum(np.minimum(X, Y), np.minimum(N_DIS - X, N_DIS - Y)))   # mar en todo el borde del mapa

h = np.clip(F, 0, 1) ** 0.7 * 14 + (fbm(8, 5, 7) - 0.5) * 10 * suave(0, 0.15, F)
h = np.where(F > 0, h, F * 60)       # fondo marino

# ---------------------------------------------------------------- montañas
crestas = [  # (puntos, altura, anchura)
    ([(95, 85), (150, 66), (200, 80), (258, 70)], 58, 30),                 # Sierra Norte
    ([(385, 72), (440, 60), (505, 66), (548, 98), (562, 158)], 76, 30),     # Picos de Altamira
    ([(42, 375), (60, 450), (80, 520), (112, 566)], 50, 26),                # Sierra del Oeste
    ([(225, 395), (255, 420)], 34, 28),                                     # Cerro del Pino
    ([(445, 375), (470, 398)], 50, 20),                                     # Cerro Rojo (desierto)
    ([(120, 250), (135, 265)], 14, 28),                                     # loma de la granja
]
rid = 1 - np.abs(2 * fbm(14, 4, 21) - 1)
monte = np.zeros((N, N))      # altura aportada por las montañas
for k, (pts, H, w) in enumerate(crestas):
    g = gauss_polilinea(suavizar(pts, 10), w)
    monte += 0.8 * H * g * (0.55 + 0.45 * rid) * suave(0, 0.12, F)
# relieve de montaña: crestas afiladas y barrancos (ruido "ridged"), más marcados cuanto más alto
cresta = (1 - np.abs(2 * fbm(26, 4, 55) - 1)) ** 2
barranco = (1 - np.abs(2 * fbm(11, 3, 61) - 1)) ** 3
fuerza = suave(4, 30, monte)
monte = monte * (0.82 + 0.3 * cresta * fuerza) - 7 * barranco * fuerza
# estratos de roca: escalones de 3 m suavizados en las partes altas (cortados estilo acantilado)
paso = 3.0
t = monte / paso
esc_roca = (np.floor(t) + suave(0.55, 1.0, t - np.floor(t))) * paso
monte = monte + (esc_roca - monte) * 0.75 * suave(12, 24, monte)
h += np.maximum(monte, 0)
h += 13 * np.exp(-((X - 490) ** 2 + (Y - 112) ** 2) / (2 * 38 ** 2)) * suave(0, 0.12, F)   # colina de la hacienda

# ---------------------------------------------------------------- desierto
D = np.minimum(X - 345 - 0.6 * (360 - Y), (Y - 240) * 1.2) + 60 * (fbm(6, 4, 33) - 0.5)
desierto = suave(-12, 12, D)

# mesetas (cima plana y laderas abruptas)
meseta = np.zeros((N, N))
for cx, cy, r, alt in [(325, 500, 18, 20), (548, 522, 16, 18), (520, 248, 12, 14)]:
    aa = np.arctan2(Y - cy, X - cx)
    rr = np.hypot(X - cx, Y - cy) / (r * (1 + 0.25 * np.sin(3 * aa + cx) + 0.15 * np.sin(5 * aa + cy)))
    m = suave(1.25, 0.55, rr)
    esc = np.floor(m * alt / 4) * 4 + (m * alt % 4) ** 3 / 16      # laderas en escalones
    h += esc * (F > 0)
    meseta = np.maximum(meseta, suave(1.35, 0.9, rr))

# ---------------------------------------------------------------- ríos
# La superficie del agua baja de forma lineal y suave (≈1,5 %) desde el nacimiento hasta el mar.
# Se talla un valle por debajo de esa superficie y se garantiza orilla (nivel + 0,5 m) a ambos lados.
rios = [  # (nombre, puntos, ancho nacimiento, ancho desembocadura (diseño), meandro, nivel nacimiento, nivel final)
    ("Río Encina", [(330, 82), (298, 104), (258, 138), (244, 182), (236, 238), (226, 290), (180, 322), (140, 345),
                    (95, 348), (50, 336), (8, 330)], 4, 11, 14, 6.5, 0.0),
    ("Río Claro", [(415, 118), (410, 140), (428, 180), (400, 235), (414, 290), (414, 330), (405, 380), (402, 430),
                   (408, 470), (405, 525), (440, 560), (462, 612)], 4, 10, 12, 6.0, 0.0),
    ("Arroyo del Pino", [(205, 428), (180, 455), (150, 462), (128, 500), (160, 530), (170, 570), (188, 612)], 3, 6, 8, 4.5, 0.0),
]
agua = F <= 0
NIVEL_AGUA = np.full((N, N), -1000.0)
info_rios = []
CAUCES = []   # (distancia en m, semiancho en m, nivel) para rehacer las orillas al final


def tallar_cauce(dm, w2, nivel, pend, prof):
    """Valle con fondo bajo el nivel del agua y orillas garantizadas."""
    global h, agua, NIVEL_AGUA
    # laderas: suaves en llano, más empinadas cuanto más alto es el terreno (no se arrasan las montañas)
    pend = np.maximum(pend, (h - nivel) / 40.0)
    techo = nivel + 0.6 + np.maximum(0, dm - w2 - 1.5) * pend
    h = np.where(dm < 70, np.minimum(h, techo), h)
    lecho = nivel - 0.5 - prof * np.clip(1 - (dm / np.maximum(w2, 0.1)) ** 2, 0, 1)
    dentro_c = dm < w2
    h = np.where(dentro_c, np.minimum(h, lecho), h)
    orilla = (dm >= w2) & (dm < w2 + 4) & (F > 0)
    h = np.where(orilla, np.maximum(h, nivel + 0.5), h)
    agua |= dentro_c
    NIVEL_AGUA = np.where(dm < w2 + 0.8, np.maximum(NIVEL_AGUA, nivel), NIVEL_AGUA)
    CAUCES.append((dm, w2, nivel))


for nombre, pts, a0, a1, mea, n0, n1 in rios:
    pl = suavizar(pts, 14, mea, semilla=len(nombre))
    d, t = dist_polilinea(pl)
    dm = d * K
    w2 = (a0 + (a1 - a0) * t) * K / 2
    nivel = n0 + (n1 - n0) * t
    pend = 0.3 + 0.9 * desierto                      # en el desierto el valle es un cañón
    prof = np.where(desierto > 0.5, 1.6, 1.2)
    tallar_cauce(dm, w2, nivel, pend, prof)
    info_rios.append((nombre, pl))

# Lago Alto: nacimiento del Río Encina, al mismo nivel que el río
cx_, cy_, r_ = 332, 70, 17
aa = np.arctan2(Y - cy_, X - cx_)
rr = np.hypot(X - cx_, Y - cy_) / (r_ * (1 + 0.22 * np.sin(3 * aa + cx_) + 0.12 * np.sin(5 * aa + cy_)))
tallar_cauce(rr * r_ * K, r_ * K, 6.5, 0.35, 2.0)

# ---------------------------------------------------------------- spots
# Mesetas cuadradas: centro en la rejilla de 5 m, semilado ("mitad") en metros, suelo a una altura de nivel.
GRANDES = [("Puerto Salitre", 92, 158, 40, "puerto"), ("Villa Encina", 330, 172, 35, "villa"),
           ("Hacienda Altamira", 492, 116, 30, "hacienda"), ("Fundición Roja", 332, 360, 35, "fabrica"),
           ("Oasis Cobre", 480, 480, 35, "oasis")]
PEQUENOS = [("Antena del Cerro", 196, 76, 15, "antena"), ("Casas del Arroyo", 192, 258, 20, "casas"),
            ("Granja Molinos", 110, 288, 20, "granja"), ("Aserradero", 186, 490, 20, "aserradero"),
            ("Gasolinera Ruta 9", 505, 290, 15, "gasolinera"), ("Motel Espejismo", 540, 395, 20, "motel"),
            ("Mina Vieja", 372, 545, 15, "mina")]


def rej(v):
    return round(v / TILE) * TILE


cerca_spot = np.zeros((N, N))
dentro_grande = np.zeros((N, N), bool)
dentro_spot = np.zeros((N, N), bool)
SPOTS = []   # (nombre, tipo, cx m, cz m, mitad m, nivel m, grande)
for k, (nombre, x, y, mitad, tipo) in enumerate(GRANDES + PEQUENOS):
    cx, cz = rej(x * K), rej(y * K)
    dc = np.maximum(np.abs(XM - cx), np.abs(YM - cz))
    zona = (dc < mitad) & ~agua
    med = np.median(h[zona]) if zona.any() else 2.0
    nivel = max(Y0, Y0 + PISO * round((med - Y0) / PISO))
    if tipo == "puerto":
        nivel = Y0
    tierra_m = suave(0.0, 0.03 if tipo == "puerto" else 0.1, F)
    m = suave(mitad + 24, mitad + 1, dc) * tierra_m
    if tipo != "puerto":   # la meseta cubre siempre el cuadrado entero, aunque toque la costa
        cuadrado = dc < mitad + 3
        m = np.where(cuadrado, 1.0, m)
        agua &= ~cuadrado | (F > 0)
        F = np.where(cuadrado, np.maximum(F, 0.02), F)
    h = np.where(agua, h, h * (1 - m) + (nivel - 0.04) * m)
    if tipo != "puerto":
        # talud natural alrededor de la meseta donde el terreno cae (costa): nada de pilares cuadrados
        a_ = mitad + 3   # distancia al cuadrado con esquinas redondeadas, más ruido para una costa irregular
        dr = np.hypot(np.maximum(np.abs(XM - cx) - a_, 0), np.maximum(np.abs(YM - cz) - a_, 0)) + 14 * (fbm(14, 3, 90 + k) - 0.5)
        talud = nivel - 0.04 - np.maximum(dr, 0) * 0.75
        sube = (dc >= mitad + 3) & (talud > h) & (talud > -2)
        h = np.where(sube, talud, h)
        tierra_nueva = sube & (talud > 0.15)
        agua &= ~tierra_nueva
        F = np.where(tierra_nueva, np.maximum(F, 0.02), F)
    cerca_spot = np.maximum(cerca_spot, suave(mitad + 14, mitad, dc))
    mojado = int(((dc < mitad) & agua & (F > 0)).sum())
    if mojado and tipo != "oasis":
        print("AVISO: agua dentro de", nombre, mojado, "m2")
    dentro_spot |= dc < mitad + 0.5
    if k < len(GRANDES):
        dentro_grande |= dc < mitad + 0.5
    SPOTS.append((nombre, tipo, cx, cz, mitad, nivel, k < len(GRANDES)))
# estanque del Oasis: dentro de la meseta, 0,6 m por debajo de la plaza
for nombre, tipo, cx, cz, mi, nv, g in SPOTS:
    if tipo == "oasis":
        aa = np.arctan2(YM - cz, XM - cx)
        rr = np.hypot(XM - cx, YM - cz) / (7.5 * (1 + 0.18 * np.sin(3 * aa + 1) + 0.1 * np.sin(5 * aa + 2)))
        estanque = rr < 1
        h = np.where(estanque, np.minimum(h, nv - 1.2 - 1.3 * (1 - rr ** 2)), h)
        agua |= estanque
        NIVEL_AGUA = np.where(rr < 1.15, np.maximum(NIVEL_AGUA, nv - 0.6), NIVEL_AGUA)
# las mesetas de los spots pueden haber bajado alguna orilla: se rehacen (fuera de los spots)
for dm, w2, nivel in CAUCES:
    orilla = (dm >= w2) & (dm < w2 + 4) & (F > 0) & ~dentro_spot
    h = np.where(orilla, np.maximum(h, nivel + 0.5), h)

# ---------------------------------------------------------------- color
gy, gx = np.gradient(h)
pendiente = np.hypot(gx, gy)
luz = np.array([-1, -1, 1.6]); luz /= np.linalg.norm(luz)
nx, ny, nz = -gx * 2.6, -gy * 2.6, np.ones_like(h)
nn = np.sqrt(nx ** 2 + ny ** 2 + nz ** 2)
sombra = np.clip((nx * luz[0] + ny * luz[1] + nz * luz[2]) / nn, 0, 1)


def mezcla(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def col(hexa):
    return np.array([int(hexa[i:i + 2], 16) for i in (1, 3, 5)], float)


tex = fbm(60, 3, 5)
alt = np.clip(h / 60, 0, 1)
templado = mezcla(np.broadcast_to(col("#93bb68"), (N, N, 3)), np.broadcast_to(col("#6e9549"), (N, N, 3)), alt * 1.8)
templado = mezcla(templado, np.broadcast_to(col("#8a8678"), (N, N, 3)), suave(0.6, 1.1, pendiente) + suave(40, 58, h))
templado = mezcla(templado, np.broadcast_to(col("#c4c0b6"), (N, N, 3)), suave(55, 72, h))
arena = mezcla(np.broadcast_to(col("#e6cf98"), (N, N, 3)), np.broadcast_to(col("#d2ab72"), (N, N, 3)), alt * 2)
arena = mezcla(arena, np.broadcast_to(col("#b56e45"), (N, N, 3)), suave(0.45, 0.9, pendiente) + suave(16, 30, h) * 0.6)
c = mezcla(templado, arena, desierto)
c = mezcla(c, np.broadcast_to(col("#b4693f"), (N, N, 3)), meseta * 0.85)
# franja verde junto al agua en el desierto
verde_rio = np.zeros((N, N))
for _, pl in info_rios[1:2]:
    d, t = dist_polilinea(pl)
    verde_rio = suave(16, 6, d) * desierto
c = mezcla(c, np.broadcast_to(col("#7ea455"), (N, N, 3)), verde_rio * 0.8)
c = mezcla(c, np.broadcast_to(col("#7ea455"), (N, N, 3)), suave(24, 12, np.hypot(X - 480, Y - 480)) * 0.9)
# playa
c = mezcla(c, np.broadcast_to(col("#eadcb2"), (N, N, 3)), suave(2.2, 0.8, h) * (F > 0) * (1 - cerca_spot))
# bosque
bosque = (fbm(9, 4, 77) > 0.53) & (h > 2) & (h < 44) & (pendiente < 0.8) & (desierto < 0.4) & (cerca_spot < 0.2) & ~agua
bosque_f = np.array(Image.fromarray((bosque * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), float) / 255
copa = mezcla(np.broadcast_to(col("#3b6b2e"), (N, N, 3)), np.broadcast_to(col("#2c5424"), (N, N, 3)), fbm(120, 2, 9))
c = mezcla(c, copa, bosque_f * 0.45)
# suelo urbano
c = mezcla(c, mezcla(np.broadcast_to(col("#b9b3a5"), (N, N, 3)), np.broadcast_to(col("#d9c39a"), (N, N, 3)), desierto),
           cerca_spot * 0.55)
c *= (0.92 + 0.16 * tex)[..., None]
c *= (0.50 + 0.70 * sombra)[..., None]
# curvas de nivel cada 5 m
cn = np.floor(h / 5)
lineas = (np.abs(np.diff(cn, axis=0, prepend=cn[:1])) + np.abs(np.diff(cn, axis=1, prepend=cn[:, :1]))) > 0
c = np.where((lineas & (F > 0) & ~agua)[..., None], c * 0.86, c)
# agua
dist_costa = np.array(Image.fromarray(((F > 0) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(14)), float) / 255
mar = mezcla(np.broadcast_to(col("#2c6a96"), (N, N, 3)), np.broadcast_to(col("#7cc8d4"), (N, N, 3)), dist_costa * 2.2)
mar *= (0.96 + 0.08 * fbm(40, 2, 3))[..., None]
c = np.where((F <= 0)[..., None], mar, c)
c = np.where((agua & (F > 0))[..., None], col("#4b93c0") * (0.95 + 0.1 * tex)[..., None], c)
c = np.where((F > 0)[..., None] & (np.abs(F) < 0.004)[..., None], col("#f1e6c4"), c)

img = Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).resize((N_DIS * ESC, N_DIS * ESC), Image.LANCZOS)
dib = ImageDraw.Draw(img, "RGBA")


def P(x, y):
    return (x * ESC, y * ESC)


# ---------------------------------------------------------------- árboles
ar = np.random.default_rng(11)
ys, xs = np.nonzero(bosque)
sel = ar.random(len(xs)) < 0.16
sueltos_y, sueltos_x = np.nonzero((~bosque) & (h > 2) & (h < 40) & (desierto < 0.3) & (cerca_spot < 0.1) & ~agua & (pendiente < 0.7))
sel2 = ar.random(len(sueltos_x)) < 0.006
arboles = list(zip(xs[sel], ys[sel])) + list(zip(sueltos_x[sel2], sueltos_y[sel2]))
ar.shuffle(arboles)
for x, y in sorted(arboles, key=lambda p: p[1]):
    r_ = ar.uniform(1.8, 3.2) * ESC
    px, py = (x + ar.uniform(0, 1)) / K * ESC, (y + ar.uniform(0, 1)) / K * ESC
    k = 0.75 + 0.5 * sombra[y, x]
    base_c = np.array(ar.choice([[52, 96, 40], [44, 84, 36], [62, 108, 46], [70, 98, 44]])) * k
    dib.ellipse([px - r_ + 2, py - r_ + 3, px + r_ + 2, py + r_ + 3], fill=(0, 0, 0, 60))
    dib.ellipse([px - r_, py - r_, px + r_, py + r_], fill=tuple(np.clip(base_c, 0, 255).astype(int)) + (255,))
    dib.ellipse([px - r_ * 0.5, py - r_ * 0.6, px + r_ * 0.1, py], fill=tuple(np.clip(base_c * 1.25, 0, 255).astype(int)) + (200,))
# matorrales del desierto
ys, xs = np.nonzero((desierto > 0.7) & ~agua & (cerca_spot < 0.2) & (F > 0.02))
sel = ar.random(len(xs)) < 0.004
for x, y in zip(xs[sel], ys[sel]):
    dib.ellipse([x / K * ESC - 2, y / K * ESC - 2, x / K * ESC + 2, y / K * ESC + 2], fill=(110, 120, 60, 230))

# ---------------------------------------------------------------- carreteras
carreteras = [
    ([(92, 158), (150, 175), (215, 168), (275, 176), (330, 172)], 1),
    ([(330, 172), (385, 158), (440, 128), (492, 116)], 1),
    ([(330, 172), (322, 235), (338, 300), (332, 360)], 1),
    ([(332, 360), (380, 400), (420, 440), (480, 480)], 1),
    ([(332, 360), (280, 330), (205, 305), (110, 288), (100, 205), (92, 158)], 1),
    ([(332, 360), (410, 320), (505, 290), (530, 345), (540, 395), (505, 450), (480, 480)], 1),
    ([(480, 480), (425, 520), (372, 545)], 0),
    ([(110, 288), (118, 340), (150, 425), (186, 490)], 0),
    ([(330, 172), (280, 120), (235, 100), (196, 76)], 0),
    ([(192, 258), (205, 305)], 0),
]
CENTROS = {(x, y): sp for (n, x, y, mi, t), sp in zip(GRANDES, SPOTS)}
ENTRADAS = {sp[0]: set() for sp in SPOTS}


def encajar(pts):
    """Si un extremo es un spot grande, la carretera termina perpendicular en el centro de uno de sus lados."""
    pts = list(pts)
    for fin in (0, -1):
        sp = CENTROS.get(tuple(pts[fin]))
        if not sp:
            continue
        cx, cz, mi = sp[2] / K, sp[3] / K, sp[4] / K
        vx, vz = pts[1 if fin == 0 else -2][0] - cx, pts[1 if fin == 0 else -2][1] - cz
        if abs(vx) > abs(vz):
            lado, d = ("E", (1, 0)) if vx > 0 else ("O", (-1, 0))
        else:
            lado, d = ("S", (0, 1)) if vz > 0 else ("N", (0, -1))
        ENTRADAS[sp[0]].add(lado)
        borde = (cx + d[0] * mi, cz + d[1] * mi)
        fuera = (cx + d[0] * (mi + 14), cz + d[1] * (mi + 14))
        resto = pts[1:] if fin == 0 else pts[:-1][::-1]
        # se quitan los puntos que quedarían por detrás de la entrada (evita bucles)
        while len(resto) > 1 and max(abs(resto[0][0] - cx), abs(resto[0][1] - cz)) < mi + 22:
            resto = resto[1:]
        pts = [borde, fuera] + resto
        if fin == -1:
            pts = pts[::-1]
    return pts


carreteras = [(encajar(pts), a) for pts, a in carreteras]
for pts, asfalto in carreteras:
    pl = [P(*p) for p in suavizar(pts, 10)]
    if asfalto:
        dib.line(pl, fill=(70, 66, 60, 255), width=11, joint="curve")
        dib.line(pl, fill=(150, 145, 136, 255), width=7, joint="curve")
    else:
        dib.line(pl, fill=(120, 96, 66, 230), width=6, joint="curve")
        dib.line(pl, fill=(184, 156, 112, 230), width=3, joint="curve")

# ---------------------------------------------------------------- spots (zona edificable)
for nombre, tipo, cx, cz, mi, nivel, grande in SPOTS:
    x0, y0_, x1, y1 = (cx - mi) / K, (cz - mi) / K, (cx + mi) / K, (cz + mi) / K
    dib.rectangle([P(x0, y0_), P(x1, y1)], fill=(200, 190, 170, 120) if grande else (200, 190, 170, 90),
                  outline=(60, 50, 40, 230), width=2)
    paso = TILE / K
    if grande:
        for gx_ in np.arange(x0, x1 + 0.01, paso * 2):
            dib.line([P(gx_, y0_), P(gx_, y1)], fill=(60, 50, 40, 40), width=1)
        for gy_ in np.arange(y0_, y1 + 0.01, paso * 2):
            dib.line([P(x0, gy_), P(x1, gy_)], fill=(60, 50, 40, 40), width=1)

# ---------------------------------------------------------------- lienzo final
M_IZQ, M_SUP = 60, 140
W, H = M_IZQ + N_DIS * ESC + 420, M_SUP + N_DIS * ESC + 60
lienzo = Image.new("RGB", (W, H), (243, 241, 236))
lienzo.paste(img, (M_IZQ, M_SUP))
d2 = ImageDraw.Draw(lienzo, "RGBA")
FUENTES = "C:/Windows/Fonts/"


def fuente(nombre, t):
    try:
        return ImageFont.truetype(FUENTES + nombre, t)
    except OSError:
        return ImageFont.load_default()


fB, fR, fI, fT = fuente("segoeuib.ttf", 25), fuente("segoeui.ttf", 19), fuente("segoeuii.ttf", 19), fuente("segoeuib.ttf", 40)
fP = fuente("segoeuib.ttf", 18)


def Q(x, y):
    return (M_IZQ + x * ESC, M_SUP + y * ESC)


G = 100 / K   # cuadrícula de 100 m en unidades de diseño
for i in range(5):
    d2.line([Q(i * G, 0), Q(i * G, N_DIS)], fill=(0, 0, 0, 40), width=1)
    d2.line([Q(0, i * G), Q(N_DIS, i * G)], fill=(0, 0, 0, 40), width=1)
for i in range(5):
    d2.text(Q(i * G + G / 2, -6), "ABCDE"[i], font=fR, fill=(90, 90, 90), anchor="ms")
    d2.text((M_IZQ - 18, Q(0, i * G + G / 2)[1]), str(i + 1), font=fR, fill=(90, 90, 90), anchor="mm")


def etiqueta(x, y, texto, f, color=(255, 255, 255), borde=(25, 25, 25)):
    d2.text(Q(x, y), texto, font=f, fill=color, anchor="mm", stroke_width=3, stroke_fill=borde)


for nombre, tipo, cx, cz, mi, nivel, grande in SPOTS:
    if grande:
        etiqueta(cx / K, (cz - mi) / K - 10, nombre, fB)
    else:
        dy = -(mi / K + 9) if nombre in ("Motel Espejismo", "Antena del Cerro") else mi / K + 10
        etiqueta(cx / K, cz / K + dy, nombre, fP)
for texto, x, y in [("Sierra Norte", 120, 58), ("Picos de Altamira", 475, 36), ("Sierra del Oeste", 52, 470),
                    ("Cerro del Pino", 250, 440), ("Cerro Rojo", 458, 360), ("Lago Alto", 360, 92)]:
    etiqueta(x, y, texto, fI, (255, 250, 235), (80, 60, 40))
for texto, x, y in [("Río Encina", 150, 300), ("Río Claro", 452, 222), ("Arroyo del Pino", 120, 540)]:
    etiqueta(x, y, texto, fI, (220, 240, 255), (30, 70, 110))

# ruta de autobús de ejemplo
for k in range(0, 610, 24):
    a0, a1 = k, min(k + 14, 610)
    d2.line([Q(a0 - 5, 60 + a0 * 480 / 610), Q(a1 - 5, 60 + a1 * 480 / 610)], fill=(30, 90, 200, 230), width=5)

# título
d2.text((M_IZQ, 22), f"STF V5 · Mapa · {N} × {N} m", font=fT, fill=(34, 34, 34))
d2.text((M_IZQ, 72), "Isla para 16 jugadores · norte arriba · cuadrícula de 100 m · curvas de nivel cada 5 m · spots sobre rejilla de 5 m",
        font=fR, fill=(100, 100, 100))
# escala
x0, y0 = M_IZQ, M_SUP + N_DIS * ESC + 30
E100 = 100 / K * ESC
d2.rectangle([x0, y0, x0 + E100, y0 + 8], fill=(30, 30, 30))
d2.rectangle([x0 + E100 / 2, y0, x0 + E100, y0 + 8], fill=(255, 255, 255), outline=(30, 30, 30))
d2.text((x0, y0 - 4), "0", font=fR, fill=(30, 30, 30), anchor="ls")
d2.text((x0 + E100, y0 - 4), "100 m", font=fR, fill=(30, 30, 30), anchor="ms")

# leyenda
lx, ly = M_IZQ + N_DIS * ESC + 40, M_SUP + 10
d2.text((lx, ly), "Leyenda", font=fB, fill=(30, 30, 30))
items = [((147, 187, 104), "Llanura templada"), ((59, 107, 46), "Bosque"), ((138, 134, 120), "Montaña / roca"),
         ((230, 207, 152), "Desierto"), ((181, 110, 69), "Mesetas y cañón"), ((75, 147, 192), "Ríos y lagos"),
         ((150, 145, 136), "Carretera"), ((184, 156, 112), "Camino de tierra"), ((30, 90, 190), "Autobús (ejemplo)"), ((200, 190, 170), "Spot (zona edificable)")]
for k, (cc, t) in enumerate(items):
    yy = ly + 46 + k * 34
    d2.rectangle([lx, yy, lx + 24, yy + 24], fill=cc)
    d2.text((lx + 36, yy + 12), t, font=fR, fill=(40, 40, 40), anchor="lm")
yy = ly + 46 + len(items) * 34 + 30
d2.text((lx, yy), "Relieve", font=fB, fill=(30, 30, 30))
for k, t in enumerate([f"Punto más alto: {h.max():.0f} m (Picos de Altamira)", "Sierra Norte, Sierra del Oeste,",
                       "Cerro del Pino y Cerro Rojo", "3 ríos + Lago Alto + estanque del oasis",
                       "Río Claro cruza el desierto en cañón"]):
    d2.text((lx, yy + 40 + k * 28), t, font=fR, fill=(60, 60, 60))
yy += 40 + 5 * 28 + 30
d2.text((lx, yy), "Para hacerse una idea", font=fB, fill=(30, 30, 30))
for k, t in enumerate([f"Isla de unos {int(551 * K)} × {int(551 * K)} m", "Cruzar la isla corriendo: ~1 min",
                       "Spot grande a spot grande: 110–180 m", "Rejilla de construcción: 5 × 5 × 4 m"]):
    d2.text((lx, yy + 40 + k * 28), t, font=fR, fill=(60, 60, 60))

os.makedirs(DOCS, exist_ok=True)
lienzo.save(os.path.join(DOCS, "mapa_v2.png"))
alt16 = np.clip((h + 10) / 100 * 65535, 0, 65535).astype(np.uint16)
Image.fromarray(alt16).save(os.path.join(DOCS, "mapa_altura.png"))
print("altura min/max", round(h.min(), 1), round(h.max(), 1))


# ================================================================ EXPORTACIÓN PARA EL JUEGO
# Salida en public/mapa/: terreno.bin, agua.bin (Float32 NxN, fila = z, columna = x, muestra i en i+0.5 m),
# capas.bin (Uint8 NxNx8 pesos de textura) y mapa.json (spots, carreteras, ríos, vegetación).
import json

SAL = os.path.join(RAIZ, "public", "mapa")
os.makedirs(SAL, exist_ok=True)


def desenfoque(a, r):
    """Desenfoque de caja separable (radio r) para arrays float."""
    k = 2 * r + 1
    out = a.copy()
    for eje in (0, 1):
        p = np.pad(out, [(r, r) if e == eje else (0, 0) for e in (0, 1)], mode="edge")
        c = np.cumsum(p, axis=eje, dtype=np.float64)
        c = np.insert(c, 0, 0, axis=eje)
        if eje == 0:
            out = (c[k:] - c[:-k]) / k
        else:
            out = (c[:, k:] - c[:, :-k]) / k
    return out


hj = h.copy()
tierra = (F > 0) & ~agua
hj = np.where(tierra, np.maximum(hj, 0.6), hj)

# carreteras rasterizadas a 1 m
def mascara_carreteras(ancho_asf, ancho_tierra):
    ma = Image.new("L", (N, N), 0)
    mt = Image.new("L", (N, N), 0)
    da, dt = ImageDraw.Draw(ma), ImageDraw.Draw(mt)
    for pts, asfalto in carreteras:
        pl = [(p[0] * K, p[1] * K) for p in suavizar(pts, 10)]
        (da if asfalto else dt).line(pl, fill=255, width=ancho_asf if asfalto else ancho_tierra, joint="curve")
    return np.array(ma, float) / 255, np.array(mt, float) / 255


asf, tie = mascara_carreteras(7, 4)
asf = desenfoque(asf, 1) * ~dentro_grande     # dentro de los spots grandes las calles son piezas
tie = desenfoque(tie, 1) * ~dentro_grande
via = np.clip(asf + tie, 0, 1)
via_ancha = np.clip(desenfoque((via > 0.05).astype(float), 4) * 3, 0, 1)
# las carreteras suavizan el terreno por donde pasan (salvo junto a los ríos y dentro de los spots)
cerca_rio = desenfoque((NIVEL_AGUA > -999).astype(float), 6) > 0.01
suav = desenfoque(hj, 5)
hj = np.where(tierra & ~dentro_spot & ~cerca_rio, hj * (1 - via_ancha) + suav * via_ancha, hj)
# mesetas exactas de los spots (nada de edificios flotando ni enterrados)
for nombre_, tipo_, cx_, cz_, mi_, nv_, g_ in SPOTS:
    dc_ = np.maximum(np.abs(XM - cx_), np.abs(YM - cz_))
    hj = np.where((dc_ < mi_ + 0.5) & ~agua & ((F > 0.0) | (tipo_ != "puerto")), nv_ - 0.04, hj)

# agua: nivel de la superficie de ríos y lagos (el mar va aparte, a 0 m)
nivel = np.where(F > 0, NIVEL_AGUA, -1000.0)
for _ in range(4):  # extender el nivel bajo las orillas para que no queden huecos
    vec = np.max(np.stack([np.roll(nivel, s, a) for a in (0, 1) for s in (-1, 1)]), axis=0)
    nivel = np.where(nivel < -999, vec, nivel)

# capas de textura: 0 hierba, 1 suelo de bosque, 2 roca, 3 arena, 4 roca roja, 5 asfalto, 6 tierra, 7 playa
gy2, gx2 = np.gradient(hj)
pend2 = np.hypot(gx2, gy2)
w = np.zeros((N, N, 8))
w[..., 0] = 1 - desierto
w[..., 3] = desierto


def capa(i, a):
    global w
    a = np.clip(a, 0, 1)[..., None]
    uno = np.zeros(8); uno[i] = 1
    w = w * (1 - a) + uno * a


capa(1, bosque_f * 0.9)
capa(2, (suave(0.55, 1.0, pend2) + suave(40, 58, hj)) * (1 - desierto))
capa(4, (suave(0.45, 0.9, pend2) + meseta) * desierto)
capa(7, suave(2.0, 0.9, hj) * (F > 0))
capa(6, cerca_spot * 0.45 * (1 - desierto))
capa(6, tie)
capa(5, asf)
w /= w.sum(axis=2, keepdims=True) + 1e-6
capas = np.clip(w * 255 + 0.5, 0, 255).astype(np.uint8)

hj.astype(np.float32).tofile(os.path.join(SAL, "terreno.bin"))
nivel.astype(np.float32).tofile(os.path.join(SAL, "agua.bin"))
capas.tofile(os.path.join(SAL, "capas.bin"))

# vegetación: muestreo por celdas con desplazamiento aleatorio (separación mínima natural)
vr = np.random.default_rng(2024)
libre = (~agua) & (F > 0.01) & (via_ancha < 0.05) & (cerca_spot < 0.08)


def muestrear(celda, prob_fn):
    out = []
    for cy in range(0, N, celda):
        for cx in range(0, N, celda):
            x = min(cx + vr.uniform(0, celda), N - 0.01)
            y = min(cy + vr.uniform(0, celda), N - 0.01)
            ix, iy = int(x), int(y)
            if not libre[iy, ix]:
                continue
            if vr.random() < prob_fn(ix, iy):
                out.append((round(x, 2), round(y, 2)))
    return out


arboles = []
for x, y in muestrear(4, lambda ix, iy: 0.85 * bosque_f[iy, ix] + 0.03 * (1 - desierto[iy, ix]) * (pendiente[iy, ix] < 0.7)):
    ix, iy = int(x), int(y)
    if desierto[iy, ix] > 0.5:
        continue
    pino = hj[iy, ix] > 22 or vr.random() < 0.3
    arboles.append([x, y, 0 if pino else 1, round(vr.uniform(0.8, 1.25), 2)])
# palmeras de la orilla del río en el desierto (las del oasis las pone el pueblo)
for x, y in muestrear(5, lambda ix, iy: 0.35 * verde_rio[iy, ix]):
    arboles.append([x, y, 2, round(vr.uniform(0.8, 1.15), 2)])
cactus = [[x, y, round(vr.uniform(0.7, 1.3), 2)] for x, y in muestrear(9, lambda ix, iy: 0.16 * desierto[iy, ix] * (meseta[iy, ix] < 0.3))]
arbustos = [[x, y, int(desierto[int(y), int(x)] > 0.5), round(vr.uniform(0.6, 1.4), 2)]
            for x, y in muestrear(6, lambda ix, iy: 0.12 + 0.1 * desierto[iy, ix])]
rocas = [[x, y, int(desierto[int(y), int(x)] > 0.5), round(vr.uniform(0.6, 2.2), 2), round(vr.uniform(0, 6.28), 2)]
         for x, y in muestrear(7, lambda ix, iy: 0.04 + 0.35 * suave(0.4, 0.9, pend2[iy, ix]))]

# peñascos grandes en las laderas empinadas de las montañas
penas = [[x, y, int(desierto[int(y), int(x)] > 0.5), round(vr.uniform(2.2, 4.5), 2), round(vr.uniform(0, 6.28), 2)]
         for x, y in muestrear(9, lambda ix, iy: 0.55 * suave(0.6, 1.2, pendiente[iy, ix]) * suave(6, 16, hj[iy, ix]))]

datos = {
    "tamano": N,
    "rejilla": {"tile": TILE, "piso": PISO, "y0": Y0},
    "spots": [{"nombre": n, "tipo": t, "x": cx, "z": cz, "mitad": mi, "nivel": nv, "grande": g,
               "entradas": sorted(ENTRADAS[n]) if g else []} for n, t, cx, cz, mi, nv, g in SPOTS],
    "carreteras": [{"asfalto": bool(a), "puntos": [[round(p[0] * K, 2), round(p[1] * K, 2)] for p in suavizar(pts, 10)]}
                   for pts, a in carreteras],
    "rios": [{"nombre": n, "puntos": [[round(p[0] * K, 2), round(p[1] * K, 2)] for p in pl]} for n, pl in info_rios],
    "arboles": arboles, "cactus": cactus, "arbustos": arbustos, "rocas": rocas, "penas": penas,
}
with open(os.path.join(SAL, "mapa.json"), "w", encoding="utf-8") as f:
    json.dump(datos, f, ensure_ascii=False, separators=(",", ":"))
print("exportado: árboles", len(arboles), "cactus", len(cactus), "arbustos", len(arbustos), "rocas", len(rocas), "peñascos", len(penas))
