<script setup lang="ts">
import { computed } from 'vue';
import { cup, teamName } from '../../stores/round';
import Card from '../../ui/Card.vue';
import SmallTitle from '../../ui/SmallTitle.vue';

const rows = computed(() => cup.value?.standings ?? []);
</script>

<template>
  <template v-if="rows.length">
    <SmallTitle text="积分榜"><template #end>胜 3 · 平 1 · 负 0</template></SmallTitle>
    <Card>
      <table aria-label="积分榜">
        <thead><tr><th scope="col">排名</th><th scope="col">参赛方</th><th scope="col">胜–平–负</th><th scope="col">分差</th><th scope="col">积分</th></tr></thead>
        <tbody>
          <tr v-for="entry in rows" :key="entry.teamId">
            <td class="tabular">{{ entry.rank }}</td><th scope="row">{{ teamName(entry.teamId) }}</th>
            <td class="tabular">{{ entry.wins }}–{{ entry.draws }}–{{ entry.losses }}</td>
            <td class="tabular">{{ entry.scoreFor - entry.scoreAgainst }}</td><td class="tabular points">{{ entry.points }}</td>
          </tr>
        </tbody>
      </table>
    </Card>
  </template>
</template>

<style scoped>
table { table-layout: fixed; border-collapse: collapse; width: 100%; font-size: var(--t-body2); text-align: center; }
th, td { padding: 10px 4px; }
thead th { color: var(--summary); font-size: var(--t-footnote1); font-weight: var(--w-medium); }
thead th:nth-child(1), thead th:nth-child(4), thead th:nth-child(5) { width: 48px; }
thead th:nth-child(3) { width: 70px; }
thead th:nth-child(2), tbody th { text-align: left; overflow-wrap: anywhere; }
tbody tr + tr { border-top: 1px solid var(--field); }
tbody th, .points { font-weight: var(--w-bold); }
</style>
