import { execSync } from 'node:child_process';

/** The primary screen as a browser sees it: usable area in page pixels, and Windows scaling (1.5 = 150%). */
export interface ScreenInfo {
  width: number;
  height: number;
  scale: number;
}

let cached: ScreenInfo | null | undefined;

/**
 * Reads the screen once per run (Windows only; null elsewhere or if it can't be read).
 * Used to fill the screen in browsers that have no real "maximize" (Firefox, WebKit).
 */
export function screenInfo(): ScreenInfo | null {
  if (cached !== undefined) return cached;
  cached = null;
  if (process.platform !== 'win32') return cached;
  try {
    const out = execSync(
      'powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; $s=[System.Windows.Forms.Screen]::PrimaryScreen; $v=Get-CimInstance Win32_VideoController | Select-Object -First 1; \'{0} {1} {2} {3}\' -f $s.WorkingArea.Width,$s.WorkingArea.Height,$s.Bounds.Width,$v.CurrentHorizontalResolution"',
      { encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const [w, h, logical, physical] = out.trim().split(/\s+/).map(Number);
    if (w > 0 && h > 0) cached = { width: w, height: h, scale: physical > 0 && logical > 0 ? Math.round((physical / logical) * 100) / 100 : 1 };
  } catch {
    cached = null;
  }
  return cached;
}
