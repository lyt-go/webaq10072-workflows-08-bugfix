<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  checksForHandover, handoverConclusion, publicCatalog, recordReceiptCheck, referenceIsReleased,
  type Handover, type PublicCatalogEntry, type ReceiptCheck,
} from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'
import type { ReceiptDocument } from '@/handover/fileReceipt'

type ReferenceSnapshot = {
  materialId: string
  title: string
  revision: number
  body: string
  kind: string
  readAt: string
}

const { ledger, notice, error, run } = useLedger()
const receipt = ref<ReceiptDocument>()
const catalog = computed(() => publicCatalog(ledger.value))
const note = ref('')
/**
 * The reference the reviewer actually read. It is held by identity (material
 * id + revision), not by list position, so unrelated releases or withdrawals
 * elsewhere in the catalog cannot silently swap it for another material.
 */
const reference = ref<ReferenceSnapshot | null>(null)

const matchedHandover = computed<Handover | undefined>(() => {
  if (!receipt.value) return undefined
  const { handoverId, receivedAt } = receipt.value
  return ledger.value.handovers.find(item => (handoverId && item.id === handoverId) || item.receipt?.receivedAt === receivedAt)
})
const conclusion = computed(() => matchedHandover.value ? handoverConclusion(ledger.value, matchedHandover.value) : undefined)
const compared = computed(() => matchedHandover.value ? checksForHandover(ledger.value, matchedHandover.value).slice().reverse() : [])
const history = computed(() => ledger.value.checks.slice().reverse())
const settled = computed(() => matchedHandover.value?.state === '已办结' || matchedHandover.value?.state === '已退回')
const referenceStillReleased = computed(() => !!reference.value && referenceIsReleased(ledger.value, reference.value))
const duplicateLabels = computed(() => {
  const counts = new Map<string, number>()
  for (const item of catalog.value) {
    const label = `${item.title} · 第 ${item.version} 版`
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return counts
})
const referenceLabel = (item: PublicCatalogEntry) => {
  const base = `${item.title} · 第 ${item.version} 版`
  return (duplicateLabels.value.get(base) ?? 0) > 1 ? `${base}（材料 ${item.materialId.slice(0, 8)}）` : base
}
// A check is only attributed to a handover when the opened receipt is exactly
// the one that handover received; matching by title alone is not enough.
const exactReceipt = computed(() => {
  const document = receipt.value
  const item = matchedHandover.value
  return !!document && !!item?.receipt
    && item.receipt.materialTitle === document.materialTitle
    && item.receipt.revision === document.revision
    && item.receipt.body === document.body
})
// A check for a receipt that belongs to no handover is still recorded in the
// review history alone; a receipt that claims a handover but does not match
// its received body is never attributed to it.
const canRecord = computed(() => !!receipt.value && (!matchedHandover.value || exactReceipt.value))
let loadRequest = 0

async function openFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  const current = ++loadRequest
  error.value = ''
  notice.value = ''
  receipt.value = undefined
  reference.value = null
  if (!file) return
  try {
    const { readReceipt } = await import('@/handover/fileReceipt')
    const next = await readReceipt(file)
    if (current === loadRequest) receipt.value = next
  } catch (cause) {
    if (current === loadRequest) error.value = cause instanceof Error ? cause.message : '回执文件无法打开'
  }
}

function selectReference(item: PublicCatalogEntry) {
  reference.value = {
    materialId: item.materialId, title: item.title, revision: item.version,
    body: item.body, kind: item.kind, readAt: new Date().toISOString(),
  }
  notice.value = ''
  error.value = ''
}

function complete(result: ReceiptCheck['result']) {
  const document = receipt.value
  const other = reference.value
  if (!document || !other || !canRecord.value) return
  const saved = run(() => recordReceiptCheck({
    handoverId: exactReceipt.value ? matchedHandover.value?.id : undefined,
    receiptTitle: document.materialTitle,
    receiptRevision: document.revision,
    receiptBody: document.body,
    receiptReceivedAt: document.receivedAt,
    result,
    note: note.value,
    reference: {
      materialId: other.materialId,
      title: other.title,
      revision: other.revision,
      body: other.body,
      available: referenceIsReleased(ledger.value, other),
    },
  }), '核对结果已保存')
  if (saved) note.value = ''
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>回执复核</h2><p class="page-desc">打开已领取的本地回执，明确选择参照正文逐份对照并登记结果。</p></div></header>
    <label>打开内部回执 <input type="file" accept="application/json,.json" @change="openFile" /></label>
    <section v-if="receipt" class="handover-card" aria-label="回执正文">
      <h3>{{ receipt.materialTitle }} · 第 {{ receipt.revision }} 版</h3>
      <p class="handover-body">{{ receipt.body }}</p>
      <time :datetime="receipt.receivedAt">{{ new Date(receipt.receivedAt).toLocaleString() }}</time>
      <p v-if="conclusion && exactReceipt" class="handover-conclusion" :data-state="conclusion.state">{{ conclusion.text }}</p>
      <p v-if="!canRecord" role="alert" class="handover-warning">这份回执自称属于一笔交接，但内容与该笔实收正文不一致，不能把核对记到这笔办理上。</p>
      <p v-else-if="!matchedHandover">这份回执没有对应的交接办理，核对结果只登记在复核历史里。</p>
      <p v-else-if="settled">这笔办理已{{ matchedHandover.state }}，核对历史可回查，但不能再改动当次结论。</p>
      <p v-if="catalog.length" class="handover-hint">参照正文按材料与版本单独选择，其他材料的核发或撤回不会改变已选的这一份。</p>
      <ul v-if="catalog.length" class="handover-list">
        <li v-for="item in catalog" :key="`${item.materialId}:${item.version}`">
          <button class="btn" type="button" :class="{ primary: reference && reference.materialId === item.materialId && reference.revision === item.version }" @click="selectReference(item)">{{ referenceLabel(item) }}</button>
        </li>
      </ul>
      <p v-else>当前没有可对照的已核发材料</p>
      <p v-if="!reference">请明确选择一份参照正文后再登记核对。</p>
      <template v-if="reference">
        <h4>参照正文 · {{ reference.title }} · 第 {{ reference.revision }} 版</h4>
        <p class="handover-body">{{ reference.body }}</p>
        <p v-if="referenceStillReleased" class="handover-hint">这份正文仍在公开目录，登记后可按现行正文回查。</p>
        <p v-else role="status" class="handover-warning">这份参照已不在公开目录（可能已撤回）。登记时仍会保存你实际读到的这份正文，结论会说明不能按现行正文办结。</p>
      </template>
      <label>核对说明 <input v-model="note" maxlength="300" /><span class="handover-hint">说明当前参照与出入之处，登记后不再随核发变化而改变。</span></label>
      <button class="btn primary" :disabled="!reference || !note.trim() || settled || !canRecord" @click="complete('相符')">记为相符</button>
      <button class="btn" :disabled="!reference || !note.trim() || settled || !canRecord" @click="complete('有出入')">记录出入</button>
      <section v-if="matchedHandover && exactReceipt" aria-label="本次办理的核对">
        <h4>本次办理的核对</h4>
        <ul class="handover-list">
          <li v-for="item in compared" :key="item.id">{{ new Date(item.checkedAt).toLocaleString() }} · {{ item.result }} · 参照 {{ item.reference?.title }} 第 {{ item.reference?.revision }} 版 · {{ item.note }}</li>
        </ul>
        <p v-if="!compared.length">这笔办理还没有登记核对。</p>
      </section>
    </section>
    <section aria-label="复核历史">
      <h3>复核历史</h3>
      <ul class="handover-list"><li v-for="item in history" :key="item.id">{{ item.title }} · 第 {{ item.revision }} 版 · {{ item.result }} · 参照 {{ item.reference ? `${item.reference.title} 第 ${item.reference.revision} 版` : '未记录（旧核对）' }} · {{ item.note }}</li></ul>
      <p v-if="!history.length">暂无回执核对结果</p>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
