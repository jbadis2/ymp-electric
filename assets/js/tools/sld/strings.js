/**
 * SLD editor — interface strings (EL / EN), keys prefixed "sld.".
 * Symbol names live in SYMBOL_NAMES (Greek names are in symbols.js).
 */
import { registerStrings, getLang } from '../../i18n.js?v=__BUILD__';
import { SYMBOLS } from './symbols.js?v=__BUILD__';

registerStrings({
  el: {
    'sld.new': 'Νέο', 'sld.new.title': 'Νέο κενό σχέδιο',
    'sld.example': 'Παράδειγμα', 'sld.example.title': 'Άνοιγμα του παραδείγματος',
    'sld.open': 'Άνοιγμα', 'sld.open.title': 'Άνοιγμα αρχείου έργου (.json)',
    'sld.save': 'Αποθήκευση', 'sld.save.title': 'Αποθήκευση έργου ως αρχείο (Ctrl+S)',
    'sld.undo': 'Αναίρεση (Ctrl+Z)', 'sld.redo': 'Επανάληψη (Ctrl+Y)', 'sld.fit': 'Όλο το σχέδιο (F)',
    'sld.preview': 'Προεπισκόπηση & εξαγωγή', 'sld.preview.title': 'Φύλλο A3/A4, PDF και DXF (P)',
    'sld.search': 'Αναζήτηση: SPD, ασφάλεια, inverter…',
    'sld.lib.none': 'Δεν βρέθηκε σύμβολο.',
    'sld.lib.tip': 'κλικ και μετά κλικ στον καμβά, ή σύρε το',
    'sld.grp.pv': 'Φ/Β, μετατροπή, αποθήκευση',
    'sld.grp.prot': 'Διακοπή και προστασία',
    'sld.grp.meter': 'Μέτρηση, ένδειξη, έλεγχος',
    'sld.grp.grid': 'Δίκτυο, φορτία, συσκευές',
    'sld.grp.earth': 'Σύνδεση και γείωση',
    'sld.grp.draw': 'Σχεδίαση',
    'sld.item.box': 'Πλαίσιο πίνακα', 'sld.item.text': 'Κείμενο',
    'sld.box.default': 'ΠΙΝΑΚΑΣ', 'sld.text.default': 'Κείμενο',
    // inspector
    'sld.sheet': 'Φύλλο', 'sld.size': 'Μέγεθος', 'sld.orient': 'Προσανατολισμός',
    'sld.landscape': 'Οριζόντιο', 'sld.portrait': 'Κατακόρυφο', 'sld.titleblock': 'Πινακίδα',
    'sld.help': '<b>Συντομεύσεις</b><br>Κλικ σε σύμβολο → κλικ στον καμβά<br>Σύρσιμο από ακροδέκτη σε ακροδέκτη = σύνδεση<br>Σύρσιμο στο κενό = επιλογή: → όσα είναι ολόκληρα μέσα, ← όσα ακουμπά · <kbd>Shift</kbd>+κλικ προσθήκη<br><kbd>R</kbd> περιστροφή · <kbd>Del</kbd> διαγραφή · <kbd>Ctrl+D</kbd> αντίγραφο<br><kbd>Ctrl+Z</kbd>/<kbd>Ctrl+Y</kbd> αναίρεση/επανάληψη · <kbd>F</kbd> όλο το σχέδιο<br><kbd>P</kbd> προεπισκόπηση · ροδέλα = zoom · δεξί ή μεσαίο σύρσιμο (ή <kbd>Space</kbd>+σύρσιμο) = μετακίνηση',
    'sld.box.title': 'Πλαίσιο πίνακα', 'sld.box.name': 'Τίτλος', 'sld.width': 'Πλάτος (mm)', 'sld.height': 'Ύψος (mm)',
    'sld.text.title': 'Κείμενο', 'sld.text.h': 'Ύψος γραμμάτων (mm)',
    'sld.tag': 'Κωδικός', 'sld.tag.ph': 'π.χ. Q1',
    'sld.mppt': 'Είσοδοι DC (MPPT)', 'sld.taps': 'Σημεία σύνδεσης',
    'sld.desc': 'Περιγραφή (έως 4 γραμμές)', 'sld.desc.ph': 'π.χ. Fronius Symo 10.0-3-M',
    'sld.devtext': 'Κείμενο μέσα στο σύμβολο', 'sld.devtext.ph': 'π.χ. EV, DL, WiFi',
    'sld.string': 'Σχέδιο string', 'sld.modules': 'Πλαίσια ανά string', 'sld.strings': 'Αριθμός strings',
    'sld.show': 'Σχεδιάζονται πριν το κενό', 'sld.outputs': 'Έξοδοι', 'sld.out.common': 'Κοινή', 'sld.out.each': 'Ανά string',
    'sld.pvnote': 'Σύνολο: {s} × {m} = {n} πλαίσια. Σχεδιάζονται τα πρώτα {k}, διακεκομμένη γραμμή και το τελευταίο.',
    'sld.angle': 'Γωνία: {a}°', 'sld.resetlabel': 'Επαναφορά θέσης ετικέτας', 'sld.conns': 'Συνδέσεις: {n}',
    'sld.dup': 'Αντίγραφο', 'sld.del': 'Διαγραφή',
    'sld.multi': 'Επιλογή', 'sld.multi.count': '{e} στοιχεία · {w} καλώδια',
    'sld.multi.hint': 'Σύρε ένα επιλεγμένο σύμβολο για να μετακινηθούν όλα μαζί. Βελάκια: μετακίνηση · Ctrl+D: αντίγραφο · Del: διαγραφή · Shift+κλικ: προσθήκη/αφαίρεση.',
    'sld.wire': 'Σύνδεση / καλώδιο', 'sld.from': 'Από', 'sld.to': 'Προς', 'sld.kind': 'Τύπος',
    'sld.kind.dc': 'DC', 'sld.kind.ac': 'AC', 'sld.kind.pe': 'PE / γείωση', 'sld.kind.sig': 'Σήμα / επικοινωνία',
    'sld.cable': 'Καλώδιο', 'sld.cores': 'Αγωγοί', 'sld.csa': 'Διατομή (mm²)', 'sld.ctype': 'Τύπος καλωδίου',
    'sld.ctype.ph': 'π.χ. NYY, H1Z2Z2-K', 'sld.length': 'Μήκος (m)', 'sld.extra': 'Επιπλέον κείμενο', 'sld.extra.ph': 'π.χ. σε σωλήνα Φ32',
    'sld.ticks': 'Πλάγιες γραμμές για τον αριθμό αγωγών', 'sld.labelpos': 'Θέση επιγραφής',
    'sld.route.note': 'Η όδευση γίνεται αυτόματα, με ορθές γωνίες και χωρίς να περνά από σύμβολα.',
    'sld.eg': 'π.χ. {v}',
    // status
    'sld.st.saved': 'Αποθηκεύτηκε στον browser',
    'sld.st.nosave': 'Η αυτόματη αποθήκευση δεν είναι διαθέσιμη — κράτα αντίγραφο με «Αποθήκευση»',
    'sld.st.added': 'Προστέθηκε: {name}',
    'sld.st.place': 'Κλικ στον καμβά για τοποθέτηση · R περιστροφή · Esc ακύρωση',
    'sld.st.wiring': 'Σύρε μέχρι τον άλλον ακροδέκτη και άφησε · ή κλικ στον άλλον ακροδέκτη · Esc ακύρωση',
    'sld.st.wired': 'Η σύνδεση δημιουργήθηκε. Συμπλήρωσε αγωγούς και διατομή δεξιά.',
    'sld.st.json': 'Το έργο αποθηκεύτηκε ως αρχείο JSON',
    'sld.st.dxf': 'Εξήχθη DXF. Στο AutoCAD: σύρε το αρχείο στο παράθυρο ή Open → τύπος DXF. Για DWG: Save As.',
    'sld.st.svg': 'Εξήχθη SVG',
    'sld.st.opened': 'Άνοιξε: {name}',
    'sld.st.badfile': 'Το αρχείο δεν είναι έργο μονογραμμικού (JSON)',
    'sld.confirm.example': 'Να αντικατασταθεί το τρέχον σχέδιο με το παράδειγμα; (Αναιρείται με Ctrl+Z)',
    'sld.confirm.new': 'Νέο κενό σχέδιο; (Αναιρείται με Ctrl+Z)',
    // preview
    'sld.pv.title': 'Προεπισκόπηση φύλλου', 'sld.pv.sheet': 'Φύλλο',
    'sld.pv.print': 'PDF / Εκτύπωση', 'sld.pv.print.title': 'Εκτύπωση ή αποθήκευση ως PDF',
    'sld.pv.dxf.title': 'DXF για AutoCAD (Save As → DWG)', 'sld.pv.close': 'Κλείσιμο (Esc)',
    'sld.pv.hint': 'Στο παράθυρο εκτύπωσης διάλεξε «Αποθήκευση ως PDF». Το μέγεθος χαρτιού ορίζεται αυτόματα.',
    'sld.pv.scale1': 'Κλίμακα σχεδίου 1:1', 'sld.pv.scaled': 'Το σχέδιο μικρύνθηκε στο {p}% για να χωρέσει', 'sld.pv.empty': 'Το σχέδιο είναι κενό',
    // title block captions (printed on the sheet)
    'sld.tb.project': 'ΕΡΓΟ', 'sld.tb.location': 'ΘΕΣΗ', 'sld.tb.title': 'ΤΙΤΛΟΣ ΣΧΕΔΙΟΥ', 'sld.tb.author': 'ΣΥΝΤΑΞΗ',
    'sld.tb.date': 'ΗΜΕΡΟΜΗΝΙΑ', 'sld.tb.drawingNo': 'ΑΡ. ΣΧΕΔΙΟΥ', 'sld.tb.rev': 'ΑΝΑΘ.', 'sld.tb.scale': 'ΚΛΙΜΑΚΑ', 'sld.tb.sheetNo': 'ΦΥΛΛΟ',
    'sld.tb.notes': 'ΣΗΜΕΙΩΣΕΙΣ', 'sld.tb.stamp': 'ΣΦΡΑΓΙΔΑ / ΥΠΟΓΡΑΦΗ ΜΕΛΕΤΗΤΗ', 'sld.tb.approval': 'ΕΓΚΡΙΣΗ / ΘΕΩΡΗΣΗ',
    // frame styles
    'sld.frame': 'Περίγραμμα',
    'sld.frame.classic': 'Κλασικό', 'sld.frame.iso': 'ISO 5457 με ζώνες', 'sld.frame.double': 'Διπλή γραμμή',
    'sld.frame.strip': 'Πινακίδα σε λωρίδα', 'sld.frame.column': 'Πινακίδα σε στήλη', 'sld.frame.minimal': 'Λιτό (γωνίες)',
    'sld.frame.stamp': 'Με θέση σφραγίδας',
  },
  en: {
    'sld.new': 'New', 'sld.new.title': 'New empty drawing',
    'sld.example': 'Example', 'sld.example.title': 'Open the example',
    'sld.open': 'Open', 'sld.open.title': 'Open a project file (.json)',
    'sld.save': 'Save', 'sld.save.title': 'Save the project as a file (Ctrl+S)',
    'sld.undo': 'Undo (Ctrl+Z)', 'sld.redo': 'Redo (Ctrl+Y)', 'sld.fit': 'Whole drawing (F)',
    'sld.preview': 'Preview & export', 'sld.preview.title': 'A3/A4 sheet, PDF and DXF (P)',
    'sld.search': 'Search: SPD, fuse, inverter…',
    'sld.lib.none': 'No symbol found.',
    'sld.lib.tip': 'click, then click on the canvas, or drag it',
    'sld.grp.pv': 'PV, conversion, storage',
    'sld.grp.prot': 'Switching and protection',
    'sld.grp.meter': 'Metering, indication, control',
    'sld.grp.grid': 'Grid, loads, devices',
    'sld.grp.earth': 'Connection and earthing',
    'sld.grp.draw': 'Drawing',
    'sld.item.box': 'Panel outline', 'sld.item.text': 'Text',
    'sld.box.default': 'PANEL', 'sld.text.default': 'Text',
    'sld.sheet': 'Sheet', 'sld.size': 'Size', 'sld.orient': 'Orientation',
    'sld.landscape': 'Landscape', 'sld.portrait': 'Portrait', 'sld.titleblock': 'Title block',
    'sld.help': '<b>Shortcuts</b><br>Click a symbol → click on the canvas<br>Drag from terminal to terminal = connection<br>Drag on empty space = selection: → fully inside, ← touching · <kbd>Shift</kbd>+click to add<br><kbd>R</kbd> rotate · <kbd>Del</kbd> delete · <kbd>Ctrl+D</kbd> duplicate<br><kbd>Ctrl+Z</kbd>/<kbd>Ctrl+Y</kbd> undo/redo · <kbd>F</kbd> whole drawing<br><kbd>P</kbd> preview · wheel = zoom · right or middle drag (or <kbd>Space</kbd>+drag) = pan',
    'sld.box.title': 'Panel outline', 'sld.box.name': 'Title', 'sld.width': 'Width (mm)', 'sld.height': 'Height (mm)',
    'sld.text.title': 'Text', 'sld.text.h': 'Text height (mm)',
    'sld.tag': 'Designation', 'sld.tag.ph': 'e.g. Q1',
    'sld.mppt': 'DC inputs (MPPT)', 'sld.taps': 'Connection points',
    'sld.desc': 'Description (up to 4 lines)', 'sld.desc.ph': 'e.g. Fronius Symo 10.0-3-M',
    'sld.devtext': 'Text inside the symbol', 'sld.devtext.ph': 'e.g. EV, DL, WiFi',
    'sld.string': 'String drawing', 'sld.modules': 'Modules per string', 'sld.strings': 'Number of strings',
    'sld.show': 'Drawn before the gap', 'sld.outputs': 'Outputs', 'sld.out.common': 'Common', 'sld.out.each': 'Per string',
    'sld.pvnote': 'Total: {s} × {m} = {n} modules. The first {k} are drawn, then a dashed line and the last one.',
    'sld.angle': 'Angle: {a}°', 'sld.resetlabel': 'Reset label position', 'sld.conns': 'Connections: {n}',
    'sld.dup': 'Duplicate', 'sld.del': 'Delete',
    'sld.multi': 'Selection', 'sld.multi.count': '{e} items · {w} cables',
    'sld.multi.hint': 'Drag a selected symbol to move them all. Arrows: move · Ctrl+D: duplicate · Del: delete · Shift+click: add/remove.',
    'sld.wire': 'Connection / cable', 'sld.from': 'From', 'sld.to': 'To', 'sld.kind': 'Type',
    'sld.kind.dc': 'DC', 'sld.kind.ac': 'AC', 'sld.kind.pe': 'PE / earth', 'sld.kind.sig': 'Signal / communication',
    'sld.cable': 'Cable', 'sld.cores': 'Conductors', 'sld.csa': 'Cross-section (mm²)', 'sld.ctype': 'Cable type',
    'sld.ctype.ph': 'e.g. NYY, H1Z2Z2-K', 'sld.length': 'Length (m)', 'sld.extra': 'Extra text', 'sld.extra.ph': 'e.g. in conduit Ø32',
    'sld.ticks': 'Oblique strokes for the number of conductors', 'sld.labelpos': 'Label position',
    'sld.route.note': 'Routing is automatic, with right angles and never through symbols.',
    'sld.eg': 'e.g. {v}',
    'sld.st.saved': 'Saved in the browser',
    'sld.st.nosave': 'Autosave is not available — keep a copy with “Save”',
    'sld.st.added': 'Added: {name}',
    'sld.st.place': 'Click on the canvas to place · R rotate · Esc cancel',
    'sld.st.wiring': 'Drag to the other terminal and release · or click the other terminal · Esc cancel',
    'sld.st.wired': 'Connection created. Fill in conductors and cross-section on the right.',
    'sld.st.json': 'Project saved as a JSON file',
    'sld.st.dxf': 'DXF exported. In AutoCAD: drag the file into the window or Open → file type DXF. For DWG: Save As.',
    'sld.st.svg': 'SVG exported',
    'sld.st.opened': 'Opened: {name}',
    'sld.st.badfile': 'The file is not a single-line diagram project (JSON)',
    'sld.confirm.example': 'Replace the current drawing with the example? (Ctrl+Z undoes it)',
    'sld.confirm.new': 'New empty drawing? (Ctrl+Z undoes it)',
    'sld.pv.title': 'Sheet preview', 'sld.pv.sheet': 'Sheet',
    'sld.pv.print': 'PDF / Print', 'sld.pv.print.title': 'Print or save as PDF',
    'sld.pv.dxf.title': 'DXF for AutoCAD (Save As → DWG)', 'sld.pv.close': 'Close (Esc)',
    'sld.pv.hint': 'In the print dialog choose “Save as PDF”. The paper size is set automatically.',
    'sld.pv.scale1': 'Drawing scale 1:1', 'sld.pv.scaled': 'The drawing was reduced to {p}% to fit', 'sld.pv.empty': 'The drawing is empty',
    'sld.tb.project': 'PROJECT', 'sld.tb.location': 'LOCATION', 'sld.tb.title': 'DRAWING TITLE', 'sld.tb.author': 'DRAWN BY',
    'sld.tb.date': 'DATE', 'sld.tb.drawingNo': 'DRAWING No.', 'sld.tb.rev': 'REV.', 'sld.tb.scale': 'SCALE', 'sld.tb.sheetNo': 'SHEET',
    'sld.tb.notes': 'NOTES', 'sld.tb.stamp': 'ENGINEER STAMP / SIGNATURE', 'sld.tb.approval': 'APPROVAL',
    'sld.frame': 'Frame',
    'sld.frame.classic': 'Classic', 'sld.frame.iso': 'ISO 5457 with zones', 'sld.frame.double': 'Double line',
    'sld.frame.strip': 'Title strip', 'sld.frame.column': 'Title column', 'sld.frame.minimal': 'Minimal (corners)',
    'sld.frame.stamp': 'With stamp box',
  },
});

// English symbol names (Greek ones are in symbols.js).
const SYMBOL_NAMES_EN = {
  pv_string: 'PV string / array', pv_gen: 'PV generator (IEC)', inverter: 'Inverter',
  hybrid: 'Hybrid inverter (PV + battery)', inverter_bi: 'Battery inverter (bidirectional)', rectifier: 'Rectifier / charger (AC→DC)',
  dcdc: 'DC/DC converter', battery: 'Battery', generator: 'Generator', transformer: 'Transformer',
  switch_disc: 'Switch-disconnector (load-break)', isolator: 'Disconnector', fuse_disc: 'Fuse-disconnector', fuse_sw_disc: 'Fuse switch-disconnector',
  breaker: 'Circuit breaker (MCB/MCCB)', rcd: 'Residual current device (RCCB)', rcbo: 'RCBO', fuse: 'Fuse (gPV / gG)',
  spd: 'Surge protective device (SPD)', spd_t1: 'Type 1 SPD (spark gap)', contactor: 'Contactor (main contact)', switch: 'Switch (make contact)',
  nc: 'Break contact (NC)', changeover: 'Changeover switch (grid / EPS)', relay_uf: 'Interface protection relay (U/f)',
  meter_bi: 'Bidirectional meter (import/export)', meter: 'Energy meter (kWh)', smart_meter: 'Power-flow sensor (zero export)',
  ct: 'Current transformer (CT)', voltmeter: 'Voltmeter', ammeter: 'Ammeter', lamp: 'Indicator lamp', coil: 'Relay / contactor coil',
  grid: 'LV grid / connection point', load: 'Loads', motor: 'Motor', socket: 'Socket outlet with earth', connector: 'Connector (plug / socket)',
  device: 'Device (general, with text)', node: 'Connection point (node)', busbar: 'Busbar', terminal: 'Terminal', earth: 'Earth',
  pe: 'Protective earth (PE)', pe_bar: 'Earthing busbar (MET)', bonding: 'Equipotential bonding',
};
const LABELS_EN = { pv_string: 'PV string', grid: 'LV GRID', pe_bar: 'MET (PE)' };

/** Symbol name in the interface language. */
export function symName(type) {
  const s = SYMBOLS[type];
  if (!s) return type;
  return getLang() === 'en' ? (SYMBOL_NAMES_EN[type] || s.name) : s.name;
}

/** Short text written next to a new symbol on the drawing ("what it is"). */
export function symLabel(type) {
  const s = SYMBOLS[type];
  if (getLang() === 'en') return LABELS_EN[type] || (SYMBOL_NAMES_EN[type] || s.name).replace(/\s*\(.*\)\s*$/, '');
  return s.label || s.name.replace(/\s*\(.*\)\s*$/, '');
}
