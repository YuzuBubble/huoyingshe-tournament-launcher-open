import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { isNative, nativePlatform } from '../native';
import { store, storedJson } from '../lib/storage';

export type ThemeMode = 'system' | 'light' | 'dark';
export type InterfaceStyle = 'miuix' | 'material';
export type DockStyle = 'floating' | 'docked';
/** 手机版 or 电脑版; auto picks by window size. */
export type LayoutMode = 'auto' | 'phone' | 'desktop';

/** Chromium (Chrome, Edge, Android WebView) is the only engine that renders SVG filters in backdrop-filter. */
export const glassSupported = (() => {
  if (typeof navigator === 'undefined' || typeof CSS === 'undefined') return false;
  const ua = navigator.userAgent;
  const chromium = /Chrome\/(\d+)/.exec(ua);
  return !!chromium && Number(chromium[1]) >= 90 && !/CriOS|FxiOS|Firefox/.test(ua) && CSS.supports('backdrop-filter', 'blur(1px)');
})();
export const blurSupported = typeof CSS !== 'undefined' && (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
export const isAndroid = isNative && nativePlatform === 'android';
export const touchScreen = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const defaults = {
  themeMode: 'system' as ThemeMode,
  style: 'miuix' as InterfaceStyle,
  /** Off, Miuix runs on compose-miuix's stock palette rather than one seeded from `seed`. */
  monet: false,
  seed: '#3482FF',
  /** Dark mode on true black; not offered while Miuix runs on its stock palette. */
  pureBlack: false,
  dock: 'floating' as DockStyle,
  layout: 'auto' as LayoutMode,
  barBlur: blurSupported,
  /** Floating dock only. */
  liquidGlass: glassSupported,
  predictiveBack: true,
  /** Drag a page toward the reading end to go back, as the FlClash drag-back route and SukiSU's 横移返回手势. */
  swipeBack: true,
  illustrations: true,
  sound: true,
  /** Global display scale, as SukiSU-Ultra's 界面缩放. */
  scale: 1,
};
export type Appearance = typeof defaults;

export const appearance = reactive<Appearance>(storedJson('hys-appearance', defaults));
watch(appearance, value => store('hys-appearance', JSON.stringify(value)), { deep: true });

// SukiSU-Ultra's key colours (theme/Colors.kt), plus compose-miuix's own blue first.
export const seedColors = [
  { value: '#3482FF', name: 'Miuix 蓝' }, { value: '#F44336', name: '红' }, { value: '#E91E63', name: '粉' },
  { value: '#9C27B0', name: '紫' }, { value: '#673AB7', name: '深紫' }, { value: '#3F51B5', name: '靛蓝' },
  { value: '#2196F3', name: '蓝' }, { value: '#00BCD4', name: '青' }, { value: '#009688', name: '蓝绿' },
  { value: '#4FAF50', name: '绿' }, { value: '#FFC107', name: '琥珀' }, { value: '#FF9800', name: '橙' },
  { value: '#795548', name: '棕' }, { value: '#607D8F', name: '蓝灰' }, { value: '#FF9CA8', name: '樱花' },
];

const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
const systemDark = ref(!!darkQuery?.matches);
darkQuery?.addEventListener('change', event => { systemDark.value = event.matches; });
export const dark = computed(() => appearance.themeMode === 'dark' || (appearance.themeMode === 'system' && systemDark.value));
/** Miuix without Monet keeps compose-miuix's stock palette; the colour grid and pure black do not apply. */
export const stockMiuix = computed(() => appearance.style === 'miuix' && !appearance.monet);
export const glassActive = computed(() => appearance.liquidGlass && glassSupported && appearance.dock === 'floating');

// The desktop layout (a sidebar, side columns, drawers and centred sheets) suits a window at least 960 wide and 560
// tall, so a phone turned sideways keeps the phone layout. 电脑版 forces it; below 720 it still falls back.
const roomyQuery = typeof matchMedia === 'function' ? matchMedia('(min-width: 960px) and (min-height: 560px)') : null;
const usableQuery = typeof matchMedia === 'function' ? matchMedia('(min-width: 720px)') : null;
const roomy = ref(!!roomyQuery?.matches);
const usable = ref(!!usableQuery?.matches);
roomyQuery?.addEventListener('change', event => { roomy.value = event.matches; });
usableQuery?.addEventListener('change', event => { usable.value = event.matches; });
export const desktop = computed(() => appearance.layout === 'desktop' ? usable.value : appearance.layout === 'auto' && roomy.value);

export type Palette = Record<string, string>;

// compose-miuix lightColorScheme / darkColorScheme (miuix-ui theme/Colors.kt), every role the components read.
// Fills (switches, checkboxes, progress) keep Miuix's exact hues. Roles that carry text are the same hues moved in
// tone until they reach WCAG AA (4.5:1) on the surfaces they sit on: primaryText and errorText for coloured text,
// primaryFill under white button labels, and darker section, field label and on-container colours.
const miuixLight: Palette = {
  surface: '#F7F7F7', card: '#FFFFFF', dialog: '#FFFFFF', onSurface: '#000000', summary: '#00000099', actions: '#00000066',
  secondaryText: '#000000CC', section: '#696E84', primary: '#3482FF', primaryText: '#2A68CC', primaryFill: '#2D71DE', onPrimary: '#FFFFFF',
  primaryDisabled: '#C2D9FF', onPrimaryDisabled: '#FFFFFF', button: '#F0F0F0', onButton: '#303030', buttonDisabled: '#F2F2F2', onButtonDisabled: '#B2B2B2',
  field: '#F0F0F0', fieldLabel: '#6C6C6C', trackOff: '#E6E6E6', thumbOff: '#FFFFFF', trackDisabled: '#F0F0F0',
  tint: '#EAF2FF', onTint: '#2A68CC', error: '#E94634', errorText: '#BA382A', onError: '#FFFFFF', errorContainer: '#F8E2E2', onErrorContainer: '#BA382A',
  warningContainer: '#FFF0DB', onWarningContainer: '#916215', successContainer: '#DFFAE4', onSuccessContainer: '#1F773B',
  divider: '#E0E0E0', outline: '#D9D9D9', high: '#E8E8E8', highest: '#E8E8E8', dim: '#0000004D',
};
const miuixDark: Palette = {
  surface: '#000000', card: '#242424', dialog: '#242424', onSurface: '#F2F2F2', summary: '#FFFFFF80', actions: '#FFFFFF66',
  secondaryText: '#FFFFFFCC', section: '#8F95AB', primary: '#277AF7', primaryText: '#70A7FA', primaryFill: '#2470E3', onPrimary: '#FFFFFF',
  primaryDisabled: '#253E64', onPrimaryDisabled: '#677893', button: '#434343', onButton: '#D9D9D9', buttonDisabled: '#404040', onButtonDisabled: '#707170',
  field: '#434343', fieldLabel: '#B2B2B2', trackOff: '#505050', thumbOff: '#FFFFFF', trackDisabled: '#3F3F3F',
  tint: '#2B3B54', onTint: '#73A5FF', error: '#F12522', errorText: '#F45553', onError: '#FFFFFF', errorContainer: '#310808', onErrorContainer: '#F45553',
  warningContainer: '#3E2F1B', onWarningContainer: '#F5A623', successContainer: '#1A3825', onSuccessContainer: '#36D167',
  divider: '#393939', outline: '#404040', high: '#242424', highest: '#2D2D2D', dim: '#00000099',
};

// Monet and Material palettes come from material-color-utilities, loaded only once a style needs them.
type Seeder = (seed: string, isDark: boolean, pureBlack: boolean) => Palette;
const seeder = shallowRef<Seeder | null>(null);
let loading: Promise<void> | null = null;
export function loadSeeder() {
  return loading ??= import('../lib/monet').then(module => { seeder.value = module.seeded; });
}
watch(stockMiuix, stock => { if (!stock) void loadSeeder(); }, { immediate: true });

export const palette = computed<Palette>(() => stockMiuix.value || !seeder.value
  ? (dark.value ? miuixDark : miuixLight)
  : seeder.value(appearance.seed, dark.value, appearance.pureBlack));

/** Previews the stock or seeded palette for a style choice without applying it. */
export function previewPalette(style: InterfaceStyle, monet = appearance.monet) {
  if (style === 'miuix' && !monet) return dark.value ? miuixDark : miuixLight;
  if (!seeder.value) { void loadSeeder(); return dark.value ? miuixDark : miuixLight; }
  return seeder.value(appearance.seed, dark.value, appearance.pureBlack);
}

const cssName = (role: string) => '--' + role.replace(/[A-Z]/g, c => '-' + c.toLowerCase());

export function applyAppearance() {
  const root = document.documentElement;
  for (const [role, value] of Object.entries(palette.value)) root.style.setProperty(cssName(role), value);
  root.style.setProperty('--ui-scale', String(appearance.scale));
  root.dataset.ui = appearance.style;
  root.dataset.theme = dark.value ? 'dark' : 'light';
  root.dataset.dock = appearance.dock;
  root.dataset.layout = desktop.value ? 'desktop' : 'phone';
  root.dataset.blur = String(appearance.barBlur && blurSupported);
  root.dataset.glass = String(glassActive.value);
  root.dataset.art = String(appearance.illustrations);
  root.style.colorScheme = dark.value ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette.value.surface!);
}

watch([palette, () => ({ ...appearance }), glassActive, desktop], applyAppearance, { deep: true });
