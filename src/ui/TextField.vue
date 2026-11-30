<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useId, watch } from 'vue';

// compose-miuix TextField: a 16dp squircle on secondaryContainer with 16dp padding and 17sp text. Empty, its label
// sits inline at 17sp medium; with text it floats to 10sp and the text drops 8dp. Focus draws a 2dp primary border.
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{
  label: string; type?: string; multiline?: boolean; rows?: number; help?: string; error?: string; disabled?: boolean; mono?: boolean;
}>(), { type: 'text', multiline: false, rows: 3, disabled: false, mono: false });
const model = defineModel<string | number | null>({ default: '' });
const id = useId();
const focused = ref(false);
const input = ref<HTMLInputElement | HTMLTextAreaElement | null>(null);
const filled = computed(() => model.value !== '' && model.value !== null && model.value !== undefined);

function resize() {
  const element = input.value;
  if (!props.multiline || !element) return;
  element.style.height = 'auto';
  element.style.height = `${Math.max(element.scrollHeight, props.rows * 24)}px`;
}
watch(model, () => nextTick(resize));
onMounted(resize);
function focus() { input.value?.focus(); }
defineExpose({ focus });
</script>

<template>
  <div class="field-wrap">
    <div class="field squircle" :class="{ filled, focused, multiline, disabled, invalid: !!error }" @click="focus">
      <span :id="`${id}-label`" class="label">{{ label }}</span>
      <textarea v-if="multiline" ref="input" v-model="model" v-bind="$attrs" :rows="rows" :disabled="disabled" :aria-labelledby="`${id}-label`"
        :aria-describedby="help || error ? `${id}-help` : undefined" :class="{ mono }" @focus="focused = true" @blur="focused = false" @input="resize" />
      <input v-else ref="input" v-model="model" v-bind="$attrs" :type="type" :disabled="disabled" :aria-labelledby="`${id}-label`"
        :aria-describedby="help || error ? `${id}-help` : undefined" :class="{ mono }" @focus="focused = true" @blur="focused = false" />
      <span v-if="$slots.trailing" class="trailing" @click.stop><slot name="trailing" /></span>
    </div>
    <p v-if="error || help" :id="`${id}-help`" class="help" :class="{ error: !!error }">{{ error || help }}</p>
  </div>
</template>

<style scoped>
.field-wrap { display: grid; gap: 6px; min-width: 0; }
.field { position: relative; display: flex; align-items: center; min-height: 56px; border-radius: var(--r-field); background: var(--field); padding: 0 16px; cursor: text;
  box-shadow: inset 0 0 0 0 var(--primary); transition: box-shadow .2s var(--ease-out); }
.field.focused { box-shadow: inset 0 0 0 2px var(--primary); }
.field.invalid { box-shadow: inset 0 0 0 2px var(--error); }
.label { position: absolute; left: 16px; right: 16px; top: 50%; transform: translateY(-50%); font-size: var(--t-main); font-weight: var(--w-medium); color: var(--field-label);
  pointer-events: none; transition: transform .2s var(--ease-out), font-size .2s var(--ease-out), top .2s var(--ease-out); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.filled .label { top: 10px; transform: none; font-size: 10px; }
.multiline { align-items: stretch; }
.multiline .label { top: 16px; transform: none; }
.multiline.filled .label { top: 8px; }
input, textarea { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font-size: var(--t-main); color: var(--on-surface); padding: 16px 0; line-height: 1.45; }
.filled input { padding: 24px 0 8px; }
textarea { resize: none; padding: 16px 0; min-height: 72px; }
.filled textarea { padding-top: 24px; }
.mono { font-family: var(--mono); font-size: var(--t-body2); }
/* iPhone otherwise zooms a focused 14px URL/code field and leaves the page enlarged. */
@media (hover: none) and (pointer: coarse) {
  input, textarea, .mono { font-size: max(16px, var(--t-main)); }
}
input::-webkit-inner-spin-button, input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
input[type="number"] { -moz-appearance: textfield; appearance: textfield; }
.trailing { display: flex; align-items: center; gap: 4px; margin-left: 8px; }
.disabled { opacity: .55; cursor: default; }
.help { font-size: var(--t-footnote1); color: var(--summary); padding: 0 16px; line-height: 1.5; overflow-wrap: anywhere; }
.help.error { color: var(--error-text); }
[data-ui="material"] .field { border-radius: 4px 4px 0 0; box-shadow: inset 0 -1px 0 var(--summary); }
[data-ui="material"] .field.focused { box-shadow: inset 0 -2px 0 var(--primary); }
[data-ui="material"] .field.invalid { box-shadow: inset 0 -2px 0 var(--error); }
[data-ui="material"] .label { font-weight: 400; font-size: var(--t-body1); }
[data-ui="material"] .focused .label { top: 10px; transform: none; font-size: 12px; color: var(--primary-text); }
[data-ui="material"] .filled .label { font-size: 12px; }
[data-ui="material"] .focused input { padding: 24px 0 8px; }
</style>
