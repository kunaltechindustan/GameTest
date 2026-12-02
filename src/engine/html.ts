import type { FrameLocator, Locator, Page } from '@playwright/test';
import { env } from '../../config/env';

/**
 * Master methods for normal HTML elements (studio page: menus, buttons, inputs; or HTML
 * inside the game iframe with the "game:" prefix). Every method waits for the element
 * to be visible and usable.
 *
 * Target syntax (MainSheet > Target):
 *   Screen                      visible name: button / menu item / link / tab / option / input label / text
 *   role:button|Minimize        ARIA role + name            role:menuitem|Replay
 *   css:.play-modal button      CSS selector
 *   id:search                   element id
 *   testid:play-button          data-testid
 *   label:Search games          form field by its label
 *   placeholder:Search games    input by its placeholder
 *   text:Play Game              exact visible text
 *   game:Close                  any of the above, inside the game iframe (e.g. game:role:button|Close)
 */

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Name match: exact, or the start of the name followed by a space/bracket ("Laptop" matches "Laptop (1024×576)"). */
const startsWith = (name: string) => new RegExp(`^\\s*${esc(name.trim())}(\\s|\\(|$)`, 'i');

const ROLES = ['button', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'link', 'tab', 'option', 'checkbox', 'radio', 'switch', 'combobox', 'searchbox', 'textbox'] as const;

function scopeOf(page: Page, target: string): { scope: Page | FrameLocator; rest: string } {
  const t = target.trim();
  if (/^game:/i.test(t)) return { scope: page.locator('iframe[src*=".live.engine.io/"]').contentFrame(), rest: t.slice(5).trim() };
  return { scope: page, rest: t };
}

/** Locator for an HTML Target (see syntax above); the first visible match. */
export function htmlLocator(page: Page, target: string): Locator {
  const { scope, rest } = scopeOf(page, target);
  const m = rest.match(/^(role|css|id|testid|label|placeholder|text):(.*)$/i);
  let loc: Locator;
  if (m) {
    const v = m[2].trim();
    switch (m[1].toLowerCase()) {
      case 'role': {
        const [role, name] = v.split('|').map((s) => s.trim());
        loc = scope.getByRole(role as any, name ? { name: startsWith(name) } : {});
        break;
      }
      case 'css':
        loc = scope.locator(v);
        break;
      case 'id':
        loc = scope.locator(`[id="${v.replace(/"/g, '\\"')}"]`);
        break;
      case 'testid':
        loc = scope.getByTestId(v);
        break;
      case 'label':
        loc = scope.getByLabel(v);
        break;
      case 'placeholder':
        loc = scope.getByPlaceholder(v);
        break;
      default:
        loc = scope.getByText(v, { exact: true });
    }
  } else {
    // plain visible name: try the usual clickable roles, then labels, then exact text
    loc = ROLES.map((r) => scope.getByRole(r, { name: startsWith(rest) })).reduce((a, b) => a.or(b));
    loc = loc.or(scope.getByLabel(rest, { exact: true })).or(scope.getByText(rest, { exact: true }));
  }
  return loc.filter({ visible: true }).first();
}

async function ready(loc: Locator, target: string): Promise<Locator> {
  try {
    await loc.waitFor({ state: 'visible', timeout: env.actionTimeoutMs });
  } catch {
    throw new Error(`HTML element "${target}" not found / not visible (see Help > HTML targets)`);
  }
  return loc;
}

/** Clicks an HTML element. */
export async function htmlClick(page: Page, target: string): Promise<string> {
  const loc = await ready(htmlLocator(page, target), target);
  const name = ((await loc.getAttribute('aria-label')) || (await loc.innerText().catch(() => '')) || target).trim().split('\n')[0];
  await loc.click();
  return `clicked "${name}"`;
}

/**
 * Picks an option: a native <select> by its label, or a custom menu/dropdown
 * (click the trigger, then the option whose name starts with the text).
 * Returns the full name of the option picked, e.g. "Laptop (1024×576)".
 */
export async function htmlSelect(page: Page, target: string, option: string): Promise<string> {
  const trigger = await ready(htmlLocator(page, target), target);
  if (await trigger.evaluate((e) => e.tagName === 'SELECT')) {
    const labels = await trigger.locator('option').allInnerTexts();
    const label = labels.find((l) => startsWith(option).test(l));
    if (!label) throw new Error(`"${target}" has no option "${option}" (options: ${labels.join(', ')})`);
    await trigger.selectOption({ label });
    return label.trim();
  }
  await trigger.click();
  const { scope } = scopeOf(page, target);
  const opt = (['menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'radio', 'tab'] as const)
    .map((r) => scope.getByRole(r, { name: startsWith(option) }))
    .reduce((a, b) => a.or(b))
    .or(scope.getByText(startsWith(option)))
    .filter({ visible: true })
    .first();
  try {
    await opt.waitFor({ state: 'visible', timeout: env.actionTimeoutMs });
  } catch {
    await page.keyboard.press('Escape').catch(() => undefined);
    throw new Error(`"${target}" opened, but no option "${option}" was found`);
  }
  const full = ((await opt.innerText()) || option).trim();
  await opt.click();
  return full;
}

/** Types into an input (replacing what is there). */
export async function htmlFill(page: Page, target: string, text: string): Promise<string> {
  const loc = await ready(htmlLocator(page, target), target);
  await loc.fill(text);
  return `typed "${text}"`;
}

/** State of an HTML element for the "html" Assert. */
export async function htmlState(page: Page, target: string): Promise<{ visible: boolean; enabled: boolean; text: string }> {
  const loc = htmlLocator(page, target);
  const visible = await loc.isVisible().catch(() => false);
  if (!visible) return { visible, enabled: false, text: '' };
  return { visible, enabled: await loc.isEnabled().catch(() => false), text: ((await loc.innerText().catch(() => '')) || (await loc.inputValue().catch(() => ''))).trim() };
}
