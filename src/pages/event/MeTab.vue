<script setup lang="ts">
import AppSection from '../../components/settings/AppSection.vue';
import GameSection from '../../components/settings/GameSection.vue';
import HostSection from '../../components/settings/HostSection.vue';
import { formatName, roleName } from '../../lib/format';
import { back } from '../../nav/navigator';
import { snapshot } from '../../stores/event';
import { isCup, manualEvent, owner, cupSeriesLabel, tournament } from '../../stores/round';
import Card from '../../ui/Card.vue';
import Cell from '../../ui/Cell.vue';
import DeskSide from '../../ui/DeskSide.vue';
import Scaffold from '../../ui/Scaffold.vue';
import SmallTitle from '../../ui/SmallTitle.vue';
</script>

<template>
  <Scaffold :title="owner && !manualEvent ? '房主设备' : '我的'">
    <AppSection :role-label="roleName(snapshot?.role)">
      <SmallTitle text="当前赛事" />
      <Card>
        <Cell icon="trophy" :title="snapshot?.event.name ?? '赛事'" :summary="`${formatName(snapshot?.event.format, tournament)}${isCup ? ` · ${cupSeriesLabel}` : ` · BO${snapshot?.event.bestOf ?? 1}`}`" multiline />
        <Cell icon="swap" title="切换赛事" summary="回到赛事列表" arrow @click="back()" />
      </Card>
      <DeskSide v-if="!manualEvent">
        <HostSection v-if="owner" />
        <GameSection />
      </DeskSide>
    </AppSection>
  </Scaffold>
</template>
