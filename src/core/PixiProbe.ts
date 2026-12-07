import type { Frame, Page } from '@playwright/test';

/** A box in canvas CSS pixels (0,0 = top-left of the game canvas). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A text drawn on the canvas. */
export interface SceneText extends Box {
  text: string;
  /** Visible area when the text sits in a masked (scrolling) container. */
  clip?: Box;
}

/** True when the box centre is inside its scroll clip (or it has none). */
export const inView = (t: SceneText) =>
  !t.clip || (t.y + t.h / 2 >= t.clip.y && t.y + t.h / 2 <= t.clip.y + t.clip.h && t.x + t.w / 2 >= t.clip.x && t.x + t.w / 2 <= t.clip.x + t.clip.w);

/** A clickable display object (cursor: pointer) and the textures drawn inside it. */
export interface SceneButton extends Box {
  /** Texture names without path/hash/extension, e.g. ["turbo_normal", "turbo_boost_2_normal"]. */
  tex: string[];
  /** Pixi label, e.g. "Graphics" for invisible hit areas. */
  label: string;
  /** Shown but not clickable right now (cursor "not-allowed"), e.g. spin when the balance is below the bet. */
  disabled?: boolean;
}

export interface Scene {
  width: number;
  height: number;
  texts: SceneText[];
  buttons: SceneButton[];
}

/**
 * Reads the PixiJS scene graph through `window.__PIXI_APP__` (exposed by the games).
 * Works on a Page or on the game's iframe Frame. Lets tests read on-canvas text
 * (BALANCE, BET, popups) and find buttons by the texture they draw, without OCR
 * or hard-coded pixel positions. All coordinates are relative to the canvas.
 */
export class PixiProbe {
  constructor(private readonly target: Page | Frame) {}

  async available(): Promise<boolean> {
    return this.target.evaluate(() => !!(window as any).__PIXI_APP__?.stage).catch(() => false);
  }

  /** One pass over the scene: all visible texts and clickable objects. */
  async scene(): Promise<Scene> {
    return this.target.evaluate(() => {
      const app = (window as any).__PIXI_APP__;
      if (!app?.stage) return { width: 0, height: 0, texts: [], buttons: [] };
      const canvas: HTMLCanvasElement = app.canvas ?? app.view;
      const rect = canvas.getBoundingClientRect();
      const sx = rect.width / app.screen.width;
      const sy = rect.height / app.screen.height;
      const box = (o: any) => {
        const b = o.getBounds();
        const r = b.rectangle ?? b;
        return { x: r.x * sx, y: r.y * sy, w: r.width * sx, h: r.height * sy };
      };
      const texName = (o: any): string | undefined => {
        const t = o.texture;
        const s = t && (t.label || t.source?.label);
        if (!s) return undefined;
        return String(s)
          .split('/')
          .pop()!
          .split('?')[0]
          .replace(/\.[A-Za-z0-9_-]{8}\.(webp|png|jpg)$/, '')
          .replace(/\.(webp|png|jpg)$/, '');
      };
      const shown = (o: any) => o && o.visible !== false && o.alpha !== 0;
      const textures = (o: any, out: string[] = [], depth = 0): string[] => {
        if (depth > 4 || !shown(o)) return out;
        const n = texName(o);
        if (n && !out.includes(n)) out.push(n);
        for (const c of o.children ?? []) textures(c, out, depth + 1);
        return out;
      };

      // masks report empty getBounds(); derive their area from local bounds + world transform
      const maskBox = (m: any) => {
        const lb = m.getLocalBounds();
        const l = lb.rectangle ?? lb;
        const t = m.worldTransform;
        const pts = [
          [l.x, l.y],
          [l.x + l.width, l.y],
          [l.x, l.y + l.height],
          [l.x + l.width, l.y + l.height],
        ].map(([x, y]) => [t.a * x + t.c * y + t.tx, t.b * x + t.d * y + t.ty]);
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        return { x: x * sx, y: y * sy, w: (Math.max(...xs) - x) * sx, h: (Math.max(...ys) - y) * sy };
      };
      const clipOf = (o: any) => {
        for (let p = o.parent; p; p = p.parent) if (p.mask && typeof p.mask.getLocalBounds === 'function') return maskBox(p.mask);
        return undefined;
      };
      const texts: any[] = [];
      const buttons: any[] = [];
      const walk = (o: any) => {
        if (!shown(o)) return;
        if (typeof o.text === 'string' && o.text.trim()) texts.push({ text: o.text.trim(), ...box(o), clip: clipOf(o) });
        const interactive = o.eventMode === 'static' || o.eventMode === 'dynamic';
        if (interactive && o.cursor === 'pointer') buttons.push({ tex: textures(o), label: String(o.label ?? ''), ...box(o) });
        // a button the game switched off (e.g. spin at low balance) keeps its place, with cursor "not-allowed"
        else if (interactive && o.cursor === 'not-allowed') buttons.push({ tex: textures(o), label: String(o.label ?? ''), ...box(o), disabled: true });
        for (const c of o.children ?? []) walk(c);
      };
      walk(app.stage);
      return { width: rect.width, height: rect.height, texts, buttons };
    });
  }

  /** All visible text nodes in the scene. */
  async texts(): Promise<SceneText[]> {
    return (await this.scene()).texts;
  }

  /** The value shown under a caption, e.g. labelValue('BALANCE') -> '$1,000.00'. */
  async labelValue(caption: string): Promise<string | undefined> {
    return labelValueIn(await this.texts(), caption);
  }
}

/** The text directly under a caption (e.g. "BALANCE" -> "$1,000.00"). */
export function labelValueIn(texts: SceneText[], caption: string): string | undefined {
  const cap = texts.find((t) => t.text.toUpperCase() === caption.toUpperCase());
  if (!cap) return undefined;
  const capCx = cap.x + cap.w / 2;
  return texts
    .filter((t) => t !== cap && t.y > cap.y && t.y - cap.y < cap.h * 4)
    .filter((t) => Math.abs(t.x + t.w / 2 - capCx) < Math.max(cap.w, t.w))
    .sort((a, b) => a.y - b.y)[0]?.text;
}

export const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** "$1,000.00" -> 1000, "$0.004" -> 0.004, "€1.000,50" -> 1000.5. Returns NaN when no number found. */
export function parseMoney(text: string | undefined): number {
  if (!text) return NaN;
  const cleaned = text.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(cleaned)) return NaN;
  const lastDot = cleaned.lastIndexOf('.');
  const lastComma = cleaned.lastIndexOf(',');
  let normalised: string;
  if (lastDot >= 0 && lastComma >= 0) {
    // both present: whichever comes last is the decimal separator
    const dec = lastDot > lastComma ? '.' : ',';
    const thousands = dec === '.' ? /,/g : /\./g;
    normalised = cleaned.replace(thousands, '').replace(',', '.');
  } else if (lastComma >= 0) {
    // only commas: decimal if followed by 1-2 digits at the end ("0,50"), else thousands ("1,000")
    normalised = /,\d{1,2}$/.test(cleaned) ? cleaned.replace(/,(?=\d{3}\b)/g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  } else {
    normalised = cleaned;
  }
  return Number(normalised);
}
