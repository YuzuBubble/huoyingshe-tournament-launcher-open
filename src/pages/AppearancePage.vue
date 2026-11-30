<script setup lang="ts">
import { computed } from 'vue';
import StylePreview from '../components/StylePreview.vue';
import { appearance, blurSupported, dark, desktop, glassActive, glassSupported, isAndroid, palette, previewPalette, seedColors, stockMiuix, touchScreen,
  type InterfaceStyle } from '../stores/appearance';
import Card from '../ui/Card.vue';
import Cell from '../ui/Cell.vue';
import Icon from '../ui/Icon.vue';
import Scaffold from '../ui/Scaffold.vue';
import Slider from '../ui/Slider.vue';
import SmallTitle from '../ui/SmallTitle.vue';
import SwitchCell from '../ui/SwitchCell.vue';
import TabRow from '../ui/TabRow.vue';

// The FlClash PR's theme page and SukiSU-Ultra's colour page: a live preview, the interface style (Material / Miuix),
// theme mode, Monet (Miuix only; off keeps the stock palette and hides the colour grid and pure black), the bar, and
// the effects: bar blur, liquid glass (floating bar only), predictive back and swipe back.
const styles: { value: InterfaceStyle; label: string }[] = [{ value: 'miuix', label: 'Miuix' }, { value: 'material', label: 'Material' }];
const glassSummary = computed(() => !glassSupported ? '当前浏览器不支持；Android App 与 Chromium 内核浏览器可用'
  : appearance.dock !== 'floating' ? '仅悬浮底栏可用' : '启用悬浮底栏的液态玻璃效果');
const scaleLabel = computed(() => `${Math.round(appearance.scale * 100)}%`);
const layoutSummary = computed(() => {
  if (appearance.layout === 'phone') return '始终使用手机版：底栏导航，单栏内容';
  if (appearance.layout === 'desktop') return desktop.value ? '始终使用电脑版：侧边栏导航，双栏内容，次级页面从右侧打开' : '窗口宽度不足 720，暂时使用手机版';
  return `按窗口大小自动选择，当前为${desktop.value ? '电脑版' : '手机版'}`;
});
</script>

<template>
  <Scaffold title="外观" backable>
    <div class="live">
      <div class="live-frame"><StylePreview :ui-style="appearance.style" :palette="palette" :dock="appearance.dock" :glass="glassActive" large /></div>
    </div>

    <SmallTitle text="界面风格" />
    <Card pad>
      <div class="choices" role="radiogroup" aria-label="界面风格">
        <button v-for="choice in styles" :key="choice.value" type="button" role="radio" class="choice" :class="{ on: appearance.style === choice.value }"
          :aria-checked="appearance.style === choice.value" @click="appearance.style = choice.value">
          <StylePreview :ui-style="choice.value" :palette="previewPalette(choice.value)" :dock="appearance.dock" :glass="glassActive" />
          <span class="choice-label"><Icon v-if="appearance.style === choice.value" name="check" :size="16" :stroke="2.4" />{{ choice.label }}</span>
        </button>
      </div>
    </Card>

    <SmallTitle text="颜色" />
    <Card>
      <div class="mode"><TabRow v-model="appearance.themeMode" label="主题模式" :options="[{ value: 'system', label: '跟随系统' }, { value: 'light', label: '浅色' }, { value: 'dark', label: '深色' }]" /></div>
      <SwitchCell v-if="appearance.style === 'miuix'" v-model="appearance.monet" title="启用 Monet 颜色" summary="使用主题色代替 Miuix 默认配色" />
      <div v-if="!stockMiuix" class="swatches" role="radiogroup" aria-label="主题色">
        <button v-for="color in seedColors" :key="color.value" type="button" role="radio" class="swatch" :aria-checked="appearance.seed === color.value"
          :aria-label="color.name" :title="color.name" :style="{ '--swatch': color.value }" @click="appearance.seed = color.value">
          <Icon v-if="appearance.seed === color.value" name="check" :size="18" :stroke="2.6" />
        </button>
      </div>
      <SwitchCell v-model="appearance.pureBlack" title="纯黑" :summary="stockMiuix ? 'Miuix 默认配色已是纯黑背景' : dark ? '深色模式使用纯黑背景' : '在深色模式下生效'" :disabled="stockMiuix" />
    </Card>

    <SmallTitle text="布局" />
    <Card>
      <div class="mode"><TabRow v-model="appearance.layout" label="布局" :options="[{ value: 'auto', label: '自动' }, { value: 'phone', label: '手机版' }, { value: 'desktop', label: '电脑版' }]" /></div>
      <p class="mode-note">{{ layoutSummary }}</p>
    </Card>

    <SmallTitle text="底栏" />
    <Card>
      <div class="mode"><TabRow v-model="appearance.dock" label="底栏样式" :options="[{ value: 'floating', label: '悬浮底栏' }, { value: 'docked', label: '固定底栏' }]" /></div>
      <p v-if="desktop" class="mode-note">手机版生效；电脑版使用侧边栏</p>
    </Card>

    <SmallTitle text="界面效果" />
    <Card>
      <SwitchCell v-model="appearance.barBlur" title="模糊顶栏和底栏" :summary="blurSupported ? '启用顶栏和底栏的模糊效果' : '当前浏览器不支持背景模糊'" :disabled="!blurSupported" />
      <SwitchCell v-model="appearance.liquidGlass" title="液态玻璃" :summary="glassSummary" :disabled="!glassSupported || appearance.dock !== 'floating'" />
      <SwitchCell v-if="isAndroid" v-model="appearance.predictiveBack" title="预测性返回手势" summary="返回手势进行时预览上一页" />
      <SwitchCell v-if="touchScreen" v-model="appearance.swipeBack" title="横移返回手势" summary="在页面上向右滑动返回上一页" />
    </Card>

    <SmallTitle text="其他" />
    <Card>
      <SwitchCell v-model="appearance.illustrations" title="装饰背景" summary="登录页、赛事入口、队伍页和对阵卡使用装饰背景" />
      <SwitchCell v-model="appearance.sound" title="提示音" summary="轮到你且邀请码送达时播放提示音" />
      <Cell title="界面缩放" summary="调整全局显示比例" :value="scaleLabel">
        <template #below><div class="scale"><Slider v-model="appearance.scale" :min="0.8" :max="1.1" :step="0.05" label="界面缩放" :key-points="[0.8, 0.9, 1, 1.1]" /></div></template>
      </Cell>
    </Card>
  </Scaffold>
</template>

<style scoped>
.live { display: flex; justify-content: center; padding: 8px 0 20px; }
.live-frame { width: 168px; }
.choices { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.choice { display: grid; gap: 10px; justify-items: center; padding: 6px; border-radius: 18px; box-shadow: inset 0 0 0 2px transparent; transition: box-shadow .2s; }
.choice.on { box-shadow: inset 0 0 0 2px var(--primary); }
.choice :deep(.preview) { max-width: 120px; }
.choice-label { display: inline-flex; align-items: center; gap: 4px; font-size: var(--t-body2); font-weight: var(--w-medium); color: var(--summary); }
.choice.on .choice-label { color: var(--primary-text); }
.mode { padding: 12px 16px; }
.mode-note { font-size: var(--t-footnote1); color: var(--summary); line-height: 1.5; padding: 0 16px 14px; margin-top: -4px; }
.swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(40px, 1fr)); gap: 12px; padding: 8px 16px 16px; }
.swatch { width: 40px; height: 40px; border-radius: 50%; background: var(--swatch); display: grid; place-items: center; color: #fff; justify-self: center;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, .08); transition: transform .15s; }
.swatch[aria-checked="true"] { box-shadow: 0 0 0 3px var(--card), 0 0 0 5px var(--swatch); }
.swatch:active { transform: scale(.9); }
.scale { padding-top: 12px; }
</style>
