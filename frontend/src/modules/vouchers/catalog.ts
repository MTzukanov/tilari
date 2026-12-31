import {
  TYPE_ACCRUAL,
  TYPE_ATTACHMENT_NOTE,
  TYPE_BANK_STATEMENT,
  TYPE_DEPRECIATION,
  TYPE_EXPENSE,
  TYPE_INCOME,
  TYPE_INCOME_TAX,
  TYPE_OPENING,
  TYPE_OTHER,
  TYPE_TRANSFER,
  TYPE_VAT_RETURN,
} from '../../book/vouchers'

/** Glyph ids shared by browse (`VoucherKind`) and the editor type combo. */
export type VoucherIconId =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'statement'
  | 'attachment'
  | 'vat'
  | 'yearend'
  | 'other'
  | 'memo'
  | 'payroll'
  | 'opening'
  | 'import'
  | 'invoice'

/** Which Kirjaa body the editor mounts for this type. */
export type EditorLayout = 'expense' | 'income' | 'transfer' | 'statement' | 'lines' | 'attachment'

export type VoucherTypeDef = {
  type: number
  icon: VoucherIconId
  kindClass: string
  layout: EditorLayout
  creatable: boolean
}

const TYPES: VoucherTypeDef[] = [
  { type: TYPE_EXPENSE, icon: 'expense', kindClass: 'kind-expense', layout: 'expense', creatable: true },
  { type: TYPE_INCOME, icon: 'income', kindClass: 'kind-income', layout: 'income', creatable: true },
  { type: TYPE_TRANSFER, icon: 'transfer', kindClass: 'kind-transfer', layout: 'transfer', creatable: true },
  { type: TYPE_OTHER, icon: 'other', kindClass: 'kind-other', layout: 'lines', creatable: true },
  { type: TYPE_BANK_STATEMENT, icon: 'statement', kindClass: 'kind-bank-statement', layout: 'statement', creatable: true },
  { type: TYPE_ATTACHMENT_NOTE, icon: 'attachment', kindClass: 'kind-attachment', layout: 'attachment', creatable: true },
  { type: 90, icon: 'import', kindClass: 'kind-other', layout: 'lines', creatable: false },
  { type: 110, icon: 'invoice', kindClass: 'kind-expense', layout: 'expense', creatable: false },
  { type: 120, icon: 'expense', kindClass: 'kind-expense', layout: 'expense', creatable: false },
  { type: 210, icon: 'invoice', kindClass: 'kind-income', layout: 'lines', creatable: false },
  { type: 214, icon: 'invoice', kindClass: 'kind-income', layout: 'lines', creatable: false },
  { type: 216, icon: 'invoice', kindClass: 'kind-income', layout: 'lines', creatable: false },
  { type: 500, icon: 'payroll', kindClass: 'kind-other', layout: 'lines', creatable: false },
  { type: 700, icon: 'memo', kindClass: 'kind-other', layout: 'lines', creatable: false },
  { type: TYPE_OPENING, icon: 'opening', kindClass: 'kind-other', layout: 'lines', creatable: false },
  { type: TYPE_VAT_RETURN, icon: 'vat', kindClass: 'kind-vat', layout: 'lines', creatable: false },
  { type: TYPE_DEPRECIATION, icon: 'yearend', kindClass: 'kind-yearend', layout: 'lines', creatable: false },
  { type: TYPE_ACCRUAL, icon: 'yearend', kindClass: 'kind-yearend', layout: 'lines', creatable: false },
  { type: TYPE_INCOME_TAX, icon: 'yearend', kindClass: 'kind-yearend', layout: 'lines', creatable: false },
]

const BY_TYPE = new Map(TYPES.map((d) => [d.type, d]))

const FALLBACK: VoucherTypeDef = {
  type: TYPE_OTHER,
  icon: 'other',
  kindClass: 'kind-other',
  layout: 'lines',
  creatable: false,
}

export function voucherTypeDef(type: number): VoucherTypeDef {
  return BY_TYPE.get(type) ?? { ...FALLBACK, type }
}

export function creatableVoucherTypes(): VoucherTypeDef[] {
  return TYPES.filter((d) => d.creatable)
}

const BROWSE_DEFAULT_TYPES = [
  TYPE_EXPENSE,
  TYPE_INCOME,
  TYPE_TRANSFER,
  TYPE_BANK_STATEMENT,
  TYPE_ATTACHMENT_NOTE,
  TYPE_OTHER,
  TYPE_VAT_RETURN,
  TYPE_ACCRUAL,
]

/**
 * Browse type filter: the everyday types, then every other type found in the book (`present`,
 * e.g. 500 Palkka, 700 Muistio, 9010 Tilinavaus) in catalog order; codes the catalog does not
 * know come last by number.
 */
export function browseFilterTypes(present: readonly number[] = []): VoucherTypeDef[] {
  const shown = new Set(BROWSE_DEFAULT_TYPES)
  const inBook = new Set(present.filter((type) => !shown.has(type)))
  const known = TYPES.filter((d) => inBook.has(d.type)).map((d) => d.type)
  const unknown = [...inBook].filter((type) => !BY_TYPE.has(type)).sort((a, b) => a - b)
  return [...BROWSE_DEFAULT_TYPES, ...known, ...unknown].map(voucherTypeDef)
}

export function hasBookTab(type: number): boolean {
  const layout = voucherTypeDef(type).layout
  return layout === 'expense' || layout === 'income' || layout === 'transfer' || layout === 'statement'
}

export function defaultEditorTab(type: number): EditorTab {
  const layout = voucherTypeDef(type).layout
  if (layout === 'attachment') return 'attachments'
  if (layout === 'lines') return 'entries'
  return 'book'
}

export type EditorTab = 'book' | 'entries' | 'notes' | 'attachments' | 'log'

export const EDITOR_TABS: { id: EditorTab; labelKey: string }[] = [
  { id: 'book', labelKey: 'editor.tabEntry' },
  { id: 'entries', labelKey: 'editor.tabLines' },
  { id: 'notes', labelKey: 'editor.tabNotes' },
  { id: 'attachments', labelKey: 'editor.tabAttachments' },
  { id: 'log', labelKey: 'editor.tabLog' },
]
