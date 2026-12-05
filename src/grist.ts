// Runs one mission inside a real Grist (grist-static: Grist and its Python
// engine in the browser, no server). Loads the mission's data, applies its
// setup as ordinary Grist actions, clears the undo history so the player
// cannot undo the setup, places the cursor, then exposes a read-only view of
// the document (`G`) for the mission checks. Mouse presses inside Grist are
// counted: they are allowed, they only cost time.

declare const bootstrapGrist: (opts: any) => void;

export type Rec = { id: number; [col: string]: any };
export type ColInfo = { colId: string; label: string; type: string; isFormula: boolean; formula: string };

export interface G {
  /** All records of a table, in row order (manualSort), ignoring filters. */
  rows(table?: string): Rec[];
  /** Records shown in the active widget (after filters), in display order. */
  visible(): Rec[];
  find(col: string, value: any, table?: string): Rec | undefined;
  cols(table?: string): ColInfo[];
  /** Column ids shown in the active widget, left to right. */
  fields(): string[];
  cursor(): { rowId: number | 'new'; rowIndex: number; fieldIndex: number; colId: string };
  /** Selected range in the active widget (row and field indexes, inclusive). */
  selection(): { r0: number; r1: number; c0: number; c1: number };
  /** Active filters of the active widget, by column id. */
  filters(): Record<string, { included?: any[]; excluded?: any[] }>;
  cardOpen(): boolean;
  /** Name of the page shown. */
  page(): string;
  mainTable: string;
}

export type ColSpec = { id: string; label?: string; type?: string; formula?: string; isFormula?: boolean };
export type ExtraTable = { table: string; cols: ColSpec[]; rows: Record<string, any[]>; show?: boolean };

export type Setup = {
  table: string;
  /** Page name shown in Grist's left panel. */
  page: string;
  csv: string;
  /** Column changes after the CSV import (type, label, formula). */
  modify?: Record<string, Partial<ColSpec>>;
  /** Columns added to the main table, in order. */
  addCols?: ColSpec[];
  extra?: ExtraTable[];
  /** Where the cursor starts: a row of the main table (by its first column's value, or index) and a column id. */
  cursor?: { row: string | number; col: string };
  /** Actions sent after the undo history is cleared, one undo step each, so the player can undo them. */
  sabotage?: (g: G) => any[];
  /** Actions sent then undone, so the player can redo them. */
  undone?: (g: G) => any[];
};

export type Session = {
  g: G;
  clicks(): number;
  focus(): void;
  destroy(): void;
  onActivity(cb: () => void): void;
  win: any;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T | undefined | null | false, timeout = 60000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    let v: any;
    try { v = fn(); } catch { v = undefined; }
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('Grist did not load in time');
    await wait(50);
  }
}

export async function mount(container: HTMLElement, setup: Setup, docName: string): Promise<Session> {
  container.innerHTML = '';
  const host = document.createElement('div');
  host.className = 'grist-host';
  container.appendChild(host);
  // Grist reopens a document where its cursor last was (open record card
  // included), and every grist-static document shares one id: forget it.
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('grist-last-position')) localStorage.removeItem(k);
  } catch {}
  bootstrapGrist({ initialContent: setup.csv, name: docName, element: host });

  const iframe = await until(() => host.querySelector('iframe') as HTMLIFrameElement | null);
  const win: any = await until(() => {
    const w: any = iframe.contentWindow;
    return w?.gristDocPageModel?.gristDoc?.get() && w.document.querySelector('.field_clip') ? w : null;
  });
  const gd = win.gristDocPageModel.gristDoc.get();
  const docData = gd.docData;

  // The CSV becomes table "Data"; give it the mission's name.
  const imported = docData.getTable('_grist_Tables').getRecords()[0].tableId;
  const actions: any[] = [];
  if (imported !== setup.table) actions.push(['RenameTable', imported, setup.table]);
  actions.push(['UpdateRecord', '_grist_Views', 1, { name: setup.page }]);
  for (const [colId, spec] of Object.entries(setup.modify || {})) {
    const m: any = {};
    if (spec.type) m.type = spec.type;
    if (spec.label) { m.label = spec.label; m.untieColIdFromLabel = true; }
    if (spec.formula !== undefined) { m.formula = spec.formula; m.isFormula = spec.isFormula ?? true; }
    actions.push(['ModifyColumn', setup.table, colId, m]);
  }
  for (const c of setup.addCols || []) actions.push(['AddColumn', setup.table, c.id, colProps(c)]);
  await docData.sendActions(actions);
  // Labels of added columns (AddColumn takes the id as label).
  const relabel: any[] = [];
  for (const c of setup.addCols || []) if (c.label) relabel.push(['ModifyColumn', setup.table, c.id, { label: c.label, untieColIdFromLabel: true }]);
  if (relabel.length) await docData.sendActions(relabel);

  for (const x of setup.extra || []) {
    await docData.sendActions([
      ['AddTable', x.table, x.cols.map((c) => ({ id: c.id, ...colProps(c) }))],
      ['BulkAddRecord', x.table, Object.values(x.rows)[0].map(() => null), x.rows],
    ]);
    const lab = x.cols.filter((c) => c.label).map((c) => ['ModifyColumn', x.table, c.id, { label: c.label, untieColIdFromLabel: true }]);
    if (lab.length) await docData.sendActions(lab);
    if (x.show) {
      const tableRef = docData.getTable('_grist_Tables').getRecords().find((r: any) => r.tableId === x.table).id;
      await docData.sendAction(['CreateViewSection', tableRef, 1, 'record', null, null]);
    }
  }

  const g = makeG(win, setup.table);

  // Columns added by the setup are not always added to the page's widgets.
  const sectionsOf = (table: string) => {
    const tref = docData.getTable('_grist_Tables').getRecords().find((r: any) => r.tableId === table).id;
    return docData.getTable('_grist_Views_section').getRecords()
      .filter((s: any) => s.tableRef === tref && s.parentId === 1 && s.parentKey === 'record');
  };
  const fieldActions: any[] = [];
  const addMissing = (table: string, colIds: string[]) => {
    const cols = docData.getTable('_grist_Tables_column').getRecords();
    const fields = docData.getTable('_grist_Views_section_field').getRecords();
    for (const sec of sectionsOf(table)) {
      const pos = Math.max(0, ...fields.filter((f: any) => f.parentId === sec.id).map((f: any) => f.parentPos));
      colIds.forEach((colId, k) => {
        const tref = sec.tableRef;
        const col = cols.find((c: any) => c.parentId === tref && c.colId === colId);
        if (col && !fields.some((f: any) => f.parentId === sec.id && f.colRef === col.id)) {
          fieldActions.push(['AddRecord', '_grist_Views_section_field', null, { parentId: sec.id, colRef: col.id, parentPos: pos + k + 1 }]);
        }
      });
    }
  };
  addMissing(setup.table, (setup.addCols || []).map((c) => c.id));
  for (const x of setup.extra || []) if (x.show) addMissing(x.table, x.cols.map((c) => c.id));
  if (fieldActions.length) await docData.sendActions(fieldActions);

  // Place the cursor in the main table's widget.
  const sections = () => gd.viewModel.viewSections().all();
  const main = await until(() => sections().find((s: any) => s.tableId() === setup.table && s.viewInstance()));
  gd.viewModel.activeSectionId(main.getRowId());
  await docData.sendAction(['UpdateRecord', '_grist_Views_section', main.getRowId(), { title: setup.page }]);
  if (setup.cursor) {
    const rows = g.rows();
    const firstCol = g.fields()[0];
    const r = typeof setup.cursor.row === 'number' ? rows[setup.cursor.row] : rows.find((x) => x[firstCol] === setup.cursor!.row);
    // Added columns reach the widget a moment after the action.
    const fieldIndex = await until(() => { const i = g.fields().indexOf(setup.cursor!.col); return i >= 0 ? i + 1 : 0; }, 3000).catch(() => 1) - 1;
    await gd.recursiveMoveToCursorPos({ rowId: r?.id ?? rows[0].id, fieldIndex, sectionId: main.getRowId() }, true);
  }

  // The setup is not the player's to undo.
  const u = gd._undoStack;
  if (u) { u._stack.length = 0; u._pointer = 0; }

  // Each sabotage action is its own undo step.
  for (const a of setup.sabotage?.(g) || []) await docData.sendActions([a]);
  if (setup.undone) {
    for (const a of setup.undone(g)) await docData.sendActions([a]);
    for (const _ of setup.undone(g)) await u.sendUndoAction();
  }

  // Mouse presses inside Grist cost time.
  let clicks = 0;
  const onDown = (e: MouseEvent) => { if (e.isTrusted) clicks++; };
  win.document.addEventListener('mousedown', onDown, true);
  const listeners: (() => void)[] = [];
  const fire = () => listeners.forEach((f) => f());
  win.document.addEventListener('keyup', fire, true);
  win.document.addEventListener('mouseup', fire, true);
  docData.sendActionsDoneEmitter?.addListener?.(fire);

  const focus = () => {
    try { iframe.focus(); win.focus(); win.gristClipboardGrabFocus?.(); } catch {}
  };
  await wait(50);
  focus();

  return {
    g,
    win,
    clicks: () => clicks,
    focus,
    onActivity: (cb) => listeners.push(cb),
    destroy: () => { try { win.document.removeEventListener('mousedown', onDown, true); } catch {} container.innerHTML = ''; },
  };
}

function colProps(c: ColSpec) {
  const isFormula = c.isFormula ?? c.formula !== undefined;
  return { type: c.type ?? (isFormula ? 'Any' : 'Text'), isFormula, formula: c.formula ?? '' };
}

function makeG(win: any, mainTable: string): G {
  const gd = () => win.gristDocPageModel.gristDoc.get();
  const data = () => gd().docData;
  const section = () => gd().viewModel.activeSection();
  const recs = (table: string, ids: any[]) => {
    const t = data().getTable(table);
    const colIds: string[] = t.getColIds();
    return ids.filter((id) => typeof id === 'number').map((id) => {
      const r: Rec = { id };
      for (const c of colIds) if (c !== 'id' && c !== 'manualSort') r[c] = t.getValue(id, c);
      return r;
    });
  };
  const fieldIds = (s: any) => s.viewFields().peek().map((f: any) => f.colId());

  const g: G = {
    mainTable,
    rows(table = mainTable) {
      const t = data().getTable(table);
      const ids = [...t.getRowIds()];
      const ms = t.getColIds().includes('manualSort');
      if (ms) ids.sort((a: number, b: number) => t.getValue(a, 'manualSort') - t.getValue(b, 'manualSort'));
      return recs(table, ids);
    },
    visible() {
      const s = section();
      return recs(s.tableId(), s.viewInstance().sortedRows.getKoArray().peek());
    },
    find(col, value, table = mainTable) {
      return g.rows(table).find((r) => r[col] === value);
    },
    cols(table = mainTable) {
      const tref = data().getTable('_grist_Tables').getRecords().find((r: any) => r.tableId === table)?.id;
      return data().getTable('_grist_Tables_column').getRecords()
        .filter((c: any) => c.parentId === tref && c.colId !== 'manualSort' && !c.colId.startsWith('gristHelper'))
        .sort((a: any, b: any) => a.parentPos - b.parentPos)
        .map((c: any) => ({ colId: c.colId, label: c.label, type: c.type, isFormula: c.isFormula, formula: c.formula }));
    },
    fields() { return fieldIds(section()); },
    cursor() {
      const c = gd().cursorPosition.get() || {};
      const f = fieldIds(section());
      return { rowId: c.rowId, rowIndex: c.rowIndex ?? 0, fieldIndex: c.fieldIndex ?? 0, colId: f[c.fieldIndex ?? 0] };
    },
    selection() {
      const cs = section().viewInstance().cellSelector;
      const cur = g.cursor();
      if (!cs || cs.currentSelectType?.() === '') {
        return { r0: cur.rowIndex, r1: cur.rowIndex, c0: cur.fieldIndex, c1: cur.fieldIndex };
      }
      const rs = cs.row.start(), re = cs.row.end(), c0 = cs.col.start(), c1 = cs.col.end();
      return { r0: Math.min(rs, re), r1: Math.max(rs, re), c0: Math.min(c0, c1), c1: Math.max(c0, c1) };
    },
    filters() {
      const out: Record<string, any> = {};
      const af = section().activeFilters;
      const list = typeof af === 'function' ? af() : af.get();
      for (const f of list || []) {
        try { out[f.fieldOrColumn.colId()] = JSON.parse(f.filter()); } catch {}
      }
      return out;
    },
    cardOpen() { return !!win.document.querySelector('.test-record-card-popup-overlay'); },
    page() {
      const v = gd().activeViewId;
      const id = typeof v === 'function' ? v() : v.get();
      return data().getTable('_grist_Views').getValue(id, 'name');
    },
  };
  return g;
}
