# Finding and clicking PixiJS game objects (canvas games)

A slot game is drawn on one `<canvas>`. Its buttons are not HTML elements, so there is no `id`, `data-testid` or
`getByRole` to use. Instead you read the game's own **scene tree** (PixiJS) through `window.__PIXI_APP__`, find the
object, make sure it is **unique**, and click the **centre of its box** converted to screen pixels.
GameTest does exactly this in `src/core/PixiProbe.ts` and `src/components/ControlPanel.ts`.

Contents
1. Open the game's console
2. The helper (paste once)
3. Six ways to find an object
4. Make it unique and give it a name
5. Click and prove it worked
6. The same in Playwright
7. The same in a GameTest workbook (no code)
8. When it does not work

---

## 1. Open the game's console

1. Open the game in the studio, wait until the reels show.
2. Press **F12** → **Console** tab.
3. In the context dropdown (it says `top`) choose **`v1/` — sunnie-gaming-stage.live.engine.io**. That is the game's
   iframe. Not `top` (the studio page), not the ⚙ entries (background workers), not the extensions.
4. Check:
   ```js
   window.__PIXI_APP__        // an object = you are in the game; undefined = wrong context or game not loaded
   ```
   Still undefined? `location.href` must show `...live.engine.io...`, and
   `Object.keys(window).filter(k => /pixi/i.test(k))` shows what the game exposes.

After a reload the dropdown goes back to `top`: choose `v1/` again.

---

## 2. The helper (paste once)

Paste this whole block once. It can be pasted again without "already declared" errors, and it is also what the
Playwright code in section 6 loads into the game. Save it as `pixi-helpers.js` if you use section 6.

```js
(() => {
  const app = () => {
    const a = window.__PIXI_APP__;
    if (!a?.stage) throw new Error('No __PIXI_APP__ here - choose the game frame (v1/ ... live.engine.io) in the console dropdown');
    return a;
  };
  const canvas = () => app().canvas ?? app().view;

  // every visible object (optionally only those where keep(o) is true)
  const all = (keep = () => true) => {
    const out = [];
    (function walk(o) { if (!o.visible) return; if (keep(o)) out.push(o); (o.children || []).forEach(walk); })(app().stage);
    return out;
  };
  // image names drawn by an object and its children, without folder / hash / extension: "buy_bonus_normal"
  const textures = (o, a = []) => {
    const t = o.texture, n = t && (t.label || t.source?.label);
    if (n) a.push(String(n).split('/').pop().split('.')[0]);
    (o.children || []).forEach((c) => textures(c, a));
    return a;
  };
  const clickable = () => all((o) => o.cursor === 'pointer' && (o.eventMode === 'static' || o.eventMode === 'dynamic'));
  const texts = () => all((o) => typeof o.text === 'string' && o.text.trim() !== '');
  const inside = (o, parent) => { for (let x = o; x; x = x.parent) if (x === parent) return true; return false; };

  // box in game units (what the tables show)
  const box = (o) => { const b = o.getBounds(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  // centre in game units + game size (Playwright converts this with the canvas box)
  const centre = (o) => { const b = o.getBounds(); return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, gw: app().screen.width, gh: app().screen.height }; };
  // box and centre in screen pixels (the canvas is scaled to the window)
  const screen = (o) => {
    const b = o.getBounds(), r = canvas().getBoundingClientRect();
    const sx = r.width / app().screen.width, sy = r.height / app().screen.height;
    return { left: r.left + b.x * sx, top: r.top + b.y * sy, width: b.width * sx, height: b.height * sy, cx: r.left + (b.x + b.width / 2) * sx, cy: r.top + (b.y + b.height / 2) * sy };
  };
  // names of the parents: "Stage > Container > BuyBonusPopup > ..." (useful when developers name objects)
  const path = (o) => { const p = []; for (let x = o; x && x !== app().stage; x = x.parent) p.unshift(x.label || x.constructor?.name || '?'); return p.join(' > '); };

  const one = (list, what) => {
    if (list.length !== 1) throw new Error(`${what}: ${list.length} matches - need exactly 1 (make the search stricter)`);
    return list[0];
  };

  // ---- tables
  const list = () => { const l = clickable(); console.table(l.map((o, i) => ({ i, label: o.label, textures: textures(o).join(', '), ...box(o) }))); return l; };
  const listTexts = () => { const l = texts(); console.table(l.map((o, i) => ({ i, text: o.text, ...box(o) }))); return l; };

  // ---- ways to find (each returns exactly one object or throws)
  const byTexture = (re) => one(clickable().filter((o) => textures(o).some((n) => re.test(n))), `texture ${re}`);
  const byText = (re, where = () => true) => one(texts().filter((t) => re.test(t.text.trim()) && where(t)), `text ${re}`);
  // same image used several times (3 BUY buttons): the one whose own card shows cardText
  const byTextureInCard = (re, cardText) => {
    const same = clickable().filter((o) => textures(o).some((n) => re.test(n)));
    const inCard = same.filter((b) => {
      for (let p = b.parent; p && same.filter((x) => inside(x, p)).length === 1; p = p.parent)
        if (all((o) => typeof o.text === 'string' && inside(o, p)).some((t) => cardText.test(t.text))) return true;
      return false;
    });
    return one(inCard, `texture ${re} in the card with ${cardText}`);
  };
  // blank hit area ("Graphics", no texture): the nearest clickable left / right of a text (e.g. - and + around an amount)
  const nextTo = (textObj, side) => {
    const a = textObj.getBounds(), mid = a.y + a.height / 2;
    const row = clickable().filter((o) => { const b = o.getBounds(); return Math.abs(b.y + b.height / 2 - mid) < Math.max(20, a.height); });
    const found = side === 'left'
      ? row.filter((o) => o.getBounds().x + o.getBounds().width <= a.x + 2).sort((p, q) => q.getBounds().x - p.getBounds().x)
      : row.filter((o) => o.getBounds().x >= a.x + a.width - 2).sort((p, q) => p.getBounds().x - q.getBounds().x);
    if (!found.length) throw new Error(`nothing clickable ${side} of "${textObj.text}"`);
    return found[0];
  };
  const byIndex = (i) => clickable()[i];

  // ---- see it, click it
  const show = (o, ms = 3000) => {
    if (typeof o === 'number') o = byIndex(o);
    const s = screen(o), d = document.createElement('div');
    Object.assign(d.style, { position: 'fixed', left: s.left + 'px', top: s.top + 'px', width: s.width + 'px', height: s.height + 'px', outline: '3px solid red', zIndex: 99999, pointerEvents: 'none' });
    document.body.appendChild(d);
    setTimeout(() => d.remove(), ms);
    return o;
  };
  const click = (o) => {
    if (typeof o === 'number') o = byIndex(o);
    const s = screen(o);
    for (const type of ['pointerdown', 'pointerup', 'click'])
      canvas().dispatchEvent(new PointerEvent(type, { clientX: s.cx, clientY: s.cy, bubbles: true, pointerType: 'mouse', isPrimary: true }));
    return o;
  };
  // run fn after ms (to read a value after a click)
  const after = (fn, ms = 600) => new Promise((r) => setTimeout(() => r(fn()), ms));

  window.px = { app, all, clickable, texts, textures, box, centre, screen, path, list, listTexts, byTexture, byText, byTextureInCard, nextTo, byIndex, show, click, after };
  return 'px ready: px.list(), px.listTexts(), px.show(i), px.click(obj)';
})();
```

What each part is for:

| Function | Does |
|---|---|
| `px.list()` | Table of every clickable object: index, label, textures, x, y, w, h |
| `px.listTexts()` | Table of every text drawn on the game |
| `px.show(i or obj)` | Red box over it for 3 s: "is this the one I mean?" |
| `px.byTexture(/re/)` | The one clickable that draws that image |
| `px.byText(/re/, where?)` | The one text that matches (optional extra filter) |
| `px.byTextureInCard(/re/, /cardText/)` | When the same image is used several times |
| `px.nextTo(textObj, 'left' / 'right')` | Blank hit areas next to a text |
| `px.path(obj)` | Its parent names |
| `px.click(obj)` | Clicks its centre |
| `px.after(fn)` | Reads something 0.6 s later (check the click worked) |

---

## 3. Six ways to find an object

Start every time with `px.list()` (and `px.listTexts()` for texts), then pick the way that fits. Best first.

### Way 1: by texture (image name) - best

The image name says what the button is, and its last part says the state:
`spin_normal`, `spin_press`, `turbo_hover`, `buy_bonus_disabled`.

```js
const spin = px.byTexture(/^spin_/);      // any state
px.show(spin);
px.click(spin);
```
Use the start of the name (`/^spin_/`), not the whole name: the state part changes (`_normal` -> `_press` -> `_disabled`).

### Way 2: by the text drawn on it

```js
px.listTexts();                                  // see what texts exist
px.click(px.byText(/^CONFIRM$/i));               // clicking the text's centre hits the button under it
```
Use `^...$` so "BUY" does not also match "BUY BONUS". Several same texts on screen? Add a filter:
`px.byText(/^\$[\d.,]+$/, (t) => px.box(t).y > 400)` = the money text in the lower part.

### Way 3: same image several times (e.g. 3 BUY buttons in the bonus menu)

The image alone is not unique, so add **the card it belongs to**: each BUY sits inside its card, next to the card's
title or price.

```js
const buy = px.byTextureInCard(/^buy$/, /loaded draw/i);    // the BUY of the "LOADED DRAW" card
px.show(buy);
px.click(buy);
```
How it decides: from each BUY it climbs up its parents only while the container still holds that one BUY (= its own
card), and looks for the card text there. Exactly one BUY must match, otherwise it stops with an error.
No title text on the cards? Use the price (`/\$50/`).

### Way 4: blank hit areas ("Graphics", no texture), e.g. - and + around an amount

The game draws the symbol separately and puts an invisible clickable shape on top, so the row has label `Graphics` and
no texture. Identify it by **its neighbour**: the amount text between the two buttons.

```js
px.listTexts();                                                          // find the amount, e.g. "$1.00"
const amount = px.byText(/^\$?\s?[\d,]+(\.\d+)?$/, (t) => px.box(t).y > 440 && px.box(t).y < 490); // narrow to its row
const minus = px.nextTo(amount, 'left');
const plus = px.nextTo(amount, 'right');
px.show(minus); px.show(plus);
```

### Way 5: by label / parent path (when developers named objects)

```js
px.list().forEach((o, i) => console.log(i, px.path(o)));     // e.g. "Root > UI > BuyBonusPopup > Card2 > BuyButton"
const btn = px.clickable().find((o) => /BuyBonusPopup.*Card2/.test(px.path(o)));
```
Very stable when the names exist. In our games most labels are `null` or `Graphics`, so this rarely helps here.

### Way 6: by position - last resort

```js
px.show(13);                 // index from px.list()
px.click(px.byIndex(13));
```
Index and x / y change with the window size, an open popup, a new game version. Use it only to explore, then switch
to ways 1-5.

---

## 4. Make it unique and give it a name

**Unique** = exactly one *visible, clickable* object matches. All `px.by...` functions check this and stop with
"N matches" otherwise. Make the search stricter in this order:

1. texture start (`/^buy_bonus_/`)
2. + its text or its card's text (way 2 / 3)
3. + its neighbour (way 4)
4. + its area of the screen (`where` filter, e.g. only the lower 20 % = the control bar)
5. position only if nothing else exists

**Naming rules** (how GameTest targets are named):

| Rule | Example |
|---|---|
| Name it by what it **does**, not how it looks | `buyBonus`, not `greenButton` |
| camelCase, one word | `betValue`, `plus`, `minus` |
| Keep the texture *base* without state / hash | image `buy_bonus_normal.BivXU...webp` -> base `buy_bonus` |
| The state is a check, not part of the name | `Assert state | Target buyBonus | Value disabled` |
| Text targets keep the prefix | `text:CONFIRM`, `autoplay:25x`, `bet:2` |

How GameTest names the control-bar buttons today (`ControlPanel.buttons()`): it looks only at the bottom 20 % of the
game, then

| Name | Found by |
|---|---|
| `spin` | the biggest object whose texture starts with `spin` |
| `turbo` | texture starts with `turbo` |
| `buyBonus` | texture starts with `buy_bonus` |
| `menu` | the leftmost small button left of spin |
| `autoplay` | the rightmost small button right of spin |
| `betValue` | the object under the bet amount text |
| `plus` / `minus` | blank `Graphics` hit areas left of turbo: upper = plus, lower = minus |

Adding a new name to GameTest (developer task):
1. `src/components/ControlPanel.ts`: add the key to `ButtonKey` and one `make('newName', ...)` line in `buttons()`.
2. `scripts/workbook-tools.cjs`: describe it in `TARGETS` (Help sheet + dropdown).
3. `npm run vocab:export` so the converter knows the new target.

---

## 5. Click and prove it worked

On canvas nothing tells you "element clicked". Always check an **effect**:

```js
const before = amount.text;
px.click(plus);
px.after(() => amount.text).then((now) => console.log(before, '->', now));   // + raises it, - lowers it
```

Other effects to check:

| After clicking | Check |
|---|---|
| a button | its texture changes (`_press`, `_disabled`): `px.textures(obj)` |
| BUY BONUS | the menu's texts appear: `px.texts().some(t => /BUY BONUS/i.test(t.text))` |
| SPIN | a server call: Network tab, `/wallet/play` |
| bet + / - | the amount text changes |

Clicks are ignored while the game is busy (spinning, win animation): click again with the game idle.

---

## 6. The same in Playwright

Save the helper of section 2 as `pixi-helpers.js` next to this code. Playwright loads it into the game frame, finds the
object there, and makes a **real mouse click** with `page.mouse.click` (the iframe offset and scaling come from the
canvas box).

```ts
import fs from 'node:fs';
import path from 'node:path';
import { expect, type Frame, type Page } from '@playwright/test';

const PX = fs.readFileSync(path.join(__dirname, 'pixi-helpers.js'), 'utf8');

/** The game's iframe (the studio page itself is not the game). */
export function gameFrame(page: Page): Frame {
  const f = page.frames().find((fr) => !fr.isDetached() && fr.url().includes('.live.engine.io'));
  if (!f) throw new Error('Game frame (.live.engine.io) not found - is the game open?');
  return f;
}

/** What to look for (the same ways as in the console). Regex parts are written as strings. */
export interface Find {
  texture?: string;   // way 1, e.g. '^spin_'
  text?: string;      // way 2, e.g. '^CONFIRM$'
  card?: string;      // way 3 together with texture, e.g. 'loaded draw'
  nextTo?: string;    // way 4: the text next to the target, e.g. '^\\$[\\d.,]+$'
  side?: 'left' | 'right';
}

/** Finds exactly one object in the game and clicks its centre with the real mouse. */
export async function clickGame(page: Page, find: Find): Promise<void> {
  const frame = gameFrame(page);
  await expect.poll(() => frame.evaluate(() => !!(window as any).__PIXI_APP__?.stage), { message: 'game not ready' }).toBe(true);
  if (!(await frame.evaluate(() => !!(window as any).px))) await frame.evaluate(PX);

  const c = await frame.evaluate((f) => {
    const px = (window as any).px;
    const re = (s?: string) => (s ? new RegExp(s, 'i') : undefined);
    let o;
    if (f.texture && f.card) o = px.byTextureInCard(re(f.texture), re(f.card));
    else if (f.texture) o = px.byTexture(re(f.texture));
    else if (f.nextTo) o = px.nextTo(px.byText(re(f.nextTo)), f.side ?? 'right');
    else if (f.text) o = px.byText(re(f.text));
    else throw new Error('clickGame: give texture, text, card or nextTo');
    return px.centre(o);                       // game units + game size
  }, find);

  const box = await frame.locator('canvas').first().boundingBox();   // where the canvas is on the page
  if (!box) throw new Error('game canvas not visible');
  await page.mouse.click(box.x + (c.cx * box.width) / c.gw, box.y + (c.cy * box.height) / c.gh);
}

/** Every text on the game, joined - for checks. */
export async function gameTexts(page: Page): Promise<string> {
  const frame = gameFrame(page);
  if (!(await frame.evaluate(() => !!(window as any).px))) await frame.evaluate(PX);
  return frame.evaluate(() => (window as any).px.texts().map((t: any) => t.text).join(' | '));
}
```

Use it in a test:

```ts
import { test, expect } from '@playwright/test';
import { clickGame, gameTexts } from './pixiClick';

test('buy the Loaded Draw bonus', async ({ page }) => {
  // ... open the studio and the game first ...
  await clickGame(page, { texture: '^buy_bonus_' });                          // way 1: open the bonus menu
  await expect.poll(() => gameTexts(page)).toMatch(/BUY BONUS/i);             // proof: the menu is open

  await clickGame(page, { nextTo: '^\\$?\\s?[\\d,]+(\\.\\d+)?$', side: 'right' }); // way 4: + next to the amount
  await clickGame(page, { texture: '^buy$', card: 'loaded draw' });            // way 3: the right BUY of three
  await expect.poll(() => gameTexts(page)).toMatch(/CONFIRM/i);
  await clickGame(page, { text: '^CONFIRM$' });                                // way 2
});
```

Notes
- `page.mouse.click` is a real (trusted) click. The console's `px.click` sends synthetic events, which is fine for
  exploring.
- Several money texts on screen? Make the `nextTo` pattern stricter, or find the text with a `where` filter in your own
  `frame.evaluate`.
- Escape regex backslashes in TypeScript strings: `'\\$'`, `'\\d'`.

---

## 7. The same in a GameTest workbook (no code)

GameTest already contains all of this. QA writes rows; the engine does sections 3-5.

| Goal | MainSheet row |
|---|---|
| Click a control-bar button | `MouseClick | buyBonus` (also spin, turbo, menu, autoplay, betValue, plus, minus) |
| Click a text | `MouseClick | text:CONFIRM` |
| Pick a bet in the bet menu | `MouseClick | bet:2` or `SelectBet | Text 2` |
| Autoplay option | `MouseClick | autoplay:25x` |
| Buy a bonus card by mode | `BuyBonus | loaded_draw` |
| Check a button's state | `Assert state | Target buyBonus | Value disabled` |
| Check a popup is open | `Assert popup | Value BUY BONUS` |
| Fixed point (last resort) | `MouseClick | X 690 | Y 223` |

Code path: `actionDispatcher.ts` `dispatch()` -> `resolvePoint()` -> `ControlPanel.button()` / `findText()` ->
`PixiProbe.scene()` (reads `__PIXI_APP__`) -> `ControlPanel.clickAt()` (Playwright click on the canvas).

---

## 8. When it does not work

| You see | Cause | Do |
|---|---|---|
| `__PIXI_APP__` is undefined | Wrong console context, or game still loading | Choose `v1/ ... live.engine.io`; wait for the reels |
| `Identifier 'app' has already been declared` | An old snippet pasted twice | Use the helper of section 2 (safe to paste again) or reload |
| `undefined` after pasting | Normal: the last line only defined things | Call a function, e.g. `px.list()` |
| `N matches - need exactly 1` | The search is not unique | Make it stricter (section 4) |
| Red box in the wrong place | Popup closed / layout changed since you listed | `px.list()` again |
| Click does nothing | Game busy, or a popup covers it | Wait until idle; close the popup |
| Texture names look like `buy_bonus_normal.BivXU...` | Build hash in the file name | Match the start: `/^buy_bonus_/` (the helper already cuts the hash) |
| A game exposes no `__PIXI_APP__` at all | The game does not publish its PixiJS app | Ask the developers for `globalThis.__PIXI_APP__ = app` in test builds; until then only screenshots / fixed points |

Tools that help: **PixiJS DevTools** (Chrome / Edge extension, "PixiJS" tab: scene tree, click an object to highlight
it), **pixi-inspector** (older PixiJS versions), **Spector.js** (shows the images a frame draws, read-only).
