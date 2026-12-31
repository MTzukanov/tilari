import { useEffect, useMemo, useRef, useState } from 'react'
import {
  deleteAttachment,
  deleteVoucher,
  fetchAccounts,
  fetchAllocations,
  fetchBankStatementOverlay,
  fetchMeta,
  fetchPartners,
  fetchSettings,
  fetchVoucher,
  fetchVouchers,
  postVoucher,
  saveVoucher,
  splitBankStatement,
  uploadAttachment,
  type Account,
  type Allocation,
  type PaymentMethod,
  type SaveVoucherInput,
  type VoucherDetail,
} from '../../../api'
import {
  emptyOwnRow,
  expandOwnRowsToEntries,
  groupOwnRows,
  matchAndHideDuplicates,
  type StatementOwnRow,
} from '../../../book/bankStatement'
import { isVatBookingLine, vatBooking } from '../../../book/modules/vat/domain/vatPosting'
import { isVatLiableSetting } from '../../../book/settings'
import { ALL_COUNTER_ACCOUNTS } from '../../../book/paymentMethods'
import { DELETABLE_TYPES, ENTRY_COUNTER_POSTING, ENTRY_POSTING, STATUS_TEMPLATE } from '../../../book/vouchers'
import {
  assistantFit,
  draftsFromEntries,
  EMPTY_LINE,
  entriesFromDrafts,
  pairVatLines,
  rowAmountCents,
  transferFits,
  withLineIdentity,
  type LineDraft,
  type LoadedHeader,
} from '../editorLines'
import { vatFromKey, vatKey } from '../../vat/ui/vatCodes'
import { parseEurInput, formatEurInput } from '../../../shared/money'
import { SearchSelect, type SearchItem } from '../../../shared/SearchSelect'
import { EuroInput } from '../../../shared/EuroInput'
import { showCutText } from '../../../shared/cutText'
import { useLeaveGuard } from '../../../app/leaveGuard'
import { getBcp47, useI18n } from '../../../i18n'
import { nativePickerFocusProps } from '../../../shared/nativePicker'
import { voucherStatusName } from '../../../shared/voucherTypes'
import { usePrompt } from '../../../shared/usePrompt'
import {
  defaultEditorTab,
  EDITOR_TABS,
  hasBookTab,
  voucherTypeDef,
  type EditorTab,
} from '../catalog'
import { newVoucherForm, nextEditorKey, type EditorKey } from '../editorKey'
import { wallToday } from '../../../book/clock'
import { BookError } from '../../../book/errors'
import { AttachmentDropzone } from './AttachmentDropzone'
import { AttachmentGallery } from './AttachmentGallery'
import { EditorMenu, ToolGlyph } from './EditorMenu'
import { ExpenseIncomeForm } from './ExpenseIncomeForm'
import { EMPTY_ASSISTANT_ROW, descriptionIfDifferent, type AssistantRow } from './assistantRow'
import { StatementEditor } from './StatementEditor'
import { TransferForm } from './TransferForm'
import { TypeSelect } from './TypeSelect'
import { VatSelect } from './VatSelect'

function isBankAccount(a: Account): boolean {
  return a.type.startsWith('A') && (a.type.includes('R') || String(a.number).startsWith('19'))
}

/** Fiscal year containing `date` (voucher numbers run per fiscal year); calendar year if none. */
function fiscalRange(date: string, periods: { starts: string; ends: string }[]) {
  const p = periods.find((x) => x.starts <= date && date <= x.ends)
  if (p) return { start: p.starts, end: p.ends }
  const year = date.slice(0, 4) || String(new Date().getFullYear())
  return { start: `${year}-01-01`, end: `${year}-12-31` }
}

function packAssistant(rows: AssistantRow[], paymentAccount: string): string {
  return JSON.stringify({ rows, paymentAccount })
}

function packTransfer(from: string, to: string, amount: string, description: string): string {
  return JSON.stringify({ from, to, amount, description })
}

function voucherNotes(json: Record<string, unknown> | undefined): string {
  const info = json?.info
  return typeof info === 'string' ? info : ''
}

function packEditor(fields: {
  type: number
  date: string
  title: string
  partner: string
  notes: string
  paymentAccount: string
  methodId: string
  fromAccount: string
  toAccount: string
  transferDescription: string
  amount: string
  start_date: string
  end_date: string
  bankAccount: string
  assistantRows: AssistantRow[]
  lines: LineDraft[]
  statementRows: StatementOwnRow[]
  files: File[]
  huomio: boolean
  docNumber: number | null
}): string {
  return JSON.stringify({
    type: fields.type,
    date: fields.date,
    title: fields.title,
    partner: fields.partner,
    notes: fields.notes,
    paymentAccount: fields.paymentAccount,
    methodId: fields.methodId,
    fromAccount: fields.fromAccount,
    toAccount: fields.toAccount,
    transferDescription: fields.transferDescription,
    amount: fields.amount,
    start_date: fields.start_date,
    end_date: fields.end_date,
    bankAccount: fields.bankAccount,
    assistantRows: fields.assistantRows,
    lines: fields.lines,
    statementRows: fields.statementRows,
    pendingFiles: fields.files.map((f) => `${f.name}:${f.size}`),
    huomio: fields.huomio,
    docNumber: fields.docNumber,
  })
}

type VoucherEditorProps = {
  voucherId: number | null
  defaultType: number | null
  defaultDate?: string
  copyFromId?: number
  /** The way back's label when the voucher cannot be loaded ("Selaukseen"); it calls `onCancel`. */
  backLabel?: string
  onSaved: (id: number, opts?: { stay?: boolean }) => void
  onCancel: () => void
  onOpenVoucher: (id: number, opts?: { fromStatementId?: number }) => void
  onCopyAsNew: (type: number, fromId: number) => void
}

/**
 * The voucher editor. A new voucher's form (`#/voucher/new/{type}`, a copy) is always a fresh
 * editor (`editorKey.ts`): the editor kept from the voucher shown before carried that voucher's
 * lines, with their Vienti ids, into the new one. Stored vouchers load into the editor in place.
 */
export function VoucherEditor(props: VoucherEditorProps) {
  const form = newVoucherForm(props.voucherId, props.defaultType, props.copyFromId)
  const [shown, setShown] = useState<EditorKey>({ form, key: 0 })
  const next = nextEditorKey(shown, form)
  // Adjusted while rendering: React renders again before the form below sees the new address.
  if (next !== shown) setShown(next)
  return <VoucherForm key={next.key} {...props} />
}

function VoucherForm({
  voucherId,
  defaultType,
  defaultDate,
  copyFromId,
  backLabel,
  onSaved,
  onCancel,
  onOpenVoucher,
  onCopyAsNew,
}: VoucherEditorProps) {
  const { t, locale } = useI18n()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [allocations, setAllocations] = useState<Allocation[]>([])
  const [partnerItems, setPartnerItems] = useState<SearchItem[]>([])
  const [methodsExpense, setMethodsExpense] = useState<PaymentMethod[]>([])
  const [methodsIncome, setMethodsIncome] = useState<PaymentMethod[]>([])
  const [type, setType] = useState(defaultType ?? 100)
  const [date, setDate] = useState(() => defaultDate || wallToday())
  const [title, setTitle] = useState('')
  const [partner, setPartner] = useState('')
  const [status, setStatus] = useState(100)
  const [lines, setLines] = useState<LineDraft[]>([{ ...EMPTY_LINE }, { ...EMPTY_LINE }])
  /** A failed action (save, post, delete...): shown above the footer where the user acted. */
  const [error, setError] = useState<{ lead: string | null; detail: string } | null>(null)
  const failed = (err: unknown, leadKey?: string) =>
    setError({ lead: leadKey ? t(leadKey) : null, detail: err instanceof Error ? err.message : String(err) })
  /** The voucher (or the one copied) that could not be loaded: shown instead of a blank or stale form. */
  const [loadFailure, setLoadFailure] = useState<{ id: number; notFound: boolean; detail: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [existing, setExisting] = useState<VoucherDetail | null>(null)
  const [notes, setNotes] = useState('')
  const [start_date, setStartDate] = useState('')
  const [end_date, setEndDate] = useState('')
  const [bankAccount, setBankAccount] = useState('1910')
  const [statementRows, setStatementRows] = useState<StatementOwnRow[]>(() => [
    emptyOwnRow(defaultDate || wallToday()),
  ])
  const [paymentAccount, setPaymentAccount] = useState('1910')
  const [methodId, setMethodId] = useState(ALL_COUNTER_ACCOUNTS)
  const [fromAccount, setFromAccount] = useState('')
  const [toAccount, setToAccount] = useState('')
  const [transferDescription, setTransferDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [assistantRows, setAssistantRows] = useState<AssistantRow[]>([
    { ...EMPTY_ASSISTANT_ROW, vatChoice: defaultType === 200 ? '11:25.5' : '21:25.5' },
  ])
  const [selectedRow, setSelectedRow] = useState(0)
  const [tab, setTab] = useState<EditorTab>(() => defaultEditorTab(defaultType ?? 100))
  const [baseline, setBaseline] = useState<string | null>(null)
  const [huomio, setHuomio] = useState(false)
  const [docNumber, setDocNumber] = useState<number | null>(null)
  /** "Siirry tositteeseen" and "Vaihda tunnistenumero" ask the number in the page, not in `window.prompt`. */
  const numberPrompt = usePrompt()
  /** Loaded voucher fits the expense/income assistant / transfer form (see editorLines). */
  const [assistantFits, setAssistantFits] = useState(true)
  const [transferFitsLoaded, setTransferFitsLoaded] = useState(true)
  /** Assistant/transfer fields as last synced with `lines`; lines are rebuilt only after edits. */
  const [assistantBaseline, setAssistantBaseline] = useState<string | null>(null)
  const [transferBaseline, setTransferBaseline] = useState<string | null>(null)
  const [loadedHeader, setLoadedHeader] = useState<LoadedHeader | null>(null)
  const [periods, setPeriods] = useState<{ starts: string; ends: string }[]>([])
  const [neighbors, setNeighbors] = useState<{ prev: number | null; next: number | null }>({
    prev: null,
    next: null,
  })
  const [vatLiable, setVatLiable] = useState(true)
  const vatLiableRef = useRef(true)
  vatLiableRef.current = vatLiable
  /** The voucher the address names now: a save or attachment delete that ends later reloads only it. */
  const shownIdRef = useRef(voucherId)
  shownIdRef.current = voucherId
  const actionsRef = useRef({
    requestCancel: () => undefined as void,
    savePosted: (_opts?: { close?: boolean }) => undefined as void,
    saveDraft: (_opts?: { close?: boolean }) => undefined as void,
    explainCannotSave: () => undefined as void,
    goToVoucher: () => undefined as void,
    printVoucher: () => undefined as void,
    copyAsNew: () => undefined as void,
    toggleHuomio: () => undefined as void,
    goPrev: () => undefined as void,
    goNext: () => undefined as void,
    showDraft: true,
    canPost: false,
    canSaveDraft: false,
    loadFailed: false,
  })

  const accountItems: SearchItem[] = useMemo(
    () => accounts.map((a) => ({ value: String(a.number), label: `${a.number} ${a.name}` })),
    [accounts],
  )
  const bankItems = useMemo(
    () =>
      accounts
        .filter(isBankAccount)
        .map((a) => ({ value: String(a.number), label: `${a.number} ${a.name}` })),
    [accounts],
  )
  const allocationItems: SearchItem[] = useMemo(
    () =>
      allocations.map((k) => ({
        value: String(k.id),
        label: k.id === 0 ? t('common.general') : k.name,
      })),
    [allocations, t, locale],
  )

  const layout = voucherTypeDef(type).layout
  const assistant = layout === 'expense' || layout === 'income'
  const paymentMethods = useMemo(() => {
    const fromSettings = type === 200 ? methodsIncome : methodsExpense
    if (fromSettings.length) return fromSettings
    return bankItems.map((a) => ({
      name: a.label,
      account: Number(a.value),
      icon: 'pankki',
      new_era: false,
    }))
  }, [type, methodsExpense, methodsIncome, bankItems])

  useEffect(() => {
    fetchMeta()
      .then((m) => setPeriods(m.periods))
      .catch(() => undefined)
    fetchAccounts().then((d) => setAccounts(d.accounts)).catch(() => undefined)
    fetchAllocations()
      .then((d) => setAllocations(d.allocations))
      .catch(() => undefined)
    fetchPartners()
      .then((d) =>
        setPartnerItems(d.partners.map((k) => ({ value: k.name, label: k.name }))),
      )
      .catch(() => undefined)
    fetchSettings()
      .then((d) => {
        setMethodsExpense(d.payment_methods?.expense ?? [])
        setMethodsIncome(d.payment_methods?.income ?? [])
        setVatLiable(isVatLiableSetting(d.company.AlvVelvollinen))
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    if (vatLiable) return
    // Defaults for new lines only: stored lines keep their VAT codes (Kitsas does too).
    setAssistantRows((prev) =>
      prev.map((row) => (row.vatChoice === '0:0' ? row : { ...row, vatChoice: '0:0' })),
    )
    setLines((prev) =>
      prev.map((line) =>
        line.id != null || (line.vat_code === '0' && !line.vat_percent)
          ? line
          : { ...line, vat_code: '0', vat_percent: '' },
      ),
    )
  }, [vatLiable])

  /** Apply a loaded voucher to the editor state (initial load, copy, and after a save). */
  function applyLoaded(data: VoucherDetail, opts: { asCopy: boolean; keepTab?: boolean }) {
    const { asCopy } = opts
    const liable = vatLiableRef.current
    const mapped: LineDraft[] = data.entries.length
      ? draftsFromEntries(data.entries, { asCopy })
      : [{ ...EMPTY_LINE }]
    const isBank = (n: number) => {
      const acc = accounts.find((a) => a.number === n)
      return acc ? isBankAccount(acc) : String(n).startsWith('19')
    }
    const fit = assistantFit(data.entries, {
      voucherType: data.type,
      voucherDate: data.date,
      vatLiable: liable,
      isBank,
    })
    const layoutOf = voucherTypeDef(data.type).layout
    const isAssistant = layoutOf === 'expense' || layoutOf === 'income'
    // A voucher the assistant/transfer form cannot rebuild exactly is edited on "Viennit" only.
    const fitsAssistant = !data.entries.length || fit.fits
    const fitsTransfer = !data.entries.length || transferFits(data.entries, data.date)
    const entriesOnly = (isAssistant && !fitsAssistant) || (layoutOf === 'transfer' && !fitsTransfer)
    const paymentIndex = fit.fits ? fit.paymentIndex : -1
    const bankLine = paymentIndex >= 0 ? mapped[paymentIndex] : undefined
    const fallbackVat = liable
      ? data.type === 200
        ? '11:25.5'
        : '21:25.5'
      : '0:0'
    const pairs = fit.fits ? pairVatLines(data.entries, paymentIndex).pairs : []
    const nextRows: AssistantRow[] = pairs.length
      ? pairs.map((pair) => {
          const { net } = pair
          // The amount the payment line pays for the row, so an unedited row rebuilds the same.
          const gross = rowAmountCents(pair)
          return {
            account: String(net.account),
            amount: formatEurInput(gross, { emptyZero: true }),
            vatChoice: liable
              ? vatKey(Number(net.vat_code || 0), Number(net.vat_percent || 0))
              : '0:0',
            allocation: String(net.allocation ?? 0),
            accrual_starts: net.accrual_starts || '',
            accrual_ends: net.accrual_ends || '',
            description: descriptionIfDifferent(net.description, data.title),
          }
        })
      : [{ ...EMPTY_ASSISTANT_ROW, vatChoice: fallbackVat }]
    const first = mapped.find((l) => !isVatBookingLine(l) && l !== bankLine)
    const nextPayment = bankLine?.account || '1910'
    const nextAmount = bankLine ? bankLine.debit || bankLine.credit : ''
    const nextFrom = first ? mapped.find((l) => l.credit)?.account || first.account : ''
    const nextTo = first ? mapped.find((l) => l.debit)?.account || first.account : ''
    const nextTransfer = descriptionIfDifferent(first?.description || '', data.title)
    const nextStart = data.bank_statement?.start_date || ''
    const nextEnd = data.bank_statement?.end_date || ''
    const nextBank = String(data.bank_statement?.account || 1910)
    const grouped =
      data.type === 400 && !asCopy ? groupOwnRows(data.entries, Number(nextBank)) : []
    const nextStatement =
      data.type === 400
        ? grouped.length
          ? grouped
          : [emptyOwnRow(nextEnd || data.date)]
        : [emptyOwnRow(data.date)]
    const nextNotes = data.notes || voucherNotes(data.json)
    const nextPartner = data.partner?.name || ''
    const nextHuomio = Boolean(data.json?.huomio)
    const nextDoc = asCopy ? null : data.doc_number
    if (asCopy) {
      setExisting(null)
      setStatus(100)
    } else {
      setExisting(data)
      setStatus(data.status)
    }
    setType(data.type)
    setDate(data.date)
    setTitle(data.title)
    setPartner(nextPartner)
    setNotes(nextNotes)
    setAssistantFits(fitsAssistant)
    setTransferFitsLoaded(fitsTransfer)
    if (!opts.keepTab || entriesOnly) setTab(entriesOnly ? 'entries' : defaultEditorTab(data.type))
    setLines(mapped)
    setStartDate(nextStart)
    setEndDate(nextEnd)
    setBankAccount(nextBank)
    setStatementRows(nextStatement)
    setPaymentAccount(nextPayment)
    setAmount(nextAmount)
    setAssistantRows(nextRows)
    setSelectedRow(0)
    setFromAccount(nextFrom)
    setToAccount(nextTo)
    setTransferDescription(nextTransfer)
    setFiles([])
    setMethodId(ALL_COUNTER_ACCOUNTS)
    setHuomio(nextHuomio)
    setDocNumber(nextDoc)
    setLoadedHeader(asCopy ? null : { date: data.date, title: data.title, partnerName: nextPartner })
    setAssistantBaseline(asCopy ? null : packAssistant(nextRows, nextPayment))
    setTransferBaseline(
      asCopy ? null : packTransfer(nextFrom, nextTo, nextAmount, nextTransfer),
    )
    setBaseline(
      packEditor({
        type: data.type,
        date: data.date,
        title: data.title,
        partner: nextPartner,
        notes: nextNotes,
        paymentAccount: nextPayment,
        methodId: ALL_COUNTER_ACCOUNTS,
        fromAccount: nextFrom,
        toAccount: nextTo,
        transferDescription: nextTransfer,
        amount: nextAmount,
        start_date: nextStart,
        end_date: nextEnd,
        bankAccount: nextBank,
        assistantRows: nextRows,
        lines: mapped,
        statementRows: nextStatement,
        files: [],
        huomio: nextHuomio,
        docNumber: nextDoc,
      }),
    )
  }

  useEffect(() => {
    const sourceId = voucherId ?? copyFromId ?? null
    if (!sourceId) {
      setExisting(null)
      setHuomio(false)
      setDocNumber(null)
      return
    }
    const asCopy = voucherId == null && copyFromId != null
    let current = true
    setBaseline(null)
    setError(null)
    // Stored vouchers load in place: a late answer for the voucher shown before is not applied.
    fetchVoucher(sourceId)
      .then((data) => {
        if (!current) return
        setLoadFailure(null)
        applyLoaded(data, { asCopy })
      })
      .catch((err: unknown) => {
        if (!current) return
        setLoadFailure({
          id: sourceId,
          notFound: err instanceof BookError && err.status === 404,
          detail: err instanceof Error ? err.message : String(err),
        })
      })
    return () => {
      current = false
    }
  }, [voucherId, copyFromId, accounts])

  const editorPack = packEditor({
    type,
    date,
    title,
    partner,
    notes,
    paymentAccount,
    methodId,
    fromAccount,
    toAccount,
    transferDescription,
    amount,
    start_date,
    end_date,
    bankAccount,
    assistantRows,
    lines,
    statementRows,
    files,
    huomio,
    docNumber,
  })

  useEffect(() => {
    if (voucherId) return
    setExisting(null)
    setBaseline((prev) => prev ?? editorPack)
  }, [voucherId, editorPack])

  const dirty = baseline != null && editorPack !== baseline
  const postedExisting = existing != null && status >= 100
  const showDraft = !postedExisting
  useLeaveGuard(dirty, t('editor.discardChanges'))

  useEffect(() => {
    if (!voucherId || !date) {
      setNeighbors({ prev: null, next: null })
      return
    }
    const range = fiscalRange(date, periods)
    let cancelled = false
    fetchVouchers({ start_date: range.start, end_date: range.end })
      .then((res) => {
        if (cancelled) return
        const ids = res.vouchers.map((row) => row.id)
        const i = ids.indexOf(voucherId)
        setNeighbors({
          prev: i > 0 ? ids[i - 1] : null,
          next: i >= 0 && i < ids.length - 1 ? ids[i + 1] : null,
        })
      })
      .catch(() => {
        if (!cancelled) setNeighbors({ prev: null, next: null })
      })
    return () => {
      cancelled = true
    }
  }, [voucherId, date, periods])

  function defaultVatChoice(voucherType: number): string {
    if (!vatLiable) return '0:0'
    return voucherType === 200 ? '11:25.5' : '21:25.5'
  }

  function changeType(next: number) {
    setType(next)
    setTab(defaultEditorTab(next))
    if (next === 100 || next === 200) {
      setAssistantRows((prev) => prev.map((row) => ({ ...row, vatChoice: defaultVatChoice(next) })))
    }
  }

  function requestCancel() {
    if (dirty && !window.confirm(t('editor.discardChanges'))) return
    onCancel()
  }

  function confirmLeave(): boolean {
    if (dirty && !window.confirm(t('editor.leaveUnsaved'))) return false
    return true
  }

  function openNeighbor(id: number | null) {
    if (id == null || !confirmLeave()) return
    onOpenVoucher(id)
  }

  async function goToVoucher() {
    const raw = await numberPrompt.ask(
      t('editor.goToPrompt'),
      docNumber != null ? String(docNumber) : '',
      { inputMode: 'numeric' },
    )
    if (raw == null) return
    const n = Number(raw.trim())
    if (!n) return
    if (!confirmLeave()) return
    const range = fiscalRange(date || wallToday(), periods)
    void fetchVouchers({ start_date: range.start, end_date: range.end }).then((res) => {
      const match = res.vouchers.find((row) => row.doc_number === n)
      if (!match) {
        window.alert(t('editor.goToNotFound'))
        return
      }
      onOpenVoucher(match.id)
    })
  }

  function printVoucher() {
    window.print()
  }

  function copyAsNew() {
    if (!voucherId || dirty) return
    onCopyAsNew(type, voucherId)
  }

  async function changeDocNumber() {
    const raw = await numberPrompt.ask(
      t('editor.changeDocNumberPrompt'),
      docNumber != null ? String(docNumber) : '',
      { inputMode: 'numeric' },
    )
    if (raw == null) return
    const n = Number(raw.trim())
    if (!n) return
    setDocNumber(n)
  }

  function clearEntries() {
    setAssistantRows([
      { ...EMPTY_ASSISTANT_ROW, vatChoice: type === 200 ? '11:25.5' : '21:25.5' },
    ])
    setSelectedRow(0)
    setLines([{ ...EMPTY_LINE }, { ...EMPTY_LINE }])
    setStatementRows([emptyOwnRow(end_date || date)])
    setAmount('')
  }

  async function removeVoucher() {
    if (!existing || !DELETABLE_TYPES.has(existing.type) || existing.status < 50) return
    const msg =
      existing.type === 9100 ? t('voucher.confirmDeleteVat') : t('voucher.confirmDelete')
    if (!window.confirm(msg)) return
    setSaving(true)
    setError(null)
    try {
      await deleteVoucher(existing.id)
      onCancel()
    } catch (err) {
      failed(err, 'editor.deleteFailed')
    } finally {
      setSaving(false)
    }
  }

  function updateLine(i: number, patch: Partial<LineDraft>) {
    setLines((prev) => prev.map((line, idx) => (idx === i ? { ...line, ...patch } : line)))
  }

  function addFiles(next: File[]) {
    if (!next.length) return
    setFiles((prev) => {
      const names = new Set(prev.map((f) => `${f.name}:${f.size}:${f.lastModified}`))
      const extra = next.filter((f) => !names.has(`${f.name}:${f.size}:${f.lastModified}`))
      return extra.length ? [...prev, ...extra] : prev
    })
  }

  function linesFromAssistant(): LineDraft[] {
    const isMeno = type === 100
    const out: LineDraft[] = []
    let grossTotal = 0
    for (const row of assistantRows) {
      const vat = vatFromKey(vatLiable ? row.vatChoice : '0:0')
      const gross = parseEurInput(row.amount)
      if (!row.account || !gross) continue
      grossTotal += gross
      // Kitsas ApuriRivi: VAT lines by code (reverse charge on top of net, brutto none).
      const booking = vatBooking(vat.code, vat.percent, gross, !isMeno)
      const desc = row.description || title
      const main = formatEurInput(booking.mainCents, { emptyZero: true })
      out.push({
        ...EMPTY_LINE,
        account: row.account,
        description: desc,
        debit: isMeno ? main : '',
        credit: isMeno ? '' : main,
        vat_code: String(vat.code),
        vat_percent: vat.percent ? String(vat.percent) : '',
        allocation: row.allocation,
        accrual_starts: row.accrual_starts,
        accrual_ends: row.accrual_ends,
      })
      if (!vatLiable) continue
      for (const line of booking.lines) {
        out.push({
          ...EMPTY_LINE,
          account: String(line.account),
          description: 'ALV',
          debit: line.debit_cents ? formatEurInput(line.debit_cents, { emptyZero: true }) : '',
          credit: line.credit_cents ? formatEurInput(line.credit_cents, { emptyZero: true }) : '',
          vat_code: String(line.vat_code),
          vat_percent: String(vat.percent),
          allocation: '0',
        })
      }
    }
    if (!paymentAccount || !grossTotal) return []
    out.unshift({
      ...EMPTY_LINE,
      account: paymentAccount,
      description: title,
      debit: isMeno ? '' : formatEurInput(grossTotal, { emptyZero: true }),
      credit: isMeno ? formatEurInput(grossTotal, { emptyZero: true }) : '',
      allocation: '0',
    })
    return out
  }

  function linesFromTransfer(): LineDraft[] {
    const gross = parseEurInput(amount)
    if (!fromAccount || !toAccount || !gross) return []
    const desc = transferDescription || title
    const eur = formatEurInput(gross, { emptyZero: true })
    return [
      { ...EMPTY_LINE, account: fromAccount, description: desc, credit: eur },
      { ...EMPTY_LINE, account: toAccount, description: desc, debit: eur },
    ]
  }

  const accountType = (n: number) => accounts.find((a) => a.number === n)?.type

  /** Expand statement book rows into the Viennit table draft. */
  function linesFromStatement(rows: StatementOwnRow[] = statementRows): LineDraft[] {
    const bank = Number(bankAccount)
    const entries = expandOwnRowsToEntries(
      rows.filter((r) => r.amountCents && (r.counterAccount || r.rawEntries?.length)),
      bank,
      { accountType },
    )
    if (!entries.length) return [{ ...EMPTY_LINE }]
    return entries.map((v) => ({
      account: String(v.account),
      description: v.description || '',
      debit: formatEurInput(v.debit_cents ?? 0, { emptyZero: true }),
      credit: formatEurInput(v.credit_cents ?? 0, { emptyZero: true }),
      vat_code: String(v.vat_code ?? 0),
      vat_percent: v.vat_percent != null ? String(v.vat_percent) : '',
      allocation: String(v.allocation ?? 0),
      archive_id: v.archive_id || '',
      accrual_starts: v.accrual_starts || '',
      accrual_ends: v.accrual_ends || '',
      ...(v.id != null ? { id: v.id } : {}),
      ...(v.entry_type !== undefined ? { entry_type: v.entry_type } : {}),
      ...(v.date ? { date: v.date } : {}),
      ...(v.item_id !== undefined ? { item_id: v.item_id } : {}),
      ...(v.json !== undefined ? { json: v.json } : {}),
      ...(v.partner && typeof v.partner === 'object' && 'id' in v.partner && v.partner.id
        ? { partner: { id: Number(v.partner.id), name: String(v.partner.name || '') } }
        : {}),
    }))
  }

  /** Regroup Viennit drafts into statement book rows (best-effort payee restore). */
  function statementRowsFromLines(drafts: LineDraft[]): StatementOwnRow[] {
    const bank = Number(bankAccount)
    const rowDate = end_date || date
    const entries = drafts
      .filter((l) => l.account)
      .map((l, i) => {
        const account = Number(l.account)
        return {
          ...(l.id != null ? { id: l.id } : {}),
          line_no: i + 1,
          entry_type: l.entry_type ?? (account === bank ? ENTRY_COUNTER_POSTING : ENTRY_POSTING),
          date: l.date || rowDate,
          account,
          description: l.description,
          debit_cents: l.debit ? parseEurInput(l.debit) : null,
          credit_cents: l.credit ? parseEurInput(l.credit) : null,
          vat_code: Number(l.vat_code || 0),
          vat_percent: l.vat_percent ? Number(l.vat_percent) : null,
          allocation: Number(l.allocation || 0),
          archive_id: l.archive_id || undefined,
          ...(l.item_id !== undefined ? { item_id: l.item_id } : {}),
          ...(l.json !== undefined ? { json: l.json } : {}),
          ...(l.partner !== undefined ? { partner: l.partner } : {}),
          ...(l.accrual_starts ? { accrual_starts: l.accrual_starts } : {}),
          ...(l.accrual_ends ? { accrual_ends: l.accrual_ends } : {}),
        }
      })
    const grouped = groupOwnRows(entries, bank)
    if (!grouped.length) return [emptyOwnRow(rowDate)]
    return grouped.map((row) => {
      const archive = (row.archive_id || '').trim()
      const prev =
        (archive
          ? statementRows.find((r) => (r.archive_id || '').trim() === archive)
          : undefined) ||
        statementRows.find((r) => r.amountCents === row.amountCents && r.date === row.date) ||
        statementRows.find((r) => r.amountCents === row.amountCents)
      if (!prev) return row
      return {
        ...row,
        payee: row.payee || prev.payee,
        date: prev.date || row.date,
        bankEntryId: prev.bankEntryId ?? row.bankEntryId,
        entryIds: prev.entryIds ?? row.entryIds,
      }
    })
  }

  /** Not VAT-liable: new lines get no VAT; stored lines keep theirs. */
  function stripVatIfNeeded(base: LineDraft[]): LineDraft[] {
    if (vatLiable) return base
    return base
      .filter((l) => l.id != null || !isVatBookingLine(l))
      .map((l) => (l.id != null ? l : { ...l, vat_code: '0', vat_percent: '' }))
  }

  const assistantActive = assistant && assistantFits
  const transferActive = layout === 'transfer' && transferFitsLoaded
  const entriesOnly = (assistant && !assistantFits) || (layout === 'transfer' && !transferFitsLoaded)
  const assistantEdited =
    assistantBaseline == null || packAssistant(assistantRows, paymentAccount) !== assistantBaseline
  const transferEdited =
    transferBaseline == null ||
    packTransfer(fromAccount, toAccount, amount, transferDescription) !== transferBaseline

  /** Assistant lines with the stored lines' ids (Kitsas reuses the payment line id). */
  function rebuiltFromAssistant(): LineDraft[] {
    return withLineIdentity(linesFromAssistant(), lines, { voucherType: type, paymentFirst: true })
  }

  function rebuiltFromTransfer(): LineDraft[] {
    const built = linesFromTransfer()
    const prevCredit = lines.find((l) => l.credit && l.id != null)
    const prevDebit = lines.find((l) => l.debit && l.id != null)
    return built.map((line, i) => {
      const prev = i === 0 ? prevCredit : prevDebit
      return prev
        ? {
            ...line,
            id: prev.id,
            entry_type: prev.entry_type,
            json: prev.json,
            partner: prev.partner,
            archive_id: line.archive_id || prev.archive_id,
            // The open item (eraid) stays with the line while its account does.
            item_id: prev.account === line.account ? (prev.item_id ?? null) : null,
          }
        : line
    })
  }

  /**
   * Lines to save. The assistant/transfer form rebuilds lines only after its own fields were
   * edited; otherwise the stored lines are saved as they are (e.g. a note-only change).
   */
  function builtLines(): LineDraft[] {
    if (assistantActive && tab !== 'entries' && assistantEdited) {
      return stripVatIfNeeded(rebuiltFromAssistant())
    }
    if (transferActive && tab !== 'entries' && transferEdited) {
      return rebuiltFromTransfer()
    }
    return stripVatIfNeeded(lines.filter((l) => l.account))
  }

  async function statementSaveEntries(rowsIn?: StatementOwnRow[]) {
    const bank = Number(bankAccount)
    let rows = rowsIn ?? statementRows
    if (bank && start_date && end_date) {
      try {
        const overlay = await fetchBankStatementOverlay({
          account: bank,
          startDate: start_date,
          endDate: end_date,
          excludeVoucherId: existing?.id ?? voucherId,
        })
        rows = matchAndHideDuplicates(rows, overlay.other)
      } catch {
        /* save without peitto if overlay fails */
      }
    }
    return expandOwnRowsToEntries(
      rows.filter((r) => r.amountCents && (r.counterAccount || r.rawEntries?.length)),
      bank,
      { accountType },
    )
  }

  /** Unchanged draft: "Kirjaa" posts it as it is (Kitsas allows posting an unchanged draft). */
  const unchangedDraft =
    existing != null &&
    voucherId != null &&
    baseline != null &&
    editorPack === baseline &&
    existing.status >= 50 &&
    existing.status < 100

  /** Why "Kirjaa" is off; line problems first, then the fiscal year (Kitsas order). */
  function postBlockedReason(): string | null {
    const reason = entryBlockedReason()
    if (reason) return reason
    // Kitsas: "Päivämäärälle ei ole tilikautta" - posting needs a fiscal year (numbering too).
    if (date && periods.length && !periods.some((p) => p.starts <= date && date <= p.ends)) {
      return t('editor.noFiscalYear')
    }
    return null
  }

  function entryBlockedReason(): string | null {
    if (unchangedDraft && existing) {
      const balanced =
        existing.type === 800 ||
        (existing.debit_sum_cents > 0 && existing.debit_sum_cents === existing.credit_sum_cents)
      if (balanced) return null
      return t('editor.needBalance', {
        debit: formatEurInput(existing.debit_sum_cents, { emptyZero: true }),
        credit: formatEurInput(existing.credit_sum_cents, { emptyZero: true }),
      })
    }
    if (voucherId != null && (baseline == null || editorPack === baseline)) {
      return t('editor.needChanges')
    }
    if (!date) return t('editor.needDate')
    if (layout === 'attachment') return null
    if (layout === 'statement') {
      const rows = tab === 'entries' ? statementRowsFromLines(lines) : statementRows
      const bank = Number(bankAccount)
      const entries = expandOwnRowsToEntries(
        rows.filter((r) => r.amountCents && (r.counterAccount || r.rawEntries?.length)),
        bank,
        { accountType },
      )
      if (!entries.length) return t('editor.needStatementRows')
      let debit = 0
      let credit = 0
      for (const line of entries) {
        if (!line.account) return t('editor.needAccounts')
        debit += Number(line.debit_cents || 0)
        credit += Number(line.credit_cents || 0)
      }
      if (!(debit > 0 && debit === credit)) {
        return t('editor.needBalance', {
          debit: formatEurInput(debit, { emptyZero: true }),
          credit: formatEurInput(credit, { emptyZero: true }),
        })
      }
      return null
    }
    const expanded = builtLines()
    if (!expanded.length) return t('editor.needLines')
    let debit = 0
    let credit = 0
    for (const line of expanded) {
      if (!line.account) return t('editor.needAccounts')
      debit += parseEurInput(line.debit)
      credit += parseEurInput(line.credit)
    }
    if (!(debit > 0 && debit === credit)) {
      return t('editor.needBalance', {
        debit: formatEurInput(debit, { emptyZero: true }),
        credit: formatEurInput(credit, { emptyZero: true }),
      })
    }
    return null
  }

  function canPost(): boolean {
    return postBlockedReason() === null
  }

  function canSaveDraft(): boolean {
    return Boolean(date && dirty)
  }

  async function persist(nextTila: number, _opts?: { close?: boolean }) {
    setSaving(true)
    setError(null)
    try {
      if (unchangedDraft && existing && nextTila >= 100) {
        // Status + number only; lines are not rewritten (Kitsas PATCH).
        await postVoucher(existing.id)
        const posted = await fetchVoucher(existing.id)
        if (shownIdRef.current === existing.id) applyLoaded(posted, { asCopy: false, keepTab: true })
        return
      }
      let entries: SaveVoucherInput['entries']
      if (type === 800) {
        entries = []
      } else if (layout === 'statement') {
        const rows = tab === 'entries' ? statementRowsFromLines(lines) : statementRows
        if (tab === 'entries') setStatementRows(rows)
        entries = await statementSaveEntries(rows)
      } else {
        entries = entriesFromDrafts(builtLines(), { date, title, partnerName: partner }, loadedHeader)
      }
      const json: Record<string, unknown> = { ...(existing?.json || {}) }
      if (notes.trim()) json.info = notes.trim()
      else delete json.info
      if (huomio) json.huomio = true
      else delete json.huomio
      if (type === 400) {
        // Merged into json.tiliote on save (other tiliote keys are kept).
        json.bank_statement = {
          start_date: start_date || date,
          end_date: end_date || date,
          account: Number(bankAccount),
        }
      }
      const saved = await saveVoucher(
        {
          date,
          type,
          status: nextTila,
          title,
          partner: partner ? { name: partner } : null,
          json,
          entries,
          // Only a number changed by hand; otherwise posting numbers like Kitsas.
          ...(docNumber != null && docNumber !== existing?.doc_number ? { doc_number: docNumber } : {}),
        } satisfies SaveVoucherInput,
        voucherId ?? undefined,
      )
      for (const file of files) await uploadAttachment(saved.id, file)
      setFiles([])
      // No separate view page: always stay in the editor. Esc / Peru leave to the parent.
      if (voucherId == null || voucherId !== saved.id) {
        onSaved(saved.id, { stay: true })
        return
      }
      const fresh = await fetchVoucher(saved.id)
      // The address moved to another voucher during the save: that one is loading, not this.
      if (shownIdRef.current === saved.id) applyLoaded(fresh, { asCopy: false, keepTab: true })
    } catch (err) {
      failed(
        err,
        nextTila >= 100 ? 'editor.saveFailed' : nextTila === STATUS_TEMPLATE ? 'editor.templateFailed' : 'editor.draftFailed',
      )
    } finally {
      setSaving(false)
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canPost()) return
    await persist(status >= 100 ? status : 100, { close: true })
  }

  const linesTable = type !== 800 ? (
        <section className="entries-edit">
          {entriesOnly && existing ? <p className="hint">{t('editor.assistantUnavailable')}</p> : null}
          <table className="ledger-table editor-table" onMouseOver={showCutText}>
            {/* Fixed layout: the VAT pickers get their own width instead of a sixth of the row. */}
            <colgroup>
              <col />
              <col />
              <col className="editor-col-amount" />
              <col className="editor-col-amount" />
              {vatLiable ? <col className="editor-col-vat" /> : null}
              <col className="editor-col-allocation" />
              {type === 400 ? <col className="editor-col-split" /> : null}
            </colgroup>
            <thead>
              <tr>
                <th>{t('table.account')}</th>
                <th>{t('table.description')}</th>
                <th className="amount">{t('table.debit')}</th>
                <th className="amount">{t('table.credit')}</th>
                {vatLiable ? <th>{t('table.vat')}</th> : null}
                <th>{t('table.allocation')}</th>
                {type === 400 ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => (
                <tr key={i}>
                  <td>
                    <SearchSelect
                      items={accountItems}
                      value={line.account}
                      onChange={(v) => updateLine(i, { account: v })}
                      placeholder={t('editor.searchAccount')}
                    />
                  </td>
                  <td>
                    <input
                      value={line.description}
                      onChange={(e) => updateLine(i, { description: e.target.value })}
                    />
                  </td>
                  <td>
                    <EuroInput
                      value={line.debit}
                      onChange={(debit) => updateLine(i, { debit, credit: '' })}
                    />
                  </td>
                  <td>
                    <EuroInput
                      value={line.credit}
                      onChange={(credit) => updateLine(i, { credit, debit: '' })}
                    />
                  </td>
                  {vatLiable ? (
                    <td>
                      <VatSelect
                        value={vatKey(Number(line.vat_code || 0), Number(line.vat_percent || 0))}
                        voucherType={type}
                        aria-label={t('table.vat')}
                        onChange={(key) => {
                          const c = vatFromKey(key)
                          updateLine(i, {
                            vat_code: String(c.code),
                            vat_percent: c.percent ? String(c.percent) : '',
                          })
                        }}
                      />
                    </td>
                  ) : null}
                  <td>
                    <SearchSelect
                      items={allocationItems}
                      value={line.allocation}
                      onChange={(v) => updateLine(i, { allocation: v })}
                    />
                  </td>
                  {type === 400 && existing ? (
                    <td>
                      <button
                        type="button"
                        className="btn-small"
                        onClick={async () => {
                          // The table row's own stored line, not existing.entries[i]: rows can
                          // be added, removed or reordered before saving.
                          const lineId = line.id
                          if (lineId == null) {
                            window.alert(t('editor.statementSaveBeforeSplit'))
                            return
                          }
                          if (!confirmLeave()) return
                          try {
                            const row = statementRows.find(
                              (r) =>
                                r.bankEntryId === lineId || r.entryIds?.includes(lineId),
                            )
                            const own = await splitBankStatement(
                              existing.id,
                              lineId,
                              undefined,
                              row?.entryIds,
                            )
                            onSaved(own.id, { stay: true })
                          } catch (err) {
                            failed(err)
                          }
                        }}
                      >
                        {t('editor.splitOff')}
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="assistant-row-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setLines((prev) => [...prev, { ...EMPTY_LINE }])}
            >
              {t('editor.addLine')}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={lines.length < 2}
              onClick={() => setLines((prev) => (prev.length < 2 ? prev : prev.slice(0, -1)))}
            >
              {t('editor.removeLine')}
            </button>
          </div>
        </section>
  ) : (
    <p className="muted">{t('editor.noLinesOnAttachment')}</p>
  )

  const canDelete =
    existing != null && DELETABLE_TYPES.has(existing.type) && existing.status >= 50
  const canDeleteAttachment = existing != null && existing.status >= 50
  function onDeleteExistingAttachment(id: number) {
    if (!existing || !canDeleteAttachment) return
    const att = existing.attachments.find((a) => a.id === id)
    const name = att?.name || String(id)
    if (!window.confirm(t('editor.deleteAttachmentConfirm', { name }))) return
    void (async () => {
      try {
        await deleteAttachment(id)
        const fresh = await fetchVoucher(existing.id)
        if (shownIdRef.current === existing.id) setExisting(fresh)
      } catch (err) {
        failed(err, 'editor.deleteAttachmentFailed')
      }
    })()
  }
  const blockedReason = postBlockedReason()
  const readyToPost = blockedReason == null
  const readyToDraft = canSaveDraft()
  // An earlier failure of another voucher is not shown: that address loads (or fails) on its own.
  const loadFailed = loadFailure != null && loadFailure.id === (voucherId ?? copyFromId ?? null)

  actionsRef.current = {
    requestCancel,
    savePosted: (opts?: { close?: boolean }) => {
      if (!readyToPost || saving) return
      void persist(status >= 100 ? status : 100, opts)
    },
    saveDraft: (opts?: { close?: boolean }) => {
      if (!showDraft || !readyToDraft || saving) return
      void persist(50, opts)
    },
    explainCannotSave: () => {
      if (blockedReason) window.alert(blockedReason)
    },
    goToVoucher: () => void goToVoucher(),
    printVoucher,
    copyAsNew,
    toggleHuomio: () => setHuomio((v) => !v),
    goPrev: () => openNeighbor(neighbors.prev),
    goNext: () => openNeighbor(neighbors.next),
    showDraft,
    canPost: readyToPost,
    canSaveDraft: readyToDraft,
    loadFailed,
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const a = actionsRef.current
      const mod = e.ctrlKey || e.metaKey
      if (e.key === 'Escape') {
        if (document.querySelector('.search-select-list, .editor-menu-list')) return
        e.preventDefault()
        a.requestCancel()
        return
      }
      // Nothing to save, print or copy: only Esc (back) works while the voucher could not be loaded.
      if (a.loadFailed) return
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault()
        a.goPrev()
        return
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault()
        a.goNext()
        return
      }
      if (!mod) return
      const key = e.key.toLowerCase()
      if (key === 's') {
        e.preventDefault()
        if (e.shiftKey) {
          if (a.canPost) a.savePosted()
          else a.explainCannotSave()
        } else if (a.canPost) {
          a.savePosted({ close: true })
        } else {
          a.explainCannotSave()
        }
      } else if (key === 'g') {
        e.preventDefault()
        a.goToVoucher()
      } else if (key === 'p') {
        e.preventDefault()
        a.printVoucher()
      } else if (key === 't') {
        e.preventDefault()
        a.copyAsNew()
      } else if (key === 'h') {
        e.preventDefault()
        a.toggleHuomio()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (loadFailed) {
    return (
      <div className="ledger voucher-load-failed">
        <button type="button" className="back-btn" onClick={onCancel}>
          {backLabel ?? t('editor.cancel')}
        </button>
        <p className="error" role="alert">
          {loadFailure.notFound
            ? t('editor.notFound', { id: loadFailure.id })
            : t('editor.loadFailed', { id: loadFailure.id, error: loadFailure.detail })}
        </p>
      </div>
    )
  }

  const year = date.slice(0, 4)
  const visibleTabs = EDITOR_TABS.filter(
    (item) => item.id !== 'book' || (hasBookTab(type) && !entriesOnly),
  )
  const activeTab = visibleTabs.some((item) => item.id === tab) ? tab : visibleTabs[0]?.id
  const statementBook = layout === 'statement' && activeTab === 'book'

  return (
    <form className="editor voucher-work" onSubmit={onSubmit}>
      <div className={`editor-scroll${statementBook ? ' is-statement-book' : ''}`}>
      <AttachmentDropzone
        files={files}
        existing={existing?.attachments.map((item) => ({
          id: item.id,
          name: item.name || item.role_name,
          type: item.type,
        }))}
        onAdd={addFiles}
        onRemove={(i) => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
        onDeleteExisting={canDeleteAttachment ? onDeleteExistingAttachment : undefined}
      />

      <div className="voucher-meta-row">
        <label>
          {t('editor.voucherType')}
          <TypeSelect value={type} onChange={changeType} fixedMenu />
        </label>
        <label>
          {t('editor.voucherDate')}
          <input
            type="date"
            value={date}
            required
            {...nativePickerFocusProps(getBcp47())}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="grow">
          {t('editor.title')}
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </div>

      <div className="editor-tabs" role="tablist">
        {visibleTabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            className={activeTab === item.id ? 'is-active' : ''}
            aria-selected={activeTab === item.id}
            onClick={() => {
              // Only fields edited in the form replace the lines (with the stored line ids).
              if (item.id === 'entries' && assistantActive && assistantEdited) {
                const built = rebuiltFromAssistant()
                if (built.length) {
                  setLines(built)
                  setAssistantBaseline(packAssistant(assistantRows, paymentAccount))
                }
              }
              if (item.id === 'entries' && transferActive && transferEdited) {
                const built = rebuiltFromTransfer()
                if (built.length) {
                  setLines(built)
                  setTransferBaseline(packTransfer(fromAccount, toAccount, amount, transferDescription))
                }
              }
              if (item.id === 'entries' && layout === 'statement') {
                setLines(linesFromStatement())
              }
              if (item.id === 'book' && layout === 'statement' && tab === 'entries') {
                setStatementRows(statementRowsFromLines(lines))
              }
              setTab(item.id)
            }}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>

      {activeTab === 'book' && assistantActive ? (
        <ExpenseIncomeForm
          type={type}
          methods={paymentMethods}
          methodId={methodId}
          onMethod={(id, account) => {
            setMethodId(id)
            if (account) setPaymentAccount(account)
          }}
          paymentAccount={paymentAccount}
          onPaymentAccount={setPaymentAccount}
          partner={partner}
          onPartner={setPartner}
          partnerItems={partnerItems}
          accountItems={accountItems}
          allocationItems={allocationItems}
          rows={assistantRows}
          selected={selectedRow}
          onSelect={setSelectedRow}
          showVat={vatLiable}
          onUpdateRow={(i, patch) =>
            setAssistantRows((prev) => prev.map((row, idx) => (idx === i ? { ...row, ...patch } : row)))
          }
          onAddRow={() => {
            setAssistantRows((prev) => {
              const current = prev[selectedRow] ?? prev[0]
              return [
                ...prev,
                {
                  ...EMPTY_ASSISTANT_ROW,
                  account: current?.account ?? '',
                  vatChoice:
                    current?.vatChoice || defaultVatChoice(type),
                  allocation: current?.allocation || '0',
                },
              ]
            })
            setSelectedRow(assistantRows.length)
          }}
          onRemoveRow={() => {
            if (assistantRows.length < 2) return
            setAssistantRows((prev) => prev.filter((_, i) => i !== selectedRow))
            setSelectedRow((i) => Math.max(0, i - 1))
          }}
        />
      ) : null}

      {activeTab === 'book' && transferActive ? (
        <TransferForm
          fromAccount={fromAccount}
          toAccount={toAccount}
          amount={amount}
          description={transferDescription}
          accountItems={accountItems}
          onFromAccount={setFromAccount}
          onToAccount={setToAccount}
          onAmount={setAmount}
          onDescription={setTransferDescription}
        />
      ) : null}

      {activeTab === 'book' && layout === 'statement' ? (
        <StatementEditor
          startDate={start_date}
          endDate={end_date}
          bankAccount={bankAccount}
          voucherId={existing?.id ?? voucherId}
          ownRows={statementRows}
          onOwnRowsChange={setStatementRows}
          onStartDate={setStartDate}
          onEndDate={setEndDate}
          onBankAccount={setBankAccount}
          bankItems={bankItems}
          accountItems={accountItems}
          allocationItems={allocationItems}
          vatLiable={vatLiable}
          onOpenVoucher={(id) => {
            if (!confirmLeave()) return
            const statementId = existing?.id ?? voucherId
            if (statementId != null) {
              onOpenVoucher(id, { fromStatementId: statementId })
              return
            }
            onOpenVoucher(id)
          }}
          onSplitRow={(row) => {
            void (async () => {
              if (!existing || !row.bankEntryId) {
                window.alert(t('editor.statementSaveBeforeSplit'))
                return
              }
              if (!confirmLeave()) return
              try {
                const own = await splitBankStatement(
                  existing.id,
                  row.bankEntryId,
                  undefined,
                  row.entryIds,
                )
                onSaved(own.id, { stay: true })
              } catch (err) {
                window.alert(err instanceof Error ? err.message : String(err))
              }
            })()
          }}
        />
      ) : null}

      {activeTab === 'entries' ? linesTable : null}

      {activeTab === 'notes' ? (
        <section className="notes-tab">
          <textarea
            className="notes-edit"
            rows={10}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('editor.notesPlaceholder')}
          />
        </section>
      ) : null}

      {activeTab === 'attachments' ? (
        <section className="attachments-tab">
          <AttachmentGallery
            pending={files}
            existing={existing?.attachments}
            onRemovePending={(i) => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
            onDeleteExisting={canDeleteAttachment ? onDeleteExistingAttachment : undefined}
          />
        </section>
      ) : null}

      {activeTab === 'log' ? (
        <section className="log-tab">
          {existing?.log?.length ? (
            <table className="ledger-table zebra dense">
              <thead>
                <tr>
                  <th>{t('editor.logTime')}</th>
                  <th>{t('editor.logUser')}</th>
                  <th>{t('table.status')}</th>
                </tr>
              </thead>
              <tbody>
                {existing.log.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.time || '—'}</td>
                    <td>{entry.user_id || '—'}</td>
                    <td>{voucherStatusName(entry.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">{t('editor.logEmpty')}</p>
          )}
        </section>
      ) : null}
      </div>

      {error ? (
        <div className="editor-action-error" role="alert">
          <p className="error">
            {error.lead ? <strong>{error.lead}</strong> : null}
            {error.lead ? ' ' : null}
            {error.detail}
          </p>
          <button
            type="button"
            className="app-alert-dismiss"
            aria-label={t('editor.dismissError')}
            title={t('editor.dismissError')}
            onClick={() => setError(null)}
          >
            ×
          </button>
        </div>
      ) : null}
      <div className="editor-footer">
        <div className="editor-footer-left">
          {voucherId != null ? (
            <>
              <button
                type="button"
                className="editor-tool-btn"
                disabled={!neighbors.prev}
                aria-label={t('editor.prevVoucher')}
                title={t('editor.prevVoucher')}
                onClick={() => openNeighbor(neighbors.prev)}
              >
                <ToolGlyph>
                  <path
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M14.8 5.2 8.2 12l6.6 6.8"
                  />
                </ToolGlyph>
              </button>
              <span className="editor-doc-number">{docNumber ?? '—'}</span>
              <button
                type="button"
                className="editor-tool-btn"
                disabled={!neighbors.next}
                aria-label={t('editor.nextVoucher')}
                title={t('editor.nextVoucher')}
                onClick={() => openNeighbor(neighbors.next)}
              >
                <ToolGlyph>
                  <path
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9.2 5.2 15.8 12 9.2 18.8"
                  />
                </ToolGlyph>
              </button>
              {year ? <span className="editor-doc-year">{year}</span> : null}
            </>
          ) : (
            <span className="editor-doc-new">{t('editor.newTitle')}</span>
          )}
          <button
            type="button"
            className={`editor-tool-btn editor-attention${huomio ? ' is-on' : ''}`}
            aria-pressed={huomio}
            aria-label={t('editor.attention')}
            title={t('editor.attentionHint')}
            onClick={() => setHuomio((v) => !v)}
          >
            !
          </button>
          {showDraft ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={saving || !readyToDraft}
              title={
                readyToDraft
                  ? t('editor.saveDraftHint')
                  : dirty
                    ? t('editor.needDate')
                    : t('editor.needChanges')
              }
              onClick={() => void persist(50)}
            >
              {t('editor.saveDraft')}
            </button>
          ) : null}
        </div>
        <div className="editor-actions">
          <button
            type="submit"
            className="btn-primary"
            disabled={saving || !readyToPost}
            title={readyToPost ? t('editor.doneHint') : blockedReason || t('editor.doneHint')}
          >
            {saving ? t('editor.saving') : t('editor.done')}
          </button>
          <button
            type="button"
            className="btn-secondary"
            title={t('editor.cancelHint')}
            onClick={requestCancel}
          >
            {t('editor.cancel')}
          </button>
          <EditorMenu
            label={t('editor.moreActions')}
            items={[
              {
                id: 'go',
                label: t('editor.goToVoucher'),
                shortcut: t('editor.shortcutGo'),
                icon: 'search',
                onSelect: () => void goToVoucher(),
              },
              {
                id: 'print',
                label: t('editor.printVoucher'),
                shortcut: t('editor.shortcutPrint'),
                icon: 'print',
                onSelect: printVoucher,
              },
              {
                id: 'copy',
                label: t('editor.copyAsNew'),
                shortcut: t('editor.shortcutCopy'),
                icon: 'copy',
                disabled: !voucherId || dirty,
                onSelect: copyAsNew,
              },
              {
                id: 'template',
                label: t('editor.saveAsTemplate'),
                icon: 'template',
                disabled: voucherId != null || saving,
                onSelect: () => void persist(STATUS_TEMPLATE),
              },
              {
                id: 'delete',
                label: t('editor.deleteVoucher'),
                icon: 'trash',
                disabled: !canDelete || saving,
                onSelect: () => void removeVoucher(),
              },
              {
                id: 'clear',
                label: t('editor.clearEntries'),
                icon: 'broom',
                onSelect: clearEntries,
              },
              {
                id: 'number',
                label: t('editor.changeDocNumber'),
                icon: 'numbers',
                onSelect: () => void changeDocNumber(),
              },
            ]}
          />
        </div>
      </div>
      {numberPrompt.dialog}
    </form>
  )
}
