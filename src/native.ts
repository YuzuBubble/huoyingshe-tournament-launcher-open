import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export const nativePlatform = Capacitor.getPlatform();
export const isNative = Capacitor.isNativePlatform();

export interface NativeStatus {
  platform?: string;
  accessibilityEnabled?: boolean;
  serviceConnected?: boolean;
  configured?: boolean;
  config?: {
    gamePackage?: string; launchUrl?: string; launchUrlVerified?: boolean;
    screenWidth?: number; screenHeight?: number;
    coordinates?: Partial<Record<'invite' | 'copy' | 'start' | 'dismiss', { x: number; y: number }>>;
  };
  display?: { width: number; height: number };
  controller?: {
    running: boolean; connected?: boolean; connectionState?: 'stopped' | 'connecting' | 'warming' | 'ready' | 'disconnected';
    lastPollAt?: number; warmupRemainingSeconds?: number; lastError?: string; lastAction?: string; stage?: string; eventId?: string | null;
  };
  calibration?: { running: boolean; completed?: boolean; message?: string };
}

export const GameControl = registerPlugin<{
  getStatus(): Promise<NativeStatus>;
  configure(settings: Record<string, unknown>): Promise<unknown>;
  setClipboard(options: { text: string }): Promise<void>;
  readClipboard(): Promise<{ text: string }>;
  openGame(options: { packageName?: string; url?: string }): Promise<{ opened?: boolean; manualRequired?: boolean } | undefined>;
  openAccessibilitySettings(): Promise<void>;
  getInstalledGames(options?: { includeAll?: boolean }): Promise<{ apps: { packageName: string; label: string; matched: boolean }[]; matched: boolean }>;
  startCalibration(options: { gamePackage: string; includeDismiss?: boolean }): Promise<unknown>;
  cancelCalibration(): Promise<void>;
  captureInvitation(): Promise<{ text: string; copiedAt: number; ageSeconds: number; freshnessVerified: false }>;
  startController(options: { serverUrl: string; token: string; eventId: string; deviceId: string }): Promise<unknown>;
  stopController(): Promise<unknown>;
  cancel(): Promise<void>;
}>('GameControl');

/** Progress of Android's predictive back gesture, as reported by androidx BackEventCompat. */
export interface BackGestureEvent { progress: number; swipeEdge: number; touchX: number; touchY: number }

/**
 * Hands Android's back gesture to the web layer while something can be popped. Disabled, the
 * system keeps back for itself, so the root page plays Android's back-to-home animation.
 */
export const BackGesture = registerPlugin<{
  setEnabled(options: { enabled: boolean }): Promise<void>;
  addListener(event: 'backStarted' | 'backProgressed', listener: (event: BackGestureEvent) => void): Promise<PluginListenerHandle>;
  addListener(event: 'backCancelled' | 'backInvoked', listener: () => void): Promise<PluginListenerHandle>;
}>('BackGesture');

export const hasBackGesture = isNative && nativePlatform === 'android' && Capacitor.isPluginAvailable('BackGesture');

export async function writeClipboard(text: string) {
  if (isNative) { await GameControl.setClipboard({ text }); return; }
  if (!navigator.clipboard?.writeText) throw new Error('当前浏览器不支持自动复制，请长按邀请码选择并复制；手机 App 支持系统剪贴板');
  await navigator.clipboard.writeText(text);
}

/** WebKit requires write() in the click handler, but allows the ClipboardItem's data to resolve after a fresh server check. */
export function canWriteDeferredClipboard() {
  return !isNative && !!navigator.clipboard?.write && typeof ClipboardItem !== 'undefined';
}

export async function writeFreshClipboard(resolveText: () => Promise<string>) {
  // Queue the check so write() itself happens before the first asynchronous boundary in the user's click.
  let preparationError: unknown;
  const text = Promise.resolve().then(resolveText).catch(error => { preparationError = error; throw error; });
  const data = text.then(value => new Blob([value], { type: 'text/plain' }));
  // A browser may reject write() before it consumes the item; still observe data's rejection.
  void data.catch(() => {});
  try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': data })]); }
  catch (error) {
    // WebKit replaces a rejected item's reason with a generic AbortError. Keep the actionable validation reason.
    throw preparationError ?? error;
  }
  return text;
}

export async function readClipboard() {
  return isNative ? (await GameControl.readClipboard()).text : navigator.clipboard.readText();
}
