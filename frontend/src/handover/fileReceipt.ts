export type ReceiptDocument = {
  materialTitle: string
  body: string
  revision: number
  receivedAt: string
  /** Identifies the handover the receipt belongs to, when the download included it. */
  handoverId?: string
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export async function readReceipt(file: File): Promise<ReceiptDocument> {
  if (file.size > 1024 * 1024) throw new Error('回执文件不能超过 1 MiB')
  let value: unknown
  try { value = JSON.parse(await file.text()) }
  catch { throw new Error('回执文件内容无法读取为 JSON') }
  if (!record(value) || value.version !== 1 || !record(value.receipt)) throw new Error('未识别的回执格式')
  const { materialTitle, body, revision, receivedAt } = value.receipt
  if (typeof materialTitle !== 'string' || !materialTitle.trim() || materialTitle.length > 80
      || typeof body !== 'string' || !body.trim() || body.length > 60000
      || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1
      || typeof receivedAt !== 'string' || !Number.isFinite(Date.parse(receivedAt))) {
    throw new Error('回执缺少有效标题、正文、版本或领取时间')
  }
  // The downloaded receipt is the whole handover record, so its id sits at the
  // top level next to the nested receipt body.
  const handoverId = value.id
  if (handoverId !== undefined && (typeof handoverId !== 'string' || !handoverId)) {
    throw new Error('回执的交接标识无效')
  }
  return { materialTitle, body, revision, receivedAt, handoverId }
}
