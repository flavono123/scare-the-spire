/** Browser helpers every dig world shares: the mount contract, art loading, texture crops, input, scaling. */
import { SLOT_COLORS, type CharacterSlot, type DigState } from "./core";

export const OVERGROWTH_SRC = "/images/sts2/encounter-scenes/overgrowth-a.webp";
export const SHOVEL_SRC = "/images/sts2/relics/shovel.webp";

/** Square crops of overgrowth-a.webp (2048x960) as [x, y, size], measured on the image. */
export const OVERGROWTH_CROPS = {
  flagstone: [
    [340, 600, 120],
    [900, 596, 120],
    [1330, 600, 120],
    [1780, 570, 120],
  ],
  grass: [
    [250, 525, 60],
    [1150, 525, 60],
  ],
  stone: [
    [120, 220, 160],
    [1240, 200, 120],
  ],
} as const satisfies Record<string, readonly (readonly [number, number, number])[]>;

/**
 * Colors of the placeholder digger. Each world draws its own digger natively
 * (4-way sprite, iso diagonals, box model, side walk cycle) from these.
 */
export type DiggerLook = {
  body: string;
  bodyDark: string;
  hat: string;
  skin: string;
  boots: string;
  handle: string;
  blade: string;
  outline: string;
};

export function shadeHex(hex: string, factor: number): string {
  const value = parseInt(hex.slice(1), 16);
  const channel = (shift: number) => Math.max(0, Math.min(255, Math.round(((value >> shift) & 255) * factor)));
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, "0")}`;
}

export function diggerLook(slot: CharacterSlot): DiggerLook {
  const body = SLOT_COLORS[slot];
  return {
    body,
    bodyDark: shadeHex(body, 0.68),
    hat: shadeHex(body, 0.45),
    skin: "#e8c9a0",
    boots: "#2b2420",
    handle: "#8a6a3b",
    blade: "#b9c0c7",
    outline: "#15120f",
  };
}

export type WorldContext = {
  /** A fresh canvas. The world sets its internal size and takes the 2d or webgl context it needs. */
  canvas: HTMLCanvasElement;
  /** Mutable game state; change it only through dig() from core. */
  state: DigState;
  slot: CharacterSlot;
  look: DiggerLook;
  overgrowth: HTMLImageElement;
  shovel: HTMLImageElement;
  /** A relic's 256px icon, or null while it is still loading. */
  relicIcon: (id: string) => HTMLImageElement | null;
  /** Call after every dig() that returned a result, so the HUD redraws. */
  onChange: () => void;
};

export type WorldModule = {
  /** Starts the world and returns its teardown (stop the loop, remove listeners, free GPU objects). */
  mount: (ctx: WorldContext) => () => void;
};

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`image failed: ${src}`));
    image.src = src;
  });
}

export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Crops a square of `image` and box-averages it down to `size` x `size`.
 * mirror: average to half size and mirror into four quadrants so the tile repeats without a seam.
 * level: stretch contrast (the source art is very dark). shade: multiply brightness.
 */
export function cropTexture(
  image: HTMLImageElement,
  crop: readonly [number, number, number],
  size: number,
  opts: { mirror?: boolean; level?: boolean; shade?: number } = {},
): HTMLCanvasElement {
  const [sx, sy, side] = crop;
  const source = makeCanvas(side, side);
  const sourceCtx = source.getContext("2d")!;
  sourceCtx.drawImage(image, sx, sy, side, side, 0, 0, side, side);
  const pixels = sourceCtx.getImageData(0, 0, side, side).data;
  const inner = opts.mirror ? size >> 1 : size;
  const sums = new Float64Array(inner * inner * 4);
  for (let y = 0; y < side; y += 1) {
    const ty = Math.min(inner - 1, Math.floor((y * inner) / side));
    for (let x = 0; x < side; x += 1) {
      const tx = Math.min(inner - 1, Math.floor((x * inner) / side));
      const from = (y * side + x) * 4;
      const to = (ty * inner + tx) * 4;
      sums[to] += pixels[from];
      sums[to + 1] += pixels[from + 1];
      sums[to + 2] += pixels[from + 2];
      sums[to + 3] += 1;
    }
  }
  let low = 255;
  let high = 0;
  for (let i = 0; i < sums.length; i += 4) {
    for (let c = 0; c < 3; c += 1) {
      sums[i + c] /= sums[i + 3] || 1;
      low = Math.min(low, sums[i + c]);
      high = Math.max(high, sums[i + c]);
    }
  }
  const stretch = opts.level && high > low ? 200 / (high - low) : 1;
  const base = opts.level ? low - 20 / stretch : 0;
  const shade = opts.shade ?? 1;
  const out = makeCanvas(size, size);
  const outCtx = out.getContext("2d")!;
  const target = outCtx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    const iy = opts.mirror && y >= inner ? size - 1 - y : y;
    for (let x = 0; x < size; x += 1) {
      const ix = opts.mirror && x >= inner ? size - 1 - x : x;
      const from = (iy * inner + ix) * 4;
      const to = (y * size + x) * 4;
      for (let c = 0; c < 3; c += 1) target.data[to + c] = (sums[from + c] - base) * stretch * shade;
      target.data[to + 3] = 255;
    }
  }
  outCtx.putImageData(target, 0, 0);
  return out;
}

/** Draws `image` box-averaged into a `size` x `size` canvas with hard (0 or 255) alpha, for pixel-scale icons. */
export function shrinkIcon(image: HTMLImageElement, size: number): HTMLCanvasElement {
  const side = image.naturalWidth;
  const source = makeCanvas(side, image.naturalHeight);
  const sourceCtx = source.getContext("2d")!;
  sourceCtx.drawImage(image, 0, 0);
  const pixels = sourceCtx.getImageData(0, 0, side, image.naturalHeight).data;
  const sums = new Float64Array(size * size * 5);
  for (let y = 0; y < image.naturalHeight; y += 1) {
    const ty = Math.min(size - 1, Math.floor((y * size) / image.naturalHeight));
    for (let x = 0; x < side; x += 1) {
      const tx = Math.min(size - 1, Math.floor((x * size) / side));
      const from = (y * side + x) * 4;
      const to = (ty * size + tx) * 5;
      const alpha = pixels[from + 3] / 255;
      sums[to] += pixels[from] * alpha;
      sums[to + 1] += pixels[from + 1] * alpha;
      sums[to + 2] += pixels[from + 2] * alpha;
      sums[to + 3] += alpha;
      sums[to + 4] += 1;
    }
  }
  const out = makeCanvas(size, size);
  const outCtx = out.getContext("2d")!;
  const target = outCtx.createImageData(size, size);
  for (let i = 0; i < size * size; i += 1) {
    const alpha = sums[i * 5 + 3];
    if (alpha / (sums[i * 5 + 4] || 1) < 0.5) continue;
    for (let c = 0; c < 3; c += 1) target.data[i * 4 + c] = sums[i * 5 + c] / alpha;
    target.data[i * 4 + 3] = 255;
  }
  outCtx.putImageData(target, 0, 0);
  return out;
}

/** Median-cut the opaque pixels of `canvas` down to at most `colors` colors, in place. No dithering. */
export function quantize(canvas: HTMLCanvasElement, colors: number): void {
  const ctx = canvas.getContext("2d")!;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const indexes: number[] = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0) indexes.push(i);
  if (indexes.length === 0) return;
  let boxes: number[][] = [indexes];
  const range = (box: number[], c: number) => {
    let low = 255;
    let high = 0;
    for (const i of box) {
      low = Math.min(low, data[i + c]);
      high = Math.max(high, data[i + c]);
    }
    return high - low;
  };
  while (boxes.length < colors) {
    let pick = -1;
    let channel = 0;
    let widest = 0;
    boxes.forEach((box, n) => {
      for (let c = 0; c < 3; c += 1) {
        const span = range(box, c);
        if (span > widest && box.length > 1) [pick, channel, widest] = [n, c, span];
      }
    });
    if (pick < 0) break;
    const box = boxes[pick].sort((a, b) => data[a + channel] - data[b + channel]);
    boxes = [...boxes.slice(0, pick), box.slice(0, box.length >> 1), box.slice(box.length >> 1), ...boxes.slice(pick + 1)];
  }
  for (const box of boxes) {
    const mean = [0, 0, 0];
    for (const i of box) for (let c = 0; c < 3; c += 1) mean[c] += data[i + c];
    for (const i of box) for (let c = 0; c < 3; c += 1) data[i + c] = Math.round(mean[c] / box.length);
  }
  ctx.putImageData(image, 0, 0);
}

/**
 * Sizes the canvas on screen to the largest whole multiple of its internal size that fits its
 * parent (a fraction when even 1x does not fit) and keeps pixels hard. Returns the teardown.
 */
export function fitIntegerScale(canvas: HTMLCanvasElement): () => void {
  canvas.style.imageRendering = "pixelated";
  const parent = canvas.parentElement;
  if (!parent) return () => {};
  const fit = () => {
    const ratio = Math.min(parent.clientWidth / canvas.width, parent.clientHeight / canvas.height);
    const scale = ratio >= 1 ? Math.floor(ratio) : ratio;
    canvas.style.width = `${canvas.width * scale}px`;
    canvas.style.height = `${canvas.height * scale}px`;
  };
  const observer = new ResizeObserver(fit);
  observer.observe(parent);
  fit();
  return () => observer.disconnect();
}

export type Direction = "up" | "down" | "left" | "right";

const DIRECTION_CODES: Record<string, Direction> = {
  ArrowUp: "up",
  KeyW: "up",
  ArrowDown: "down",
  KeyS: "down",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
};
const DIG_CODES = new Set(["Space", "KeyZ"]);

/** Keyboard state: arrows or WASD move, Space or Z digs. */
export function createInput(): {
  /** The most recently pressed direction still held, or null. */
  direction: () => Direction | null;
  held: (direction: Direction) => boolean;
  digHeld: () => boolean;
  /** True for any other key code while held (world-specific keys such as camera turns). */
  codeHeld: (code: string) => boolean;
  dispose: () => void;
} {
  const order: Direction[] = [];
  const codes = new Set<string>();
  const onDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const direction = DIRECTION_CODES[event.code];
    if (direction || DIG_CODES.has(event.code)) event.preventDefault();
    codes.add(event.code);
    if (direction && !order.includes(direction)) order.push(direction);
  };
  const onUp = (event: KeyboardEvent) => {
    codes.delete(event.code);
    const direction = DIRECTION_CODES[event.code];
    const stillHeld = Object.entries(DIRECTION_CODES).some(([code, value]) => value === direction && codes.has(code));
    if (direction && !stillHeld) order.splice(order.indexOf(direction), 1);
  };
  const onBlur = () => {
    codes.clear();
    order.length = 0;
  };
  window.addEventListener("keydown", onDown);
  window.addEventListener("keyup", onUp);
  window.addEventListener("blur", onBlur);
  return {
    direction: () => order[order.length - 1] ?? null,
    held: (direction) => order.includes(direction),
    digHeld: () => [...DIG_CODES].some((code) => codes.has(code)),
    codeHeld: (code) => codes.has(code),
    dispose: () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    },
  };
}

export const DIRECTION_STEP: Record<Direction, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/**
 * Runs `tick` at a fixed 60 Hz (at most 8 queued ticks) and `draw` once per animation frame.
 * Returns the teardown.
 */
export function startLoop(tick: () => void, draw: () => void): () => void {
  let frame = 0;
  let last = performance.now();
  let backlog = 0;
  const step = (now: number) => {
    backlog = Math.min(8, backlog + ((now - last) * 60) / 1000);
    last = now;
    while (backlog >= 1) {
      tick();
      backlog -= 1;
    }
    draw();
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
