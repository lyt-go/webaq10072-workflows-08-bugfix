<script setup lang="ts">
import { computed, ref } from 'vue'
import { materialKinds, publicCatalog } from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'

const { ledger, notice, error, run } = useLedger()
const kind = ref('全部')
const available = computed(() => publicCatalog(ledger.value).filter(r => kind.value === '全部' || r.kind === kind.value))
async function exportCatalog() {
  const { downloadJson } = await import('@/handover/download')
  run(() => downloadJson('released-materials.json', { version: 1, materials: available.value }), '已生成公开清单')
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>发布目录</h2><p class="page-desc">查阅已核发的正文并下载本次筛选范围的公开清单。</p></div><button class="btn" @click="exportCatalog">下载公开清单</button></header>
    <label>材料类别 <select v-model="kind"><option>全部</option><option v-for="name in materialKinds" :key="name">{{ name }}</option></select></label>
    <article v-for="item in available" :key="`${item.materialId}:${item.version}`" class="handover-card">
      <h3>{{ item.title }} · 第 {{ item.version }} 版</h3>
      <p>{{ item.kind }}</p>
      <div class="handover-body">{{ item.body }}</div>
    </article>
    <p v-if="!available.length">暂无已核发材料</p>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
