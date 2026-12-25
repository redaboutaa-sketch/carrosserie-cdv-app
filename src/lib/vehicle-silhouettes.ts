/**
 * Silhouettes des véhicules sous cinq angles, dessinées une seule fois et rendues à l’identique à l’écran (SVG) et dans le PDF.
 * Les tracés n’utilisent que M, L, C et Z en coordonnées absolues, seules commandes communes aux deux rendus.
 */
export const bodyTypes = ["citadine", "berline", "suv", "break", "utilitaire", "coupe"] as const;
export type BodyType = (typeof bodyTypes)[number];
export const bodyLabels: Record<BodyType, string> = {
  citadine: "Citadine",
  berline: "Berline",
  suv: "SUV",
  break: "Break",
  utilitaire: "Utilitaire",
  coupe: "Coupé",
};
export const views = ["avant", "arriere", "dessus", "gauche", "droit"] as const;
export type View = (typeof views)[number];
export const viewLabels: Record<View, string> = {
  avant: "Avant",
  arriere: "Arrière",
  dessus: "Dessus",
  gauche: "Côté gauche",
  droit: "Côté droit",
};
export const viewSize: Record<View, readonly [number, number]> = {
  avant: [200, 170],
  arriere: [200, 170],
  dessus: [400, 190],
  gauche: [400, 170],
  droit: [400, 170],
};

export type Tone =
  | "body"
  | "panel"
  | "glass"
  | "dark"
  | "tyre"
  | "rim"
  | "lamp"
  | "red"
  | "plate"
  | "shadow"
  | "none";
/** Teintes unies du PDF ; l’écran y ajoute des dégradés. */
export const toneColors: Record<Exclude<Tone, "none">, readonly [number, number, number]> = {
  body: [226, 231, 237],
  panel: [205, 212, 220],
  glass: [62, 78, 97],
  dark: [44, 52, 63],
  tyre: [32, 37, 44],
  rim: [186, 194, 203],
  lamp: [246, 249, 252],
  red: [190, 45, 45],
  plate: [255, 255, 255],
  shadow: [214, 219, 225],
};
export type Shape = { d: string; tone: Tone; stroke?: number };

const n = (v: number) => Math.round(v * 100) / 100;
const K = 0.5523;
function ellipse(cx: number, cy: number, rx: number, ry = rx) {
  const [a, b] = [rx * K, ry * K];
  return `M${n(cx - rx)} ${n(cy)}C${n(cx - rx)} ${n(cy - b)} ${n(cx - a)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)}C${n(cx + a)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - b)} ${n(cx + rx)} ${n(cy)}C${n(cx + rx)} ${n(cy + b)} ${n(cx + a)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)}C${n(cx - a)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + b)} ${n(cx - rx)} ${n(cy)}Z`;
}
function box(x: number, y: number, w: number, h: number, r: number) {
  const k = r * (1 - K);
  return `M${n(x + r)} ${n(y)}L${n(x + w - r)} ${n(y)}C${n(x + w - k)} ${n(y)} ${n(x + w)} ${n(y + k)} ${n(x + w)} ${n(y + r)}L${n(x + w)} ${n(y + h - r)}C${n(x + w)} ${n(y + h - k)} ${n(x + w - k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)}L${n(x + r)} ${n(y + h)}C${n(x + k)} ${n(y + h)} ${n(x)} ${n(y + h - k)} ${n(x)} ${n(y + h - r)}L${n(x)} ${n(y + r)}C${n(x)} ${n(y + k)} ${n(x + k)} ${n(y)} ${n(x + r)} ${n(y)}Z`;
}
/** Symétrie horizontale d’un tracé dans une vue de largeur `width`. */
export function mirror(d: string, width: number) {
  let i = 0;
  return d.replace(/-?\d+(?:\.\d+)?/g, (v) => (i++ % 2 === 0 ? String(n(width - Number(v))) : v));
}

type Spec = {
  /** Vue de côté, avant du véhicule à gauche. */
  outline: string;
  windows: string[];
  wheels: [number, number];
  radius: number;
  /** Lignes de portes et de panneaux. */
  seams: string[];
  handles: [number, number][];
  headlamp: string;
  tail: string;
  mirrorAt: [number, number];
  /** Vues avant, arrière et dessus. */
  width: number;
  roofWidth: number;
  roofY: number;
  beltY: number;
  hoodY: number;
  /** Vue de dessus : bas du pare-brise, début et fin du toit, bas de la lunette. */
  top: [number, number, number, number];
  van?: boolean;
};

/** Bas de caisse avec passages de roue, parcouru de l’arrière vers l’avant. */
function sill(back: number, front: number, wheels: [number, number], r: number, y = 138) {
  const a = r + 4.5;
  const arch = (cx: number) =>
    `L${n(cx + a)} ${y}C${n(cx + a)} ${n(y - a * 1.12)} ${n(cx - a)} ${n(y - a * 1.12)} ${n(cx - a)} ${y}`;
  return `L${back} ${y}${arch(wheels[1])}${arch(wheels[0])}L${front} ${y}`;
}

const specs: Record<BodyType, Spec> = {
  citadine: {
    outline: `M48 134C43 128 42 118 44 108C46 98 54 91 68 87C86 82 104 79 122 77C138 62 152 49 168 42C196 35 246 34 288 39C308 43 322 58 332 76C342 82 348 90 349 102C351 114 350 126 346 133${sill(340, 54, [95, 302], 25)}Z`,
    windows: [
      "M131 76C145 63 157 53 170 48C184 45 200 44 213 44L215 77C186 78 158 78 131 76Z",
      "M221 44C244 43 266 44 283 47C295 52 305 63 311 75C284 78 250 78 223 77Z",
    ],
    wheels: [95, 302],
    radius: 25,
    seams: [
      "M126 79C124 98 125 118 131 134L219 134C222 116 221 96 218 79",
      "M219 79C222 96 222 116 219 134L268 134C272 118 284 108 300 104C308 96 311 86 312 78",
    ],
    handles: [
      [202, 90],
      [286, 90],
    ],
    headlamp: "M48 103C55 95 67 90 82 88C82 95 72 101 60 104C54 105 50 105 48 103Z",
    tail: "M334 79C342 85 346 93 347 104C341 104 336 100 334 92Z",
    mirrorAt: [136, 76],
    width: 146,
    roofWidth: 100,
    roofY: 34,
    beltY: 76,
    hoodY: 86,
    top: [122, 170, 288, 330],
  },
  berline: {
    outline: `M16 134C11 128 10 118 12 109C15 99 24 93 40 90C66 85 92 82 116 80C138 66 156 53 178 46C204 40 236 40 256 45C280 52 300 66 318 79C340 79 362 81 378 85C386 90 389 100 389 112C389 122 388 129 384 133${sill(378, 22, [72, 322], 25)}Z`,
    windows: [
      "M130 79C148 67 164 57 182 51C194 48 206 47 216 47L218 80C188 81 158 81 130 79Z",
      "M224 47C236 47 246 48 254 51C272 57 288 68 300 79C276 81 250 81 226 80Z",
    ],
    wheels: [72, 322],
    radius: 25,
    seams: [
      "M120 82C114 98 113 118 117 134L221 134C224 116 223 98 221 82",
      "M222 82C225 98 225 116 222 134L284 134C286 120 294 110 306 104C308 96 306 88 303 82",
      "M318 80C334 81 354 83 378 88",
    ],
    handles: [
      [202, 92],
      [284, 92],
    ],
    headlamp: "M17 105C26 97 42 93 60 91C60 98 48 104 32 107C24 108 19 108 17 105Z",
    tail: "M362 84C374 85 382 88 386 95C387 99 387 102 386 104C376 103 366 97 362 84Z",
    mirrorAt: [132, 80],
    width: 148,
    roofWidth: 98,
    roofY: 40,
    beltY: 80,
    hoodY: 89,
    top: [116, 178, 256, 316],
  },
  suv: {
    outline: `M26 130C20 122 19 108 22 96C26 84 36 78 54 75C76 71 98 68 116 67C132 51 146 38 164 30C200 22 280 22 326 27C344 32 354 48 360 68C370 74 375 84 376 98C377 112 376 122 371 129${sill(364, 34, [82, 314], 29, 134)}Z`,
    windows: [
      "M128 66C140 53 152 42 166 37C182 33 198 32 212 32L214 67C184 68 156 68 128 66Z",
      "M220 32C240 31 260 31 276 32L282 67L222 67Z",
      "M283 32C298 33 312 34 322 37C332 43 338 54 342 66C324 68 306 68 289 67Z",
    ],
    wheels: [82, 314],
    radius: 29,
    seams: [
      "M120 69C114 88 114 112 120 130L217 130C220 110 219 88 217 69",
      "M218 69C221 88 221 110 218 130L274 130C277 114 284 104 294 98C294 86 290 76 286 69",
    ],
    handles: [
      [200, 82],
      [268, 82],
    ],
    headlamp: "M25 93C34 84 50 79 68 77C68 85 56 91 40 95C33 96 27 96 25 93Z",
    tail: "M348 70C360 71 369 78 372 88C373 93 373 97 373 100C364 98 354 90 348 70Z",
    mirrorAt: [134, 66],
    width: 156,
    roofWidth: 112,
    roofY: 22,
    beltY: 66,
    hoodY: 74,
    top: [116, 168, 326, 356],
  },
  break: {
    outline: `M16 134C11 128 10 118 12 109C15 99 24 93 40 90C66 85 90 82 112 80C132 65 150 51 172 44C214 37 292 37 338 43C354 48 364 64 372 80C382 86 387 98 388 110C389 122 388 129 384 133${sill(378, 22, [72, 318], 25)}Z`,
    windows: [
      "M126 79C144 66 158 55 176 49C190 46 202 45 212 45L214 80C184 81 154 81 126 79Z",
      "M220 45C240 44 258 44 274 45L282 80L222 80Z",
      "M281 45C302 45 320 46 334 49C346 55 354 68 358 79C336 81 312 81 290 80Z",
    ],
    wheels: [72, 318],
    radius: 25,
    seams: [
      "M116 82C110 98 109 118 113 134L217 134C220 116 219 98 217 82",
      "M218 82C221 98 221 116 218 134L280 134C282 120 290 110 300 104C300 96 294 88 288 82",
    ],
    handles: [
      [198, 92],
      [272, 92],
    ],
    headlamp: "M17 105C26 97 42 93 60 91C60 98 48 104 32 107C24 108 19 108 17 105Z",
    tail: "M358 82C372 83 381 89 385 98C386 102 386 105 385 108C374 106 364 98 358 82Z",
    mirrorAt: [128, 80],
    width: 148,
    roofWidth: 104,
    roofY: 37,
    beltY: 80,
    hoodY: 89,
    top: [112, 176, 338, 370],
  },
  utilitaire: {
    outline: `M22 132C16 126 14 112 17 98C20 88 28 81 44 76C58 72 68 69 78 66C90 46 102 26 118 16C130 11 146 10 160 10L364 10C376 11 382 18 383 32C386 62 386 98 384 126C383 130 381 132 378 133${sill(376, 28, [76, 316], 25)}Z`,
    windows: ["M88 67C98 50 108 34 120 25C130 21 144 20 156 20L158 68C134 69 110 69 88 67Z"],
    wheels: [76, 316],
    radius: 25,
    seams: [
      "M80 70C84 78 106 100 107 134L166 134L164 20",
      "M166 14L166 134L276 134C276 120 280 112 286 106L286 14",
      "M172 56L286 56",
      "M176 62L372 62",
    ],
    handles: [
      [146, 82],
      [182, 82],
    ],
    headlamp: "M18 101C22 90 34 82 52 78C54 88 48 98 34 104C26 107 19 106 18 101Z",
    tail: "M376 64L384 64L384 104L376 102Z",
    mirrorAt: [98, 66],
    width: 154,
    roofWidth: 134,
    roofY: 10,
    beltY: 66,
    hoodY: 78,
    top: [72, 118, 370, 384],
    van: true,
  },
  coupe: {
    outline: `M14 134C9 128 9 119 12 111C16 102 26 97 44 94C72 89 100 86 126 85C148 71 168 60 192 54C220 49 250 51 272 59C296 68 320 78 344 82C362 84 376 88 382 94C388 102 389 112 388 121C388 127 386 131 383 134${sill(376, 20, [74, 318], 26)}Z`,
    windows: [
      "M144 84C162 73 180 64 200 60C214 58 230 58 242 60L250 86C214 88 178 87 144 84Z",
      "M248 61C258 63 268 67 278 72C288 77 296 81 304 85C288 87 272 87 257 86Z",
    ],
    wheels: [74, 318],
    radius: 26,
    seams: [
      "M132 87C122 102 120 120 124 134L258 134C264 118 262 102 254 88",
      "M330 81C346 84 364 87 380 94",
    ],
    handles: [[238, 98]],
    headlamp: "M17 107C27 100 44 97 64 95C62 102 48 107 32 109C24 110 19 110 17 107Z",
    tail: "M356 87C370 88 380 92 385 100C386 103 386 105 385 107C374 106 362 100 356 87Z",
    mirrorAt: [148, 86],
    width: 152,
    roofWidth: 92,
    roofY: 52,
    beltY: 86,
    hoodY: 94,
    top: [126, 192, 262, 336],
  },
};

function wheel(cx: number, cy: number, r: number): Shape[] {
  const spokes = Array.from({ length: 5 }, (_, i) => {
    const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
    const p = (rad: number, da: number) =>
      `${n(cx + Math.cos(a + da) * rad)} ${n(cy + Math.sin(a + da) * rad)}`;
    return `M${p(r * 0.16, -0.7)}L${p(r * 0.6, -0.17)}L${p(r * 0.6, 0.17)}L${p(r * 0.16, 0.7)}Z`;
  });
  return [
    { d: ellipse(cx, cy, r), tone: "tyre", stroke: 0.6 },
    { d: ellipse(cx, cy, r * 0.7), tone: "rim", stroke: 0.6 },
    { d: ellipse(cx, cy, r * 0.61), tone: "dark" },
    ...spokes.map((d): Shape => ({ d, tone: "rim" })),
    { d: ellipse(cx, cy, r * 0.17), tone: "rim", stroke: 0.5 },
  ];
}

function side(s: Spec): Shape[] {
  const ground = s.radius > 27 ? 151 : 151;
  const [mx, my] = s.mirrorAt;
  return [
    { d: ellipse(200, 152, 186, 5), tone: "shadow" },
    ...s.wheels.map((cx): Shape => ({
      d: ellipse(cx, ground - s.radius - 3, s.radius + 5),
      tone: "dark",
    })),
    { d: s.outline, tone: "body", stroke: 1.3 },
    ...s.windows.map((d): Shape => ({ d, tone: "glass", stroke: 0.8 })),
    ...s.seams.map((d): Shape => ({ d, tone: "none", stroke: 0.7 })),
    ...s.handles.map(([x, y]): Shape => ({
      d: box(x - 8, y, 14, 3.4, 1.6),
      tone: "panel",
      stroke: 0.6,
    })),
    { d: s.headlamp, tone: "lamp", stroke: 0.8 },
    { d: s.tail, tone: "red", stroke: 0.6 },
    {
      d: `M${mx} ${my - 1}C${mx + 1} ${my - 9} ${mx + 13} ${my - 10} ${mx + 15} ${my - 3}L${mx + 14} ${my + 2}L${mx + 3} ${my + 2}Z`,
      tone: "panel",
      stroke: 0.8,
    },
    ...s.wheels.flatMap((cx) => wheel(cx, ground - s.radius, s.radius)),
  ];
}

/** Moitié gauche d’une vue de face prolongée par symétrie (vue de 200 de large). */
function symmetric(half: (side: -1 | 1) => Shape[]): Shape[] {
  return [...half(-1), ...half(1)];
}
const X = (sideSign: -1 | 1, offset: number) => n(100 + sideSign * offset);

function endShell(s: Spec): Shape[] {
  const w = s.width / 2;
  const rw = s.roofWidth / 2;
  const { roofY: ry, beltY: by } = s;
  return [
    { d: ellipse(100, 152, w + 6, 5), tone: "shadow" },
    { d: box(100 - w + 5, 116, 23, 36, 5), tone: "tyre", stroke: 0.6 },
    { d: box(100 + w - 28, 116, 23, 36, 5), tone: "tyre", stroke: 0.6 },
    {
      d: `M${X(-1, w - 4)} 136C${X(-1, w + 1)} 126 ${X(-1, w + 1)} ${by + 26} ${X(-1, w - 3)} ${by + 12}C${X(-1, w - 6)} ${by + 4} ${X(-1, w - 8)} ${by} ${X(-1, w - 9)} ${by - 2}C${X(-1, w - 13)} ${by - 16} ${X(-1, rw + 5)} ${ry + 12} ${X(-1, rw - 3)} ${ry + 5}C${X(-1, rw - 12)} ${ry} ${X(1, rw - 12)} ${ry} ${X(1, rw - 3)} ${ry + 5}C${X(1, rw + 5)} ${ry + 12} ${X(1, w - 13)} ${by - 16} ${X(1, w - 9)} ${by - 2}C${X(1, w - 8)} ${by} ${X(1, w - 6)} ${by + 4} ${X(1, w - 3)} ${by + 12}C${X(1, w + 1)} ${by + 26} ${X(1, w + 1)} 126 ${X(1, w - 4)} 136C${X(1, w - 10)} 141 ${X(-1, w - 10)} 141 ${X(-1, w - 4)} 136Z`,
      tone: "body",
      stroke: 1.3,
    },
  ];
}
function screen(s: Spec, bottom: number, inset = 0): string {
  const w = s.width / 2 - 15 - inset;
  const rw = s.roofWidth / 2 - 5 - inset;
  const t = s.roofY + 9;
  return `M${X(-1, w)} ${bottom}C${X(-1, w - 6)} ${bottom - 14} ${X(-1, rw + 3)} ${t + 10} ${X(-1, rw)} ${t + 2}C${X(-1, rw - 14)} ${t - 2} ${X(1, rw - 14)} ${t - 2} ${X(1, rw)} ${t + 2}C${X(1, rw + 3)} ${t + 10} ${X(1, w - 6)} ${bottom - 14} ${X(1, w)} ${bottom}C${X(1, w - 24)} ${bottom + 4} ${X(-1, w - 24)} ${bottom + 4} ${X(-1, w)} ${bottom}Z`;
}
const mirrors = (s: Spec) =>
  symmetric((k) => {
    const a = s.width / 2 - 9;
    const y = s.beltY;
    return [
      {
        d: `M${X(k, a)} ${y}C${X(k, a + 6)} ${y - 10} ${X(k, a + 19)} ${y - 10} ${X(k, a + 20)} ${y - 1}C${X(k, a + 20)} ${y + 5} ${X(k, a + 8)} ${y + 5} ${X(k, a)} ${y + 3}Z`,
        tone: "panel",
        stroke: 0.9,
      },
    ];
  });

function front(s: Spec): Shape[] {
  const w = s.width / 2;
  const h = s.hoodY;
  return [
    ...endShell(s),
    { d: screen(s, s.beltY + 1), tone: "glass", stroke: 0.9 },
    {
      d: `M${X(-1, 36)} ${s.beltY + 1}L${X(-1, 4)} ${s.beltY - 3}M${X(1, 8)} ${s.beltY + 1}L${X(1, 40)} ${s.beltY - 3}`,
      tone: "none",
      stroke: 1,
    },
    ...mirrors(s),
    {
      d: `M${X(-1, w - 15)} ${s.beltY + 5}C${X(-1, w - 18)} ${h + 4} ${X(-1, w - 24)} ${h + 12} ${X(-1, w - 32)} ${h + 16}M${X(1, w - 15)} ${s.beltY + 5}C${X(1, w - 18)} ${h + 4} ${X(1, w - 24)} ${h + 12} ${X(1, w - 32)} ${h + 16}`,
      tone: "none",
      stroke: 0.7,
    },
    {
      d: `M${X(-1, w - 34)} ${h + 15}C${X(-1, 20)} ${h + 11} ${X(1, 20)} ${h + 11} ${X(1, w - 34)} ${h + 15}L${X(1, w - 40)} ${h + 26}C${X(1, 18)} ${h + 29} ${X(-1, 18)} ${h + 29} ${X(-1, w - 40)} ${h + 26}Z`,
      tone: "dark",
      stroke: 0.9,
    },
    {
      d: `M${X(-1, w - 38)} ${h + 20}C${X(-1, 18)} ${h + 17} ${X(1, 18)} ${h + 17} ${X(1, w - 38)} ${h + 20}`,
      tone: "none",
      stroke: 0.8,
    },
    { d: ellipse(100, h + 20, 5.5), tone: "rim", stroke: 0.7 },
    ...symmetric((k) => [
      {
        d: `M${X(k, w - 3)} ${h + 8}C${X(k, w - 12)} ${h + 8} ${X(k, w - 24)} ${h + 12} ${X(k, w - 31)} ${h + 17}C${X(k, w - 28)} ${h + 25} ${X(k, w - 12)} ${h + 26} ${X(k, w - 3)} ${h + 21}Z`,
        tone: "lamp",
        stroke: 1,
      },
      { d: ellipse(X(k, w - 14), h + 17, 4.6), tone: "rim", stroke: 0.7 },
      { d: box(k < 0 ? 100 - w + 10 : 100 + w - 28, 122, 18, 7, 3), tone: "dark", stroke: 0.6 },
    ]),
    { d: box(100 - w + 34, 124, s.width - 68, 11, 4), tone: "dark", stroke: 0.6 },
    { d: box(76, Math.max(111, h + 29), 48, 10, 1.5), tone: "plate", stroke: 0.8 },
  ];
}

function rear(s: Spec): Shape[] {
  const w = s.width / 2;
  const b = s.beltY;
  const lamps = symmetric((k) => [
    s.van
      ? {
          d: `M${X(k, w - 3)} ${b + 6}L${X(k, w - 13)} ${b + 6}L${X(k, w - 13)} ${b + 42}L${X(k, w - 2)} ${b + 42}Z`,
          tone: "red",
          stroke: 0.8,
        }
      : {
          d: `M${X(k, w - 3)} ${b + 9}C${X(k, w - 14)} ${b + 8} ${X(k, w - 26)} ${b + 11} ${X(k, w - 34)} ${b + 14}L${X(k, w - 31)} ${b + 23}C${X(k, w - 20)} ${b + 27} ${X(k, w - 10)} ${b + 27} ${X(k, w - 1)} ${b + 24}Z`,
          tone: "red",
          stroke: 0.8,
        },
    { d: box(k < 0 ? 100 - w + 12 : 100 + w - 28, 128, 16, 4, 1.8), tone: "red", stroke: 0.4 },
  ]);
  const windows: Shape[] = s.van
    ? symmetric((k) => {
        const [a, c] = [X(k, 5), X(k, s.roofWidth / 2 - 9)];
        return [
          {
            d: `M${a} ${s.roofY + 14}L${c} ${s.roofY + 14}L${X(k, s.roofWidth / 2 - 7)} ${b - 2}L${a} ${b - 2}Z`,
            tone: "glass",
            stroke: 0.9,
          },
        ];
      })
    : [{ d: screen(s, b, 3), tone: "glass", stroke: 0.9 }];
  return [
    ...endShell(s),
    ...windows,
    ...mirrors(s),
    s.van
      ? {
          d: `M100 ${s.roofY + 6}L100 128M${X(-1, w - 15)} ${s.roofY + 22}L${X(-1, w - 15)} 126L${X(1, w - 15)} 126L${X(1, w - 15)} ${s.roofY + 22}`,
          tone: "none",
          stroke: 0.8,
        }
      : {
          d: `M${X(-1, w - 14)} ${b + 5}C${X(-1, w - 18)} ${b + 26} ${X(-1, w - 26)} 116 ${X(-1, w - 30)} 121L${X(1, w - 30)} 121C${X(1, w - 26)} 116 ${X(1, w - 18)} ${b + 26} ${X(1, w - 14)} ${b + 5}`,
          tone: "none",
          stroke: 0.7,
        },
    ...lamps,
    s.van
      ? { d: box(104, b + 14, 5, 13, 2), tone: "panel", stroke: 0.7 }
      : { d: ellipse(100, b + 13, 5), tone: "rim", stroke: 0.7 },
    { d: box(76, s.van ? 112 : Math.max(b + 24, 106), 48, 10, 1.5), tone: "plate", stroke: 0.8 },
    { d: box(100 - w + 34, 129, s.width - 68, 7, 3), tone: "dark", stroke: 0.6 },
  ];
}

function top(s: Spec): Shape[] {
  const xs = [...s.outline.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) =>
    Number(m[1]),
  );
  const [a, z] = [Math.min(...xs), Math.max(...xs)];
  const [cowl, roof, roofEnd, back] = s.top;
  const h = s.width / 2; // demi-largeur ; l’axe du véhicule est à y = 95
  const r = s.roofWidth / 2 + 6;
  const y = (v: number) => n(95 + v);
  const nose = s.van ? 0.72 : 0.6;
  const tailK = s.van ? 0.94 : 0.7;
  const mx = s.mirrorAt[0];
  return [
    { d: box(a + 3, 95 - h - 1, z - a - 4, s.width + 6, 26), tone: "shadow" },
    ...[-1, 1].map((k): Shape => ({
      d: `M${mx} ${y(k * (h - 5))}C${mx - 2} ${y(k * (h + 8))} ${mx + 4} ${y(k * (h + 14))} ${mx + 11} ${y(k * (h + 12))}L${mx + 15} ${y(k * (h - 5))}Z`,
      tone: "panel",
      stroke: 0.9,
    })),
    {
      d: `M${a} 95C${a} ${y(-h * nose * 0.7)} ${a + 5} ${y(-h * nose)} ${a + 16} ${y(-h * 0.84)}C${a + 32} ${y(-h)} ${a + 60} ${y(-h)} ${a + 90} ${y(-h)}L${z - 70} ${y(-h)}C${z - 34} ${y(-h)} ${z - 14} ${y(-h * 0.98)} ${z - 6} ${y(-h * tailK)}C${z} ${y(-h * tailK * 0.7)} ${z} ${y(h * tailK * 0.7)} ${z - 6} ${y(h * tailK)}C${z - 14} ${y(h * 0.98)} ${z - 34} ${y(h)} ${z - 70} ${y(h)}L${a + 90} ${y(h)}C${a + 60} ${y(h)} ${a + 32} ${y(h)} ${a + 16} ${y(h * 0.84)}C${a + 5} ${y(h * nose)} ${a} ${y(h * nose * 0.7)} ${a} 95Z`,
      tone: "body",
      stroke: 1.3,
    },
    // Pare-brise, vitres latérales, lunette, toit
    {
      d: `M${cowl} ${y(-h + 13)}C${cowl - 11} ${y(-h * 0.4)} ${cowl - 11} ${y(h * 0.4)} ${cowl} ${y(h - 13)}L${roof} ${y(r - 5)}C${roof - 6} ${y(r * 0.4)} ${roof - 6} ${y(-r * 0.4)} ${roof} ${y(-r + 5)}Z`,
      tone: "glass",
      stroke: 0.9,
    },
    ...(s.van
      ? []
      : [
          ...[-1, 1].map((k): Shape => ({
            d: `M${cowl + 9} ${y(k * (h - 9))}L${roof + 4} ${y(k * (r - 2))}L${roofEnd - 6} ${y(k * (r - 2))}L${back - 12} ${y(k * (h - 11))}C${roofEnd - 40} ${y(k * (h - 6))} ${roof} ${y(k * (h - 6))} ${cowl + 9} ${y(k * (h - 9))}Z`,
            tone: "glass",
            stroke: 0.8,
          })),
          {
            d: `M${back} ${y(-h + 17)}C${back + 6} ${y(-h * 0.35)} ${back + 6} ${y(h * 0.35)} ${back} ${y(h - 17)}L${roofEnd} ${y(r - 6)}C${roofEnd + 4} ${y(r * 0.4)} ${roofEnd + 4} ${y(-r * 0.4)} ${roofEnd} ${y(-r + 6)}Z`,
            tone: "glass",
            stroke: 0.9,
          } as Shape,
        ]),
    s.van
      ? {
          d: `M${roof + 6} ${y(-h + 7)}L${z - 10} ${y(-h + 7)}M${roof + 6} ${y(h - 7)}L${z - 10} ${y(h - 7)}M${roof + 50} ${y(-h + 7)}L${roof + 50} ${y(h - 7)}M${roof + 105} ${y(-h + 7)}L${roof + 105} ${y(h - 7)}M${roof + 160} ${y(-h + 7)}L${roof + 160} ${y(h - 7)}`,
          tone: "none",
          stroke: 0.6,
        }
      : {
          d: `M${roof + 12} ${y(-r + 9)}L${roofEnd - 10} ${y(-r + 9)}M${roof + 12} ${y(r - 9)}L${roofEnd - 10} ${y(r - 9)}`,
          tone: "none",
          stroke: 0.6,
        },
    // Capot, coffre
    {
      d: `M${cowl - 6} ${y(-h + 13)}C${a + 60} ${y(-h + 9)} ${a + 34} ${y(-h + 15)} ${a + 18} ${y(-h * 0.56)}C${a + 13} ${y(-h * 0.25)} ${a + 13} ${y(h * 0.25)} ${a + 18} ${y(h * 0.56)}C${a + 34} ${y(h - 15)} ${a + 60} ${y(h - 9)} ${cowl - 6} ${y(h - 13)}`,
      tone: "none",
      stroke: 0.7,
    },
    ...(z - back > 24
      ? [
          {
            d: `M${back + 6} ${y(-h + 16)}L${z - 10} ${y(-h * 0.66)}L${z - 10} ${y(h * 0.66)}L${back + 6} ${y(h - 16)}`,
            tone: "none",
            stroke: 0.7,
          } as Shape,
        ]
      : []),
    ...[-1, 1].flatMap((k): Shape[] => [
      {
        d: `M${a + 5} ${y(k * h * 0.52)}C${a + 6} ${y(k * h * 0.7)} ${a + 12} ${y(k * h * 0.84)} ${a + 24} ${y(k * h * 0.88)}C${a + 24} ${y(k * h * 0.74)} ${a + 16} ${y(k * h * 0.6)} ${a + 5} ${y(k * h * 0.52)}Z`,
        tone: "lamp",
        stroke: 0.8,
      },
      {
        d: `M${z - 2.5} ${y(k * h * 0.5)}C${z - 3} ${y(k * h * 0.66)} ${z - 6} ${y(k * h * 0.8)} ${z - 14} ${y(k * h * 0.9)}L${z - 12} ${y(k * h * 0.66)}Z`,
        tone: "red",
        stroke: 0.6,
      },
    ]),
  ];
}

const cache = new Map<string, Shape[]>();
export function silhouette(body: BodyType, view: View): Shape[] {
  const key = `${body}/${view}`;
  let shapes = cache.get(key);
  if (!shapes) {
    const s = specs[body];
    shapes =
      view === "avant"
        ? front(s)
        : view === "arriere"
          ? rear(s)
          : view === "dessus"
            ? top(s)
            : view === "gauche"
              ? side(s)
              : side(s).map((x) => ({ ...x, d: mirror(x.d, 400) }));
    cache.set(key, shapes);
  }
  return shapes;
}

export type PathCommand = { op: "m" | "l" | "c" | "h"; c: number[] };
/** Tracé converti en commandes pour le PDF, après mise à l’échelle et déplacement. */
export function pathCommands(
  d: string,
  map: (x: number, y: number) => [number, number],
): PathCommand[] {
  return [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)].map(([, op, args]) => {
    const v = (args ?? "").trim().split(/\s+/).filter(Boolean).map(Number);
    const c: number[] = [];
    for (let i = 0; i + 1 < v.length; i += 2) c.push(...map(v[i]!, v[i + 1]!));
    return { op: op === "M" ? "m" : op === "L" ? "l" : op === "C" ? "c" : "h", c };
  });
}
