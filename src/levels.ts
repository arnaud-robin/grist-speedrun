// Levels and missions. Each mission loads a fresh Grist document, places the
// cursor, and checks the document's state after every key or click. Any way
// of reaching the goal counts, mouse included: the mouse just costs time.
//
// A mission's `steps` are both the hint shown to the player and the solution
// the tests replay with the keyboard.
import { t } from './i18n';
import type { G, Setup, Rec } from './grist';

export const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

/**
 * A step: a key combination ("Mod+ArrowDown", Mod is ⌘ on Mac and Ctrl
 * elsewhere), "type:text" to type text, or "menu:Label EN|Libellé FR" to
 * pick an item in the open menu with the arrow keys.
 */
export type Step = string;
export type Mission = {
  text: string;
  steps: () => Step[];
  /** Extra explanation under the hint. */
  note?: string;
  setup: () => Setup;
  check: (g: G) => boolean;
  /** Excluded from the random challenge. */
  noRandom?: boolean;
};
export type Level = { id: string; title: string; skills: string; emoji: string; par: number; missions: Mission[] };

const os = (pc: Step[], mac: Step[]) => () => (isMac ? mac : pc);
const same = (s: Step[]) => () => s;

// ---------- The data: the equipment inventory of an imaginary town hall ----------
type Item = [fr: string, en: string, service: string, qty: number, price: number, date: string];
const ITEMS: Item[] = [
  ['Agrafeuse', 'Stapler', 'Accueil', 4, 12.5, '2024-01-15'],
  ['Ordinateur portable', 'Laptop', 'DSI', 12, 899, '2024-02-03'],
  ['Écran 24 pouces', '24-inch monitor', 'DSI', 15, 179, '2024-02-03'],
  ['Clavier', 'Keyboard', 'DSI', 20, 29.9, '2024-02-10'],
  ['Chaise de bureau', 'Office chair', 'RH', 8, 249, '2024-03-01'],
  ['Imprimante', 'Printer', 'Accueil', 2, 349, '2024-03-12'],
  ["Cartouche d'encre", 'Ink cartridge', 'Accueil', 10, 39.9, '2024-03-12'],
  ['Ramette de papier', 'Ream of paper', 'Finances', 50, 5.2, '2024-03-20'],
  ['Vidéoprojecteur', 'Projector', 'Communication', 1, 599, '2024-04-02'],
  ['Tableau blanc', 'Whiteboard', 'RH', 2, 89, '2024-04-15'],
  ['Casque audio', 'Headset', 'Communication', 6, 59, '2024-04-22'],
  ['Webcam', 'Webcam', 'DSI', 9, 69, '2024-05-06'],
  ['Lampe de bureau', 'Desk lamp', 'Urbanisme', 7, 34.5, '2024-05-14'],
  ['Classeur', 'Binder', 'Finances', 40, 3.9, '2024-05-21'],
  ['Calculatrice', 'Calculator', 'Finances', 5, 19.9, '2024-06-03'],
  ['Disque dur externe', 'External hard drive', 'DSI', 3, 89, '2024-06-11'],
  ['Clé USB', 'USB stick', 'DSI', 25, 8.9, '2024-06-11'],
  ['Routeur Wi-Fi', 'Wi-Fi router', 'DSI', 2, 129, '2024-06-25'],
  ['Téléphone', 'Phone', 'Accueil', 6, 79, '2024-07-08'],
  ["Badge d'accès", 'Access badge', 'RH', 30, 4.5, '2024-07-15'],
  ['Armoire', 'Cabinet', 'Urbanisme', 2, 299, '2024-08-26'],
  ['Bureau assis-debout', 'Standing desk', 'RH', 3, 449, '2024-09-02'],
  ['Câble HDMI', 'HDMI cable', 'Communication', 12, 9.9, '2024-09-09'],
  ['Multiprise', 'Power strip', 'Urbanisme', 9, 14.9, '2024-09-16'],
  ['Destructeur de papier', 'Paper shredder', 'Finances', 1, 189, '2024-10-01'],
  ['Plastifieuse', 'Laminator', 'Communication', 1, 79, '2024-10-14'],
  ['Trombones', 'Paper clips', 'Accueil', 20, 1.5, '2024-11-04'],
  ['Post-it', 'Sticky notes', 'Urbanisme', 30, 2.9, '2024-11-18'],
];
const SERVICE_EN: Record<string, string> = {
  Accueil: 'Front desk', DSI: 'IT', RH: 'HR', Finances: 'Finance', Communication: 'Communications', Urbanisme: 'Planning',
};
const name = (i: Item) => t(i[0], i[1]);
const service = (s: string) => t(s, SERVICE_EN[s]);
const item = (fr: string) => {
  const i = ITEMS.find((x) => x[0] === fr);
  if (!i) throw new Error('unknown item ' + fr);
  return name(i);
};

const csvCell = (v: any) => {
  const s = String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const toCsv = (rows: any[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';

/**
 * Column ids of the inventory, in the player's language, since formulas use
 * them ($Prix in French, $Price in English). Labels differ only by accents.
 */
export const C = {
  item: t('Article', 'Item'),
  dept: t('Service', 'Department'),
  qty: t('Quantite', 'Quantity'),
  price: t('Prix', 'Price'),
  date: t('Achat', 'Purchased'),
};
const LABEL: Record<string, string> = { [C.qty]: t('Quantité', 'Quantity') };
const TABLE = t('Materiel', 'Equipment');

type InvOpts = {
  /** Change or insert rows (rows are [item, department, quantity, price, date]). */
  patch?: (rows: any[][]) => any[][];
};
/** The inventory as a mission setup. */
function inventory(opts: InvOpts & Partial<Setup> = {}): Setup {
  let rows: any[][] = ITEMS.map((i) => [name(i), service(i[2]), i[3], i[4], i[5]]);
  if (opts.patch) rows = opts.patch(rows);
  const csv = toCsv([[C.item, C.dept, C.qty, C.price, C.date], ...rows]);
  const modify: Setup['modify'] = { [C.date]: { type: 'Date' } };
  for (const [id, label] of Object.entries(LABEL)) if (label !== id) modify[id] = { ...modify[id], label };
  const { patch, ...rest } = opts;
  return { table: TABLE, page: t('Matériel', 'Equipment'), csv, ...rest, modify: { ...modify, ...(opts.modify || {}) } };
}
const indexOf = (fr: string) => ITEMS.findIndex((i) => i[0] === fr);

// ---------- Small check helpers ----------
const at = (g: G) => g.cursor();
const rowOf = (g: G, fr: string) => g.find(C.item, item(fr));
const near = (a: any, b: number) => typeof a === 'number' && Math.abs(a - b) < 1e-6;
const colByLabel = (g: G, label: string) => g.cols().find((c) => c.label.trim().toLowerCase() === label.toLowerCase());
const lastRow = (g: G) => g.rows().length - 1;
const lastField = (g: G) => g.fields().length - 1;
const field = (g: G, colId: string) => g.fields().indexOf(colId);
const todayUtc = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000;
};
/** A formula column gives the expected value on every row. */
const formulaGives = (g: G, colId: string, expected: (r: Rec) => any) => {
  const col = g.cols().find((c) => c.colId === colId);
  if (!col || !col.isFormula || !col.formula.trim()) return false;
  const rows = g.rows();
  return rows.length > 0 && rows.every((r) => {
    const want = expected(r), got = r[colId];
    return typeof want === 'number' ? near(got, want) : got === want;
  });
};
const DEL = os(['Delete'], ['Backspace']);

// ---------- Levels ----------
export const LEVELS: Level[] = [
  {
    id: 'move',
    title: t('Se déplacer', 'Moving around'),
    skills: t('Sauter au bout, revenir au début, chercher', 'Jump to the end, back to the start, search'),
    emoji: '🧭',
    par: 25,
    missions: [
      {
        text: t('Va à la dernière ligne du tableau.', 'Go to the last row of the table.'),
        steps: same(['Mod+ArrowDown']),
        setup: () => inventory({ cursor: { row: 2, col: C.item } }),
        check: (g) => at(g).rowIndex >= lastRow(g),
      },
      {
        text: t('Va à la dernière colonne de cette ligne.', 'Go to the last column of this row.'),
        steps: same(['End']),
        note: isMac ? t('Sur Mac, Fn + → fait Fin.', 'On a Mac, Fn + → is End.') : undefined,
        setup: () => inventory({ cursor: { row: 6, col: C.dept } }),
        check: (g) => at(g).fieldIndex === lastField(g) && at(g).rowIndex === 6,
      },
      {
        text: t('Reviens à la première colonne de cette ligne.', 'Go back to the first column of this row.'),
        steps: same(['Home']),
        note: isMac ? t('Sur Mac, Fn + ← fait Début.', 'On a Mac, Fn + ← is Home.') : undefined,
        setup: () => inventory({ cursor: { row: 9, col: C.date } }),
        check: (g) => at(g).fieldIndex === 0 && at(g).rowIndex === 9,
      },
      {
        text: t('Remonte tout en haut, sur la toute première cellule.', 'Go back up to the very first cell.'),
        steps: same(['Mod+ArrowUp', 'Home']),
        note: isMac ? t('Sur Mac, Fn + ← fait Début.', 'On a Mac, Fn + ← is Home.') : undefined,
        setup: () => inventory({ cursor: { row: ITEMS.length - 2, col: C.date } }),
        check: (g) => at(g).rowIndex === 0 && at(g).fieldIndex === 0,
      },
      {
        text: t('Trouve la ligne « Destructeur de papier ».', 'Find the "Paper shredder" row.'),
        steps: () => ['Mod+f', 'type:' + t('Destructeur', 'shredder'), 'Escape'],
        note: t('La recherche place le curseur sur la cellule trouvée.', 'Search puts the cursor on the matching cell.'),
        setup: () => inventory({ cursor: { row: 0, col: C.item } }),
        check: (g) => at(g).rowId === rowOf(g, 'Destructeur de papier')?.id,
      },
      {
        text: t('Ouvre la fiche de cette ligne.', 'Open this row as a card.'),
        steps: same(['Space']),
        note: t('Espace ouvre la fiche de la ligne, Échap la referme.', 'Space opens the row as a card, Escape closes it.'),
        setup: () => inventory({ cursor: { row: 8, col: C.item } }),
        check: (g) => g.cardOpen(),
      },
    ],
  },
  {
    id: 'select',
    title: t('Sélectionner', 'Selecting'),
    skills: t('Plages, colonnes, lignes, tout', 'Ranges, columns, rows, everything'),
    emoji: '🔲',
    par: 25,
    missions: [
      {
        text: t('Sélectionne cette cellule et les 3 du dessous.', 'Select this cell and the 3 below it.'),
        steps: same(['Shift+ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowDown']),
        setup: () => inventory({ cursor: { row: 2, col: C.qty } }),
        check: (g) => { const s = g.selection(), q = field(g, C.qty); return s.r0 === 2 && s.r1 === 5 && s.c0 === q && s.c1 === q; },
      },
      {
        text: t('Sélectionne la colonne Prix, d’ici jusqu’en bas.', 'Select the Price column from here to the bottom.'),
        steps: same(['Mod+Shift+ArrowDown']),
        setup: () => inventory({ cursor: { row: 0, col: C.price } }),
        check: (g) => { const s = g.selection(), p = field(g, C.price); return s.r0 === 0 && s.r1 >= lastRow(g) && s.c0 === p && s.c1 === p; },
      },
      {
        text: t('Sélectionne toute cette ligne, d’ici jusqu’à la dernière colonne.', 'Select this whole row, from here to the last column.'),
        steps: same(['Mod+Shift+ArrowRight']),
        setup: () => inventory({ cursor: { row: 4, col: C.item } }),
        check: (g) => { const s = g.selection(); return s.r0 === 4 && s.r1 === 4 && s.c0 === 0 && s.c1 === lastField(g); },
      },
      {
        text: t('Sélectionne tout le tableau.', 'Select the whole table.'),
        steps: same(['Mod+a']),
        setup: () => inventory({ cursor: { row: 10, col: C.dept } }),
        check: (g) => { const s = g.selection(); return s.r0 === 0 && s.r1 >= lastRow(g) && s.c0 === 0 && s.c1 === lastField(g); },
      },
      {
        text: t('Efface les 4 « À VÉRIFIER » de la colonne Notes.', 'Clear the 4 "CHECK ME" in the Notes column.'),
        steps: () => ['Shift+ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowDown', ...DEL()],
        note: t('Sélectionne, puis Suppr (ou ⌫) vide toutes les cellules d’un coup.', 'Select, then Delete (or ⌫) clears every cell at once.'),
        setup: () => {
          const v = t('À VÉRIFIER', 'CHECK ME');
          const notes = ITEMS.map((_, i) => (i >= 3 && i <= 6 ? v : ''));
          return inventory({
            addCols: [{ id: 'Notes', type: 'Text' }],
            sabotage: (g) => [['BulkUpdateRecord', TABLE, g.rows().map((r) => r.id), { Notes: notes }]],
            cursor: { row: 3, col: 'Notes' },
          });
        },
        check: (g) => !g.rows().some((r) => r.Notes === t('À VÉRIFIER', 'CHECK ME')),
      },
    ],
  },
  {
    id: 'edit',
    title: t('Saisir', 'Typing'),
    skills: t('Remplacer, compléter, dater, cocher, effacer', 'Replace, append, date, tick, clear'),
    emoji: '✍️',
    par: 35,
    missions: [
      {
        text: t('On a reçu 12 webcams, pas 9 : corrige la quantité.', 'We received 12 webcams, not 9: fix the quantity.'),
        steps: same(['type:12', 'Enter']),
        note: t('Quand toute la valeur est fausse, tape directement : le texte remplace la cellule.', 'When the whole value is wrong, just type: it replaces the cell.'),
        setup: () => inventory({ cursor: { row: indexOf('Webcam'), col: C.qty } }),
        check: (g) => rowOf(g, 'Webcam')?.[C.qty] === 12,
      },
      {
        text: t('Ajoute « (lot de 2) » à la fin de « Casque audio ».', 'Add " (pack of 2)" at the end of "Headset".'),
        steps: () => ['Enter', 'type:' + t(' (lot de 2)', ' (pack of 2)'), 'Enter'],
        note: t('Entrée ouvre la cellule sans l’effacer, curseur à la fin (F2 fait pareil). Taper directement la remplacerait.', 'Enter opens the cell without wiping it, cursor at the end (F2 does the same). Typing straight away would replace it.'),
        setup: () => inventory({ cursor: { row: indexOf('Casque audio'), col: C.item } }),
        check: (g) => g.rows()[indexOf('Casque audio')]?.[C.item] === item('Casque audio') + t(' (lot de 2)', ' (pack of 2)'),
      },
      {
        text: t('Mets la date du jour dans « Achat » pour la plastifieuse.', 'Put today’s date in "Purchased" for the laminator.'),
        steps: same(['Mod+;']),
        setup: () => inventory({ cursor: { row: indexOf('Plastifieuse'), col: C.date } }),
        check: (g) => {
          const v = rowOf(g, 'Plastifieuse')?.[C.date];
          return typeof v === 'number' && Math.abs(v - todayUtc()) <= 86400;
        },
      },
      {
        text: t('Coche « Livré » pour cette ligne.', 'Tick "Delivered" for this row.'),
        steps: same(['Enter']),
        note: t('Entrée coche ou décoche une case.', 'Enter ticks or unticks a checkbox.'),
        setup: () => inventory({ addCols: [{ id: t('Livre', 'Delivered'), label: t('Livré', 'Delivered'), type: 'Bool' }], cursor: { row: 5, col: t('Livre', 'Delivered') } }),
        check: (g) => g.rows()[5]?.[t('Livre', 'Delivered')] === true,
      },
      {
        text: t('Efface le prix du classeur.', 'Clear the price of the binder.'),
        steps: DEL,
        note: t('Suppr (⌫ sur Mac) vide la cellule.', 'Delete (⌫ on Mac) empties the cell.'),
        setup: () => inventory({ cursor: { row: indexOf('Classeur'), col: C.price } }),
        check: (g) => { const r = rowOf(g, 'Classeur'), v = r?.[C.price]; return !!r && (v == null || v === '' || v === 0); },
      },
    ],
  },
  {
    id: 'rows',
    title: t('Lignes', 'Rows'),
    skills: t('Insérer, dupliquer, supprimer, recopier', 'Insert, duplicate, delete, fill'),
    emoji: '📋',
    par: 35,
    missions: [
      {
        text: t('Ajoute une ligne juste sous « Clavier », avec l’article « Souris ».', 'Add a row just below "Keyboard", with the item "Mouse".'),
        steps: () => ['Mod+Enter', 'type:' + t('Souris', 'Mouse'), 'Enter'],
        note: t('La souris, c’est de la lave : on l’ajoute au clavier.', 'The mouse is lava: add it with the keyboard.'),
        setup: () => inventory({ cursor: { row: indexOf('Clavier'), col: C.item } }),
        check: (g) => {
          const rows = g.rows(), k = indexOf('Clavier');
          return rows[k]?.[C.item] === item('Clavier') && String(rows[k + 1]?.[C.item]).trim().toLowerCase() === t('souris', 'mouse');
        },
      },
      {
        text: t('Ajoute une ligne tout en haut, au-dessus de « Agrafeuse » : « Taille-crayon ».', 'Add a row at the very top, above "Stapler": "Pencil sharpener".'),
        steps: () => ['Mod+Shift+Enter', 'type:' + t('Taille-crayon', 'Pencil sharpener'), 'Enter'],
        setup: () => inventory({ cursor: { row: 0, col: C.item } }),
        check: (g) => String(g.rows()[0]?.[C.item]).trim().toLowerCase() === t('taille-crayon', 'pencil sharpener') && g.rows()[1]?.[C.item] === item('Agrafeuse'),
      },
      {
        text: t('Duplique la ligne « Ramette de papier ».', 'Duplicate the "Ream of paper" row.'),
        steps: same(['Mod+Shift+d']),
        setup: () => inventory({ cursor: { row: indexOf('Ramette de papier'), col: C.qty } }),
        check: (g) => g.rows().filter((r) => r[C.item] === item('Ramette de papier') && r[C.qty] === 50).length === 2,
      },
      {
        text: t('Supprime la ligne « À SUPPRIMER ».', 'Delete the "DELETE ME" row.'),
        steps: os(['Mod+Delete', 'Enter'], ['Mod+Backspace', 'Enter']),
        note: t('Grist demande confirmation : Entrée valide.', 'Grist asks for confirmation: Enter confirms.'),
        setup: () => inventory({
          patch: (rows) => [...rows.slice(0, 9), [t('À SUPPRIMER', 'DELETE ME'), '', 0, 0, ''], ...rows.slice(9)],
          cursor: { row: 9, col: C.dept },
        }),
        check: (g) => g.rows().length === ITEMS.length && !g.rows().some((r) => r[C.item] === t('À SUPPRIMER', 'DELETE ME')),
      },
      {
        text: t('Recopie « DSI » dans le service des 4 lignes du dessous.', 'Copy "IT" into the department of the 4 rows below.'),
        steps: same(['Shift+ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowDown', 'Mod+d']),
        note: t('Sélectionne, puis ⌘/Ctrl + D recopie la première cellule vers le bas.', 'Select, then ⌘/Ctrl + D fills the first cell down.'),
        setup: () => inventory({ cursor: { row: 11, col: C.dept } }),
        check: (g) => g.rows().slice(11, 16).every((r) => r[C.dept] === service('DSI')),
      },
    ],
  },
  {
    id: 'history',
    title: t('Annuler et changer de page', 'Undo and switch pages'),
    skills: t('Annuler, rétablir, page suivante', 'Undo, redo, next page'),
    emoji: '⏪',
    par: 20,
    missions: [
      {
        text: t('Oups, la ligne « Chaise de bureau » vient d’être supprimée. Fais-la revenir.', 'Oops, the "Office chair" row was just deleted. Bring it back.'),
        steps: same(['Mod+z']),
        setup: () => inventory({
          cursor: { row: 2, col: C.item },
          sabotage: (g) => [['RemoveRecord', TABLE, rowOf(g, 'Chaise de bureau')!.id]],
        }),
        check: (g) => !!rowOf(g, 'Chaise de bureau'),
      },
      {
        text: t('Deux erreurs d’affilée : le prix de l’imprimante a été effacé, puis la ligne « Webcam » supprimée. Annule les deux.', 'Two mistakes in a row: the printer’s price was cleared, then the "Webcam" row deleted. Undo both.'),
        steps: same(['Mod+z', 'Mod+z']),
        setup: () => inventory({
          cursor: { row: 0, col: C.item },
          sabotage: (g) => [
            ['UpdateRecord', TABLE, rowOf(g, 'Imprimante')!.id, { [C.price]: 0 }],
            ['RemoveRecord', TABLE, rowOf(g, 'Webcam')!.id],
          ],
        }),
        check: (g) => !!rowOf(g, 'Webcam') && rowOf(g, 'Imprimante')?.[C.price] === 349,
      },
      {
        text: t('Tu as annulé par erreur la nouvelle quantité de clés USB (40). Rétablis-la.', 'You undid the new number of USB sticks (40) by mistake. Redo it.'),
        steps: os(['Ctrl+y'], ['Mod+Shift+z']),
        note: isMac ? undefined : t('Ctrl + Maj + Z marche aussi.', 'Ctrl + Shift + Z works too.'),
        setup: () => inventory({
          cursor: { row: indexOf('Clé USB'), col: C.qty },
          undone: (g) => [['UpdateRecord', TABLE, rowOf(g, 'Clé USB')!.id, { [C.qty]: 40 }]],
        }),
        check: (g) => rowOf(g, 'Clé USB')?.[C.qty] === 40,
      },
      {
        text: t('Va à la page suivante, « Fournisseurs ».', 'Go to the next page, "Suppliers".'),
        steps: same(['Alt+ArrowDown']),
        note: t('Alt + ↑ revient à la page précédente.', 'Alt + ↑ goes back to the previous page.'),
        setup: () => inventory({
          cursor: { row: 0, col: C.item },
          extra: [{ table: t('Fournisseurs', 'Suppliers'), cols: [{ id: t('Nom', 'Name') }], rows: { [t('Nom', 'Name')]: ['Bureau Plus', 'Info Pro', 'Papeterie Martin'] } }],
        }),
        check: (g) => g.page() === t('Fournisseurs', 'Suppliers'),
      },
    ],
  },
  {
    id: 'cols',
    title: t('Colonnes', 'Columns'),
    skills: t('Insérer, renommer, supprimer, masquer', 'Insert, rename, delete, hide'),
    emoji: '🧱',
    par: 35,
    missions: [
      {
        text: t('Ajoute une colonne « Fournisseur » juste à droite de « Prix ».', 'Add a "Supplier" column just right of "Price".'),
        steps: () => ['Alt+=', 'type:' + t('Fournisseur', 'Supplier'), 'Enter'],
        note: t('La nouvelle colonne s’ouvre directement sur son nom.', 'The new column opens with its name ready to type.'),
        setup: () => inventory({ cursor: { row: 0, col: C.price } }),
        check: (g) => { const c = colByLabel(g, t('Fournisseur', 'Supplier')); return !!c && field(g, c.colId) === field(g, C.price) + 1; },
      },
      {
        text: t('Ajoute une colonne « Réf » tout à gauche, avant « Article ».', 'Add a "Ref" column on the far left, before "Item".'),
        steps: () => ['Alt+Shift+=', 'type:' + t('Réf', 'Ref'), 'Enter'],
        setup: () => inventory({ cursor: { row: 0, col: C.item } }),
        check: (g) => { const c = colByLabel(g, t('Réf', 'Ref')); return !!c && field(g, c.colId) === 0; },
      },
      {
        text: t('Renomme la colonne « B » en « Responsable ».', 'Rename column "B" to "Owner".'),
        steps: () => ['Ctrl+m', 'type:' + t('Responsable', 'Owner'), 'Enter'],
        note: isMac ? t('C’est bien Ctrl (pas ⌘) + M.', 'It really is Ctrl (not ⌘) + M.') : undefined,
        setup: () => inventory({ addCols: [{ id: 'B', type: 'Text' }], cursor: { row: 0, col: 'B' } }),
        check: (g) => !!colByLabel(g, t('Responsable', 'Owner')) && !colByLabel(g, 'B'),
      },
      {
        text: t('Supprime la colonne « Inutile ».', 'Delete the "Useless" column.'),
        steps: same(['Alt+-']),
        setup: () => inventory({ addCols: [{ id: t('Inutile', 'Useless'), type: 'Text' }], cursor: { row: 3, col: t('Inutile', 'Useless') } }),
        check: (g) => !g.cols().some((c) => c.colId === t('Inutile', 'Useless')),
      },
      {
        text: t('Masque la colonne « Notes », sans la supprimer.', 'Hide the "Notes" column without deleting it.'),
        steps: same(['Alt+Shift+-']),
        setup: () => inventory({ addCols: [{ id: 'Notes', type: 'Text' }], cursor: { row: 0, col: 'Notes' } }),
        check: (g) => g.cols().some((c) => c.colId === 'Notes') && !g.fields().includes('Notes'),
      },
    ],
  },
  {
    id: 'formulas',
    title: t('Premières formules', 'First formulas'),
    skills: t('« = », colonnes en $, un calcul par colonne', '"=", $columns, one formula per column'),
    emoji: '🧮',
    par: 45,
    missions: [
      {
        text: t('Dans « Total », calcule Prix × Quantité.', 'In "Total", compute Price × Quantity.'),
        steps: () => [`type:=$${C.price} * $${C.qty}`, 'Enter'],
        note: t('« = » ouvre l’éditeur de formule ; $Colonne lit la valeur de la ligne. La formule s’applique à toute la colonne.', '"=" opens the formula editor; $Column reads the row’s value. The formula fills the whole column.'),
        setup: () => inventory({ addCols: [{ id: 'Total', formula: '' }], cursor: { row: 0, col: 'Total' } }),
        check: (g) => formulaGives(g, 'Total', (r) => r[C.price] * r[C.qty]),
      },
      {
        text: t('Dans « TTC », ajoute 20 % de TVA au prix.', 'In "With VAT", add 20% VAT to the price.'),
        steps: () => [`type:=$${C.price} * 1.2`, 'Enter'],
        setup: () => inventory({ addCols: [{ id: t('TTC', 'With_VAT'), label: t('TTC', 'With VAT'), formula: '' }], cursor: { row: 0, col: t('TTC', 'With_VAT') } }),
        check: (g) => formulaGives(g, t('TTC', 'With_VAT'), (r) => r[C.price] * 1.2),
      },
      {
        text: t('Dans « Stock bas », affiche True quand il reste moins de 5 unités.', 'In "Low stock", show True when fewer than 5 are left.'),
        steps: () => [`type:=$${C.qty} < 5`, 'Enter'],
        setup: () => inventory({ addCols: [{ id: t('Stock_bas', 'Low_stock'), label: t('Stock bas', 'Low stock'), formula: '' }], cursor: { row: 0, col: t('Stock_bas', 'Low_stock') } }),
        check: (g) => formulaGives(g, t('Stock_bas', 'Low_stock'), (r) => r[C.qty] < 5),
      },
      {
        text: t('Dans « Code », écris l’article en MAJUSCULES.', 'In "Code", write the item in CAPITALS.'),
        steps: () => [`type:=$${C.item}.upper()`, 'Enter'],
        note: t('Les formules Grist sont du Python.', 'Grist formulas are Python.'),
        setup: () => inventory({ addCols: [{ id: 'Code', formula: '' }], cursor: { row: 0, col: 'Code' } }),
        check: (g) => formulaGives(g, 'Code', (r) => String(r[C.item]).toUpperCase()),
      },
    ],
  },
];

export const allMissions = () => LEVELS.flatMap((l) => l.missions.map((m, i) => ({ level: l, index: i, mission: m })));
