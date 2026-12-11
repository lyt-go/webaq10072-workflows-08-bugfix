import { listRows } from '@/data/local-store'
import { MODULE_BY_KEY } from '@/data/modules'

export const materialKinds = ['简报正文', '离线摘录', '发布清单'] as const
export const receivingDesks = ['早班', '晚班', '发布值守'] as const
export type MaterialKind = typeof materialKinds[number]
export type Desk = typeof receivingDesks[number]

export type Source = { module: string; row: number; title: string; state: string }
export type RevisionState = '草稿' | '已核发' | '已撤回'
export type Revision = { number: number; body: string; createdAt: string; state: RevisionState; releasedAt?: string; source?: Source }
export type Material = { id: string; title: string; kind: MaterialKind; revisions: Revision[] }
export type HandoverState = '待领取' | '已领取' | '待重核' | '已办结' | '已退回'
export type Receipt = { materialTitle: string; body: string; kind: MaterialKind; revision: number; source?: Source; receivedAt: string; resolution?: string }
export type Recheck = {
  requiredAt: string
  note: string
  /** Number of matched checks present when the recheck was requested. */
  baseline: number
  resolvedAt?: string
}
export type Handover = {
  id: string
  materialId: string
  revision: number
  desk: Desk
  state: HandoverState
  createdAt: string
  settledAt?: string
  receipt?: Receipt
  recheck?: Recheck
}
export type Event = { id: string; at: string; action: string; target: string; desk?: Desk }

/**
 * The exact reference body that was on screen when a check was saved.
 * Bodies are snapshotted so a later release/withdrawal cannot silently
 * rewrite what the successor actually compared.
 */
export type CheckReference = {
  materialId: string
  title: string
  revision: number
  body: string
  /** Whether this revision was still in the public catalog when the check was saved. */
  available: boolean
}

export type ReceiptCheck = {
  id: string
  /** Kept for compatibility with checks recorded before handover linking existed. */
  title: string
  revision: number
  result: '相符' | '有出入'
  note: string
  checkedAt: string
  handoverId?: string
  receiptBody?: string
  receiptReceivedAt?: string
  reference?: CheckReference
}

export type ReceiptCheckInput = {
  handoverId?: string
  receiptTitle: string
  receiptRevision: number
  receiptBody: string
  receiptReceivedAt: string
  result: ReceiptCheck['result']
  note: string
  reference: Omit<CheckReference, 'available'> & { available?: boolean }
}

export type Ledger = { version: 1; materials: Material[]; handovers: Handover[]; events: Event[]; checks: ReceiptCheck[] }
export type PublicCatalogEntry = { materialId: string; title: string; kind: MaterialKind; version: number; body: string }

const storageKey = 'inject-filter-desk:handover:v1'
const now = () => new Date().toISOString()
const id = () => globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`

export function readLedger(): Ledger {
  const data = localStorage.getItem(storageKey)
  if (!data) return { version: 1, materials: [], handovers: [], events: [], checks: [] }
  const loaded = JSON.parse(data) as Partial<Ledger>
  if (loaded.version !== 1 || !Array.isArray(loaded.materials) || !Array.isArray(loaded.handovers) || !Array.isArray(loaded.events)) {
    throw new Error('交接台账格式无法读取')
  }
  return { version: 1, materials: loaded.materials, handovers: loaded.handovers, events: loaded.events,
    checks: Array.isArray(loaded.checks) ? loaded.checks : [] }
}

function update<T>(operation: (ledger: Ledger) => T): T {
  const ledger = readLedger()
  const result = operation(ledger)
  localStorage.setItem(storageKey, JSON.stringify(ledger))
  return result
}

function append(ledger: Ledger, action: string, target: string, desk?: Desk) {
  ledger.events.push({ id: id(), at: now(), action, target, desk })
}

function materialAt(ledger: Ledger, key: string) {
  const item = ledger.materials.find(r => r.id === key)
  if (!item) throw new Error('没有找到此材料')
  return item
}

function revisionAt(item: Material, number: number) {
  const revision = item.revisions.find(r => r.number === number)
  if (!revision) throw new Error('没有找到此材料版本')
  return revision
}

function handoverAt(ledger: Ledger, key: string) {
  const item = ledger.handovers.find(r => r.id === key)
  if (!item) throw new Error('没有找到此交接')
  return item
}

export function listSourceRecords() {
  return ['filter', 'whitelist', 'sanitize', 'batch'].flatMap(module => {
    const info = MODULE_BY_KEY.get(module)
    return info ? listRows(module).map(row => ({ module, row: row.id, title: `${info.name} · ${row[info.fields[0]]}`, state: row.status })) : []
  })
}

function makeRevision(number: number, body: string, source?: Source): Revision {
  const text = body.trim()
  if (!text || text.length > 60000) throw new Error('正文须为 1 至 60000 字符')
  return { number, body: text, createdAt: now(), state: '草稿', source }
}

export function registerMaterial(title: string, kind: MaterialKind, body: string, source?: Source) {
  const label = title.trim()
  if (!label || label.length > 80) throw new Error('标题须为 1 至 80 字符')
  if (!materialKinds.includes(kind)) throw new Error('材料类别无效')
  return update(ledger => {
    const item = { id: id(), title: label, kind, revisions: [makeRevision(1, body, source)] }
    ledger.materials.push(item)
    append(ledger, '登记材料', item.id)
    return item.id
  })
}

export function reviseMaterial(key: string, body: string, source?: Source) {
  return update(ledger => {
    const item = materialAt(ledger, key)
    const number = item.revisions[item.revisions.length - 1].number + 1
    item.revisions.push(makeRevision(number, body, source))
    append(ledger, '登记修订', item.id)
  })
}

export function changeRelease(key: string, number: number, next: '已核发' | '已撤回') {
  return update(ledger => {
    const revision = revisionAt(materialAt(ledger, key), number)
    if (next === '已核发' && revision.state !== '草稿') throw new Error('只能核发草稿版本')
    if (next === '已撤回' && revision.state !== '已核发') throw new Error('只能撤回已核发版本')
    revision.state = next
    if (next === '已核发') revision.releasedAt = now()
    append(ledger, next === '已核发' ? '核发材料' : '撤回核发', key)
  })
}

export function dispatchMaterial(key: string, number: number, desk: Desk) {
  if (!receivingDesks.includes(desk)) throw new Error('接班席无效')
  return update(ledger => {
    const item = materialAt(ledger, key)
    const revision = revisionAt(item, number)
    if (revision.state !== '已核发') throw new Error('该版本当前未核发')
    const transfer: Handover = { id: id(), materialId: key, revision: number, desk, state: '待领取', createdAt: now() }
    ledger.handovers.push(transfer)
    append(ledger, '送交接班席', transfer.id, desk)
    return transfer.id
  })
}

export function receiveHandover(key: string) {
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (handover.state !== '待领取') throw new Error('此交接已经受理')
    const material = materialAt(ledger, handover.materialId)
    const revision = revisionAt(material, handover.revision)
    if (revision.state !== '已核发') throw new Error('材料已失去领取资格')
    handover.receipt = { materialTitle: material.title, body: revision.body, revision: revision.number,
      kind: material.kind, source: revision.source, receivedAt: now() }
    handover.state = '已领取'
    append(ledger, '领取材料', key, handover.desk)
  })
}

/** The check that currently defines the transaction's conclusion. */
function effectiveCheck(handover: Handover, checks: ReceiptCheck[]) {
  if (handover.state === '待重核' && handover.recheck) {
    // Match by position as well as timestamp: two checks saved in the same
    // millisecond must not be confused with a check made before the recheck.
    return checks.slice(handover.recheck.baseline)
      .filter(check => check.checkedAt >= handover.recheck!.requiredAt)
      .slice(-1)[0]
  }
  return checks.slice(-1)[0]
}

/** The revision's body exactly as it can be read from the public catalog right now. */
function releasedReference(ledger: Ledger, reference: Pick<CheckReference, 'materialId' | 'revision'>) {
  const material = ledger.materials.find(r => r.id === reference.materialId)
  const revision = material?.revisions.find(r => r.number === reference.revision)
  return material && revision && revision.state === '已核发' ? { material, revision } : undefined
}

export function referenceIsReleased(ledger: Ledger, reference: Pick<CheckReference, 'materialId' | 'revision'>) {
  return !!releasedReference(ledger, reference)
}

/**
 * Checks are matched to a handover by the id carried in the downloaded receipt.
 * Receipts produced before that id was read still carry the exact receivedAt,
 * which is also unique enough to attach the check to the transaction.
 *
 * Checks recorded before either field existed only carry the receipt title and
 * revision; they are attached only when that pair identifies one handover.
 */
export function checksForHandover(ledger: Ledger, handover: Handover) {
  const receipt = handover.receipt
  const receivedAt = receipt?.receivedAt
  const sameReceiptElsewhere = ledger.handovers.some(other => other.id !== handover.id
    && other.receipt?.materialTitle === receipt?.materialTitle
    && other.receipt?.revision === receipt?.revision)
  return ledger.checks
    .filter(check => {
      if (check.handoverId) return check.handoverId === handover.id
      if (check.receiptReceivedAt) return check.receiptReceivedAt === receivedAt
      return !sameReceiptElsewhere && !!receipt
        && check.title === receipt.materialTitle && check.revision === receipt.revision
    })
    .slice()
    .sort((a, b) => a.checkedAt.localeCompare(b.checkedAt))
}

export type HandoverConclusion = {
  state: 'no-receipt' | 'awaiting-check' | 'awaiting-recheck' | 'reference-withdrawn' | 'checked' | 'settled'
  text: string
  canSettle: boolean
  latest?: ReceiptCheck
}

/** Whether a check made at `checkedAt` was taken against a later release of the same title. */
function sameTitleReleasedAfter(ledger: Ledger, reference: CheckReference, checkedAt: string) {
  return ledger.materials
    .flatMap(material => material.revisions
      .filter(revision => material.title === reference.title && revision.state === '已核发'
        && (material.id !== reference.materialId || revision.number !== reference.revision)
        && !!revision.releasedAt && revision.releasedAt > checkedAt)
      .map(revision => ({ material, revision })))
    .sort((a, b) => b.revision.number - a.revision.number)[0]
}

/**
 * Explains what the recorded checks actually compared. A same-titled newer
 * release is never treated as having been reviewed by an older check.
 */
export function handoverConclusion(ledger: Ledger, handover: Handover): HandoverConclusion {
  if (!handover.receipt) {
    return { state: 'no-receipt', text: '尚未领取材料，不能核对。', canSettle: false }
  }
  const checks = checksForHandover(ledger, handover)
  const afterRecheck = handover.recheck ? checks.slice(handover.recheck.baseline) : []
  if (handover.state === '待重核' && !afterRecheck.length) {
    const previous = checks[checks.length - 1]
    const previousText = previous
      ? `上一次核对（${previous.result}）依据的是「${previous.reference?.title ?? '未记录'}」第 ${previous.reference?.revision ?? '?'} 版。`
      : '这笔办理还没有登记过核对。'
    return { state: 'awaiting-recheck', text: `已要求重核：${previousText}新的对照尚未登记，仍待对照，不能办结。`, canSettle: false, latest: previous }
  }

  const effective = effectiveCheck(handover, checks)

  if (!effective) {
    return { state: 'awaiting-check', text: '尚无回执核对记录，仍待对照，不能办结。', canSettle: false }
  }

  const reference = effective.reference
  if (!reference) {
    return {
      state: 'awaiting-check',
      text: `最近核对（${effective.result}）登记于 ${new Date(effective.checkedAt).toLocaleString()}，但当时没有记录实际对照的参照正文，无法回查，仍待对照，不能办结。`,
      canSettle: false,
      latest: effective,
    }
  }

  const identity = `「${reference.title}」第 ${reference.revision} 版`
  const current = releasedReference(ledger, reference)
  if (!current) {
    const newestSameTitle = sameTitleReleasedAfter(ledger, reference, '')
    let text = `最近核对（${effective.result}）依据的是${identity}，该版本当前已不在公开目录。`
    if (newestSameTitle) {
      text += `现行同名「${newestSameTitle.material.title}」第 ${newestSameTitle.revision.number} 版尚未经过本次核对，不能视为已核。`
    }
    text += '仍待对照，不能按现行正文办结。'
    return { state: 'reference-withdrawn', text, canSettle: false, latest: effective }
  }

  // The exact revision that was compared is still released, so the check
  // genuinely describes the current body. A same-titled newer release is
  // mentioned only as extra context; it must not be credited to this check.
  const newerSameTitle = sameTitleReleasedAfter(ledger, reference, effective.checkedAt)

  if (handover.state === '已办结') {
    const comparedAt = new Date(effective.checkedAt).toLocaleString()
    let text = `本笔已依据核对时的${identity}办结（${effective.result}，${comparedAt}），当时比较的回执正文与参照正文均已留档，可在本页回查。`
    if (newerSameTitle) {
      text += `同名「${newerSameTitle.material.title}」第 ${newerSameTitle.revision.number} 版此后另行核发，不属当次核对范围。`
    }
    return { state: 'settled', text, canSettle: false, latest: effective }
  }

  let text = `最近核对（${effective.result}）依据的是现行${identity}，已留下当时比较的两份正文。`
  if (newerSameTitle) {
    text += `同名「${newerSameTitle.material.title}」第 ${newerSameTitle.revision.number} 版在该次核对之后另行核发，未纳入本次核对，不能视为已核。`
  }
  return { state: 'checked', text, canSettle: true, latest: effective }
}

/**
 * The team lead can send a transaction back for another review. While the
 * transaction is pending, newly released revisions can be explicitly selected
 * and checked again from the receipt review page.
 *
 * The recheck is recorded by its baseline count rather than by a timestamp:
 * two checks saved within the same millisecond remain distinguishable.
 */
export function requireRecheck(key: string, explanation: string) {
  const reason = explanation.trim() || '核对参照已变动，要求重新核对'
  if (reason.length > 300) throw new Error('重核说明须为 1 至 300 字符')
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (!handover.receipt) throw new Error('尚无领取凭据，不能要求重核')
    if (handover.state === '待重核') throw new Error('这笔办理已经在等待重核')
    if (handover.state !== '已领取') throw new Error('只有已领取的交接可以要求重核')
    const baseline = checksForHandover(ledger, handover).length
    handover.state = '待重核'
    handover.recheck = { requiredAt: now(), note: reason, baseline }
    append(ledger, '要求重核', key, handover.desk)
  })
}

export function resolveHandover(key: string, next: '已办结' | '已退回', explanation: string) {
  const reason = explanation.trim()
  if (!reason || reason.length > 300) throw new Error('办理说明须为 1 至 300 字符')
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if ((handover.state !== '已领取' && handover.state !== '待重核') || !handover.receipt) {
      throw new Error('只有已领取的交接可以办结或退回')
    }
    if (next === '已办结') {
      // Settling is only allowed when the conclusion says the latest check
      // really compared the body that is current in the public catalog.
      const verdict = handoverConclusion(ledger, handover)
      if (!verdict.canSettle) throw new Error(verdict.text)
    }
    handover.state = next
    handover.settledAt = now()
    handover.receipt.resolution = reason
    if (handover.recheck && !handover.recheck.resolvedAt) handover.recheck.resolvedAt = now()
    append(ledger, next === '已办结' ? '办结交接' : '退回交接', key, handover.desk)
  })
}

export function publicCatalog(ledger: Ledger): PublicCatalogEntry[] {
  return ledger.materials.flatMap(material => material.revisions.filter(r => r.state === '已核发').map(revision => ({
    materialId: material.id, title: material.title, kind: material.kind, version: revision.number, body: revision.body,
  })))
}

export function internalReceipt(ledger: Ledger, key: string) {
  const handover = handoverAt(ledger, key)
  if (!handover.receipt) throw new Error('尚无领取凭据')
  return { version: 1, ...handover }
}

export function recordReceiptCheck(input: ReceiptCheckInput) {
  const explanation = input.note.trim()
  if (!explanation || explanation.length > 300) throw new Error('核对说明须为 1 至 300 字符')
  if (!input.reference || !input.reference.materialId || !input.reference.title
      || !Number.isSafeInteger(input.reference.revision) || input.reference.revision < 1
      || !input.reference.body) {
    throw new Error('核对须明确记录实际对照的参照正文')
  }
  return update(ledger => {
    // A check is attached to a handover only when the receipt being reviewed is
    // exactly the one that handover received: id, title, revision and body.
    const matchesReceipt = (h: Handover) => !!h.receipt
      && h.receipt.materialTitle === input.receiptTitle
      && h.receipt.revision === input.receiptRevision
      && h.receipt.body === input.receiptBody
      && h.receipt.receivedAt === input.receiptReceivedAt
    let handoverId: string | undefined
    if (input.handoverId) {
      const claimed = ledger.handovers.find(h => h.id === input.handoverId)
      if (claimed) {
        if (!matchesReceipt(claimed)) throw new Error('回执内容与该笔交接的实收正文不一致，不能记到这笔办理上')
        handoverId = claimed.id
      }
    } else {
      handoverId = ledger.handovers.find(matchesReceipt)?.id
    }
    const item: ReceiptCheck = {
      id: id(),
      handoverId,
      title: input.receiptTitle,
      revision: input.receiptRevision,
      receiptBody: input.receiptBody,
      receiptReceivedAt: input.receiptReceivedAt,
      result: input.result,
      note: explanation,
      checkedAt: now(),
      reference: {
        materialId: input.reference.materialId,
        title: input.reference.title,
        revision: input.reference.revision,
        body: input.reference.body,
        available: input.reference.available ?? referenceIsReleased(ledger, input.reference),
      },
    }
    ledger.checks.push(item)
    append(ledger, `回执核对${input.result}`, item.id)
    return item.id
  })
}
