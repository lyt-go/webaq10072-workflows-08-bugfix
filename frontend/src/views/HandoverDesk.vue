<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  checksForHandover, handoverConclusion, internalReceipt, receivingDesks, receiveHandover,
  referenceIsReleased, requireRecheck, resolveHandover, type Desk,
} from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'

const { ledger, notice, error, run } = useLedger()
const desk = ref<Desk>('早班')
const selected = ref('')
const explanation = ref('')
const recheckNote = ref('')
const transfers = computed(() => ledger.value.handovers.filter(r => r.desk === desk.value))
const active = computed(() => transfers.value.find(r => r.id === selected.value))
const title = (key: string) => ledger.value.materials.find(r => r.id === key)?.title ?? '已归档材料'
const conclusion = computed(() => active.value ? handoverConclusion(ledger.value, active.value) : undefined)
const canSettle = computed(() => {
  const item = active.value
  if (!item || !conclusion.value) return false
  if (item.state !== '已领取' && item.state !== '待重核') return false
  return conclusion.value.canSettle
})
const checks = computed(() => active.value ? checksForHandover(ledger.value, active.value).slice().reverse() : [])
const referenceWithdrawn = (key: string) => {
  const check = ledger.value.checks.find(r => r.id === key)
  return !!check?.reference && !referenceIsReleased(ledger.value, check.reference)
}

function resolve(next: '已办结' | '已退回') {
  if (run(() => { resolveHandover(selected.value, next, explanation.value); return true }, '办理结果已登记')) explanation.value = ''
}

function askRecheck() {
  if (run(() => { requireRecheck(selected.value, recheckNote.value); return true }, '已要求重核')) recheckNote.value = ''
}

async function exportReceipt() {
  const { downloadJson } = await import('@/handover/download')
  run(() => downloadJson('handover-receipt.json', internalReceipt(ledger.value, selected.value)), '内部回执已生成')
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>接班办理</h2><p class="page-desc">领取已核发材料、核对实收正文，再办结或退回。</p></div></header>
    <label>值守席 <select v-model="desk" @change="selected = ''; explanation = ''"><option v-for="name in receivingDesks" :key="name">{{ name }}</option></select></label>
    <ul class="handover-list">
      <li v-for="item in transfers" :key="item.id">
        <button class="btn" @click="selected = item.id; explanation = ''">{{ title(item.materialId) }} · 第 {{ item.revision }} 版</button>
        <span>{{ item.state }}</span>
      </li>
      <li v-if="!transfers.length">这个席位暂无交接</li>
    </ul>
    <section v-if="active" class="handover-card" aria-label="本次交接">
      <h3>{{ title(active.materialId) }} · {{ active.state }}</h3>
      <button v-if="active.state === '待领取'" class="btn primary" @click="run(() => receiveHandover(selected), '已领取材料')">领取材料</button>
      <template v-if="active.receipt">
        <h4>第 {{ active.receipt.revision }} 版实收正文</h4>
        <p class="handover-body">{{ active.receipt.body }}</p>
        <p v-if="active.receipt.source">来源 {{ active.receipt.source.title }} · {{ active.receipt.source.state }}</p>
        <p v-if="active.receipt.resolution">办理说明 {{ active.receipt.resolution }}</p>
        <p v-if="active.recheck">重核说明 {{ active.recheck.note }}</p>
        <p v-if="conclusion" class="handover-conclusion" :data-state="conclusion.state">{{ conclusion.text }}</p>
        <button class="btn" @click="exportReceipt">下载内部回执</button>
        <section v-if="checks.length" aria-label="本次办理的核对">
          <h4>本次办理的核对</h4>
          <ul class="handover-list">
            <li v-for="item in checks" :key="item.id">
              {{ new Date(item.checkedAt).toLocaleString() }} · {{ item.result }} · 参照 {{ item.reference?.title }} 第 {{ item.reference?.revision }} 版 · {{ item.note }}
              <span v-if="referenceWithdrawn(item.id)" class="fail-tag">参照已不在公开目录</span>
            </li>
          </ul>
        </section>
      </template>
      <div v-if="active.state === '已领取' || active.state === '待重核'" class="handover-form">
        <label>办理说明 <input v-model="explanation" maxlength="300" /></label>
        <p v-if="!canSettle" class="handover-hint">{{ conclusion?.text || '当前结论仍待对照，只能退回或要求重核。' }}</p>
        <div><button class="btn primary" :disabled="!canSettle" @click="resolve('已办结')">办结交接</button><button class="btn" @click="resolve('已退回')">退回交接</button></div>
        <label>重核说明（可选） <input v-model="recheckNote" maxlength="300" /></label>
        <button class="btn" :disabled="active.state === '待重核'" @click="askRecheck">要求重核</button>
      </div>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
