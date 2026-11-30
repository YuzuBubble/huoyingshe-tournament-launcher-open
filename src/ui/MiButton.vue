<script setup lang="ts">
import Icon from './Icon.vue';
import type { IconName } from './icons';

// compose-miuix TextButton: ≥58×40dp, 16dp squircle, 13×16dp padding, 17sp text; default on secondaryVariant,
// primary on primary, each with its own disabled pair. Material draws M3's 40dp pill buttons instead.
withDefaults(defineProps<{
  variant?: 'default' | 'primary' | 'danger' | 'tint' | 'text'; icon?: IconName; trailingIcon?: IconName;
  wide?: boolean; small?: boolean; loading?: boolean; type?: 'button' | 'submit';
}>(), { variant: 'default', wide: false, small: false, loading: false, type: 'button' });
</script>

<template>
  <button :type="type" class="button squircle pressable" :class="[variant, { wide, small, loading }]">
    <Icon v-if="icon" :name="icon" :size="small ? 18 : 20" />
    <span class="label"><slot /></span>
    <Icon v-if="trailingIcon" :name="trailingIcon" :size="small ? 16 : 18" />
    <span v-if="loading" class="spinner" aria-hidden="true" />
  </button>
</template>

<style scoped>
.button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 58px; min-height: var(--button-min-h); padding: var(--button-pad);
  border-radius: var(--r-button); font-size: var(--t-main); line-height: 1.3; text-align: center; background: var(--button); color: var(--on-button); transition: background-color .2s, color .2s; }
.label { min-width: 0; overflow-wrap: anywhere; }
.wide { width: 100%; }
.small { min-height: 34px; padding: 7px 14px; font-size: var(--t-body2); border-radius: 12px; }
.primary { background: var(--primary-fill); color: var(--on-primary); }
.danger { background: var(--error-container); color: var(--on-error-container); }
.tint { background: var(--tint); color: var(--on-tint); }
.text { background: transparent; color: var(--primary-text); min-width: 0; padding-left: 8px; padding-right: 8px; }
.button:disabled { background: var(--button-disabled); color: var(--on-button-disabled); }
.primary:disabled { background: var(--primary-disabled); color: var(--on-primary-disabled); }
.text:disabled { background: transparent; color: var(--on-button-disabled); }
.spinner { width: 16px; height: 16px; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
[data-ui="material"] .button { font-size: var(--t-body2); font-weight: var(--w-medium); letter-spacing: .01em; }
[data-ui="material"] .button.default { background: var(--tint); color: var(--on-tint); }
[data-ui="material"] .button.small { border-radius: 16px; }
</style>
