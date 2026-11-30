import { argbFromHex, hexFromArgb, Hct, MaterialDynamicColors, SchemeTonalSpot } from '@material/material-color-utilities';
import { alpha, mix } from './color';

// Loaded on demand: the stock Miuix palette never needs it.
type Role = 'primary' | 'onPrimary' | 'secondaryContainer' | 'onSecondaryContainer' | 'tertiaryContainer' | 'onTertiaryContainer'
  | 'primaryContainer' | 'onPrimaryContainer' | 'error' | 'onError' | 'errorContainer' | 'onErrorContainer' | 'surface' | 'onSurface'
  | 'surfaceContainer' | 'surfaceContainerHigh' | 'surfaceContainerHighest' | 'onSurfaceVariant' | 'outline' | 'outlineVariant';

/**
 * A Material 3 tonal-spot scheme from the seed (Android Monet's and Flutter fromSeed's algorithm), mapped onto the
 * Miuix roles the way compose-miuix's MonetMapping does: secondary → outlineVariant, buttons on surfaceContainerHigh,
 * SmallTitle and accents on primary, summaries on onSurfaceVariant, dividers on outlineVariant.
 */
export function seeded(seed: string, isDark: boolean, pureBlack: boolean): Record<string, string> {
  const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(seed)), isDark, 0);
  const colors = new MaterialDynamicColors();
  const role = (name: Role) => hexFromArgb(colors[name].call(colors).getArgb(scheme));
  const surface = pureBlack && isDark ? '#000000' : role('surface');
  const card = pureBlack && isDark ? mix(role('surfaceContainer'), '#000000', 0.6) : role('surfaceContainer');
  const onSurface = role('onSurface');
  const primary = role('primary');
  return {
    surface, card, dialog: role('surfaceContainerHigh'), onSurface, summary: role('onSurfaceVariant'),
    actions: alpha(role('onSurfaceVariant'), 0.7), secondaryText: alpha(onSurface, 0.8), section: primary,
    primary, primaryText: primary, primaryFill: primary, onPrimary: role('onPrimary'), primaryDisabled: alpha(onSurface, 0.12), onPrimaryDisabled: alpha(onSurface, 0.38),
    button: role('surfaceContainerHigh'), onButton: onSurface, buttonDisabled: alpha(onSurface, 0.12), onButtonDisabled: alpha(onSurface, 0.38),
    field: role('surfaceContainerHighest'), fieldLabel: role('onSurfaceVariant'),
    trackOff: role('outlineVariant'), thumbOff: alpha(onSurface, 0.38), trackDisabled: alpha(onSurface, 0.12),
    tint: role('secondaryContainer'), onTint: role('onSecondaryContainer'),
    error: role('error'), errorText: role('error'), onError: role('onError'), errorContainer: role('errorContainer'), onErrorContainer: role('onErrorContainer'),
    warningContainer: role('tertiaryContainer'), onWarningContainer: role('onTertiaryContainer'),
    successContainer: role('primaryContainer'), onSuccessContainer: role('onPrimaryContainer'),
    divider: role('outlineVariant'), outline: role('outline'), high: role('surfaceContainerHigh'), highest: role('surfaceContainerHighest'),
    dim: isDark ? '#00000099' : '#0000004D',
  };
}
