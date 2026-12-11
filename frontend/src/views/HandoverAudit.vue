<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  checksForHandover, handoverConclusion, receivingDesks, referenceIsReleased, requireRecheck,
  type Desk, type Handover,
} from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'

const { ledger, notice, error, run } = useLedger()
const filter = ref<Desk | '全部'>('全部')
const selected = ref('')
const recheckNote = ref('')
const events = computed(() => ledger.value.events.filter(r => filter.value === '全部' || r.desk === filter.value).slice().reverse())
const labels = computed(() => new Map([
  ...ledger.value.checks.map(r => [r.id, r.title] as const),
  ...ledger.value.materials.map(r => [r.id, r.title] as const),
  ...ledger.value.handovers.map(r => [r.id, ledger.value.materials.find(m => m.id === r.materialId)?.title ?? '归档材料'] as const),
]))
const handovers = computed(() => ledger.value.handovers
  .filter(r => filter.value === '全部' || r.desk === filter.value)
  .slice()
  .reverse())
const active = computed<Handover | undefined>(() => handovers.value.find(r => r.id === selected.value))
const materialTitle = (item: Handover) => ledger.value.materials.find(m => m.id === item.materialId)?.title ?? '已归档材料'
const conclusion = computed(() => active.value ? handoverConclusion(ledger.value, active.value) : undefined)
const checks = computed(() => active.value ? checksForHandover(ledger.value, active.value).slice().reverse() : [])
const referenceChanged = (id: string) => {
  const check = ledger.value.checks.find(r => r.id === id)
  return !!check?.reference && !referenceIsReleased(ledger.value, check.reference)
}

function open(item: Handover) {
  selected.value = item.id
  recheckNote.value = ''
  notice.value = ''
}

function askRecheck() {
  if (active.value && run(() => { requireRecheck(active.value!.id, recheckNote.value); return true }, '已要求重核')) recheckNote.value = ''
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>交接核对</h2><p class="page-desc">按席位核对核发、领取及办结等实际办理记录，可打开单笔办理回查当次比较的正文。</p></div></header>
    <label>办理席位 <select v-model="filter"><option>全部</option><option v-for="desk in receivingDesks" :key="desk">{{ desk }}</option></select></label>
    <section aria-label="交接办理">
      <h3>交接办理</h3>
      <ul class="handover-list">
        <li v-for="item in handovers" :key="item.id">
          <button class="btn" :class="{ primary: selected === item.id }" @click="open(item)">{{ materialTitle(item) }} · 第 {{ item.revision }} 版 · {{ item.desk }}</button>
          <span>{{ item.state }}</span>
        </li>
      </ul>
      <p v-if="!handovers.length">暂无匹配的交接办理</p>
    </section>
    <section v-if="active" class="handover-card" aria-label="本次办理核对">
      <h3>{{ materialTitle(active) }} · 第 {{ active.revision }} 版 · {{ active.desk }} · {{ active.state }}</h3>
      <template v-if="active.receipt">
        <h4>接班人实收正文 · 第 {{ active.receipt.revision }} 版</h4>
        <p class="handover-body">{{ active.receipt.body }}</p>
        <time :datetime="active.receipt.receivedAt">{{ new Date(active.receipt.receivedAt).toLocaleString() }}</time>
        <p v-if="active.receipt.resolution">办理说明 {{ active.receipt.resolution }}</p>
      </template>
      <p v-else>尚未领取，无法核对。</p>
      <p v-if="conclusion" class="handover-conclusion" :data-state="conclusion.state">{{ conclusion.text }}</p>
      <section v-if="checks.length" aria-label="当次比较的正文">
        <h4>已完成核对的正文对照</h4>
        <article v-for="item in checks" :key="item.id" class="handover-card">
          <p>{{ new Date(item.checkedAt).toLocaleString() }} · {{ item.result }} · {{ item.note }}</p>
          <h4>回执实收正文 · {{ item.title }} · 第 {{ item.revision }} 版</h4>
          <p class="handover-body">{{ item.receiptBody ?? '旧核对未保存回执正文' }}</p>
          <h4>参照正文 · {{ item.reference ? `${item.reference.title} · 第 ${item.reference.revision} 版` : '未记录（旧核对）' }}</h4>
          <p class="handover-body">{{ item.reference?.body ?? '当时对照的参照正文没有保存，无法回查。' }}</p>
          <p v-if="item.reference" class="handover-hint">{{ item.reference.available ? '登记时该参照在公开目录。' : '登记时该参照已不在公开目录。' }}</p>
          <p v-if="referenceChanged(item.id)" class="handover-warning">该参照当前已不在公开目录，不能用同名的新版本代替。</p>
        </article>
      </section>
      <p v-else-if="active.receipt">这笔办理还没有登记核对，仍待对照，不能办结。</p>
      <div v-if="active.receipt && active.state === '已领取'" class="handover-form">
        <label>重核说明（可选） <input v-model="recheckNote" maxlength="300" /></label>
        <button class="btn" @click="askRecheck">要求重核</button>
        <p class="handover-hint">要求重核后，这笔办理会停在待重核，须由接班人重新选取参照登记后，才可再办结。</p>
      </div>
      <p v-else-if="active.state === '待重核'" class="handover-hint">已要求重核：接班人需在回执复核中重新明确选取参照并登记，之后才能办结。</p>
    </section>
    <h3>办理记录</h3>
    <div class="table-scroll">
      <table class="data-table"><thead><tr><th>办理时间</th><th>材料</th><th>办理动作</th><th>接班席</th></tr></thead><tbody>
        <tr v-for="event in events" :key="event.id"><td>{{ new Date(event.at).toLocaleString() }}</td><td>{{ labels.get(event.target) }}</td><td>{{ event.action }}</td><td>{{ event.desk ?? '—' }}</td></tr>
      </tbody></table>
    </div>
    <p v-if="!events.length">暂无匹配的办理记录</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
