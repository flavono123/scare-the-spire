/** Browser helpers of the dig world: the mount context, art loading, texture crops, input. */
import type { CharacterSlot, DigState } from "./core";

export const OVERGROWTH_SRC = "/images/sts2/encounter-scenes/overgrowth-a.webp";
export const SHOVEL_SRC = "/images/sts2/relics/shovel.webp";
export const TENT_SRC = "/images/sts2/relics/miniature_tent.webp";

/** Square crops of overgrowth-a.webp (2048x960) as [x, y, size], measured on the image. */
export const OVERGROWTH_CROPS = {
  flagstone: [
    [340, 600, 120],
    [900, 596, 120],
    [1330, 600, 120],
    [1780, 570, 120],
  ],
  stone: [[120, 220, 160]],
} as const satisfies Record<string, readonly (readonly [number, number, number])[]>;

/** A character's Spine source art, as data/sts2/blitz-merchant.json lists it: the combat skeleton wearing the merchant-room atlas. */
export type SpineArt = { atlasUrl: string; binaryUrl: string; textureUrls: string[] };

/** One row under the stage: the original sheets a model was made from, beside the dig sheet baked from them. */
export type SheetEntry = {
  /** A later entry with the same key replaces this one. */
  key: string;
  /** Image URLs of the original sheets. */
  source: string[];
  /** Data URL of the baked sheet, or null while there is none. */
  baked: string | null;
};

export type WorldContext = {
  /** A fresh canvas. The world sets its internal size and takes its webgl context. */
  canvas: HTMLCanvasElement;
  /** Mutable game state; change it only through dig() from core. */
  state: DigState;
  slot: CharacterSlot;
  spine: SpineArt;
  /** The slot's file in ./characters as the source of a browser module; it throws when the file is missing or broken. */
  character: string;
  overgrowth: HTMLImageElement;
  /** The relic icons the props are made from. */
  shovel: HTMLImageElement;
  tent: HTMLImageElement;
  /** A relic's 256px icon, or null while it is still loading. */
  relicIcon: (id: string) => HTMLImageElement | null;
  /** Call after every dig() that returned a result, so the HUD redraws. */
  onChange: () => void;
  /** Lists a model's sheets under the stage. */
  onSheet: (entry: SheetEntry) => void;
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
 * level: stretch contrast (the source art is very dark).
 */
export function cropTexture(
  image: HTMLImageElement,
  crop: readonly [number, number, number],
  size: number,
  opts: { mirror?: boolean; level?: boolean } = {},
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
  const out = makeCanvas(size, size);
  const outCtx = out.getContext("2d")!;
  const target = outCtx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    const iy = opts.mirror && y >= inner ? size - 1 - y : y;
    for (let x = 0; x < size; x += 1) {
      const ix = opts.mirror && x >= inner ? size - 1 - x : x;
      const from = (iy * inner + ix) * 4;
      const to = (y * size + x) * 4;
      for (let c = 0; c < 3; c += 1) target.data[to + c] = (sums[from + c] - base) * stretch;
      target.data[to + 3] = 255;
    }
  }
  outCtx.putImageData(target, 0, 0);
  return out;
}

type Direction = "up" | "down" | "left" | "right";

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
