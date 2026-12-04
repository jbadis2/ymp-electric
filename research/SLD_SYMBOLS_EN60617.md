# Single-line-diagram symbols for LV grid-connected PV: EN/IEC 60617, IEC 61082-1, IEC 81346-2

Research date: 2026-12-04. Scope: symbols and presentation rules for the SLDonline editor (CAD linework in mm, DXF export).

---

## How to use this

1. **The authority is the IEC 60617 database** (EN 60617 is the CENELEC adoption; EN 60617-2…-13 (1996-1999) were the printed parts, now folded into the database). Every symbol has an identity number `Snnnnn`. Use the ID in the code (e.g. as a comment or in the symbol registry) so that each drawing can be traced.
2. **How the IDs were checked.**
   - **Read directly in the official database:** the IDs, names, "earlier published in" references (the legacy `pp-ss-nn` numbers), function classes and remarks for **S00001–S00400**. These came from the IEC symbol pages (`library.iec.ch/grasymb/grasymb.nsf/(SysSymbol)/Snnnnn`) on 2026-12-04. The site then showed a human-verification CAPTCHA, which was **not** bypassed, so reading stopped there.
   - **IDs above S00400:** taken from two independent public copies of the database index, and agreeing in both. These are the IEC "IEC 60617 – Graphical Symbols for Diagrams" info document (2018), whose complete ID/name list was used, and the Czech ÚNMZ handbook *Grafické značky … podle databáze IEC 60617DB* (2011), which includes the application notes. Autodesk's AutoCAD Electrical help gives a third check on some of them (e.g. `HPW1_S00908`).
   - The public snapshot PDF (`IEC60617_Snapshot_2025-03-04.pdf`) and the IEC webstore preview **could not be downloaded**: HTTP 403, then a bot check.
3. **Where the geometry comes from.** The database drawings themselves (GIF/DWG) are behind a subscription. Geometry here is read from the **QElectroTech EN 60617 collection** (`10_electric/91_en_60617`, CC BY 3.0, "The QElectroTech team"). Its folder and file numbering is exactly the legacy IEC 60617 reference, e.g. `en_60617_07_13_06.elmt` = 07-13-06 = S00288.
   - QET coordinates are in **px with the y-axis pointing down**, and QET's grid is 10 px. Wherever a QET file disagrees with the IEC text, this document says so.
4. **Size carries no meaning; proportions do.** The IEC DB introduction says "The meaning of a symbol is defined by its shape and by its content. The size and line thickness do not affect the meaning." Symbols are designed on a grid of module **M**. A practical mapping for the editor is **M = 2.5 mm ≙ 10 QET px** (see §17). With that mapping, QET coordinates × 0.25 = mm.
5. **Confidence levels.**
   - **confirmed**: the ID and name were read in the IEC DB or in two independent copies of its index, and the geometry is consistent with the IEC text.
   - **probable**: the ID is confirmed, but the exact drawing is known only from QET or a secondary source, or the rule is a widespread convention traceable to a standard clause I could not read in full.
   - **not confirmed**: no IEC 60617 symbol was found. The best documented alternative is given.
6. **Letter codes.**
   - The first letter is the IEC 81346-2 class (the same in the 2009 and 2019 editions for these items).
   - The 2- and 3-letter codes are from the **2019** edition. They were taken from two secondary public tables (fisekon.com, fasecad.com) because the standard itself is paywalled, so they are rated *probable*.
   - The IEC 60617 DB "Function class" field, read directly for S00001–S00400, is an official cross-check of the first letter. It is quoted where available.

### Summary table

| # | Equipment (EN / EL) | IEC 60617 ID(s) | IEC 81346-2 code (class / 2019 code) | Confidence |
|---|---|---|---|---|
| 1 | Photovoltaic generator / Φωτοβολταϊκή γεννήτρια; PV cell / Φωτοβολταϊκό στοιχείο | **S00908** (PV generator), **S00686** (PV cell), S00899 (static generator, general) | G / GC (GCA crystalline PV module) | ID confirmed; geometry probable. The "▭◁" module symbol is **not in IEC 60617** (not confirmed) |
| 2 | PV string / array (στοιχειοσειρά / συστοιχία) | no dedicated symbol; S00023 (Branching, "n" circuits), S00002/S00003 | G (array as one object) | probable (presentation rule) |
| 3 | Inverter / Αντιστροφέας; DC/DC converter / Μετατροπέας DC/DC; Rectifier / Ανορθωτής; Rectifier/inverter | **S00896**, **S00893**, **S00894**, S00895 (bridge), **S00897**; built on S00213 (converter, general) | T / TB (TBB inverter, TBA rectifier, TBC bidirectional), TA (TAB DC/DC) | confirmed |
| 4 | Battery / Συσσωρευτής, μπαταρία; cell / στοιχείο | **S00898** (primary cell), **S01341** (secondary cell), **S01342** (battery of cells) | C / CC (CCA rechargeable battery); primary battery G / GBA | ID confirmed; geometry probable |
| 5 | Rotating generator / Γεννήτρια | **S00819** (machine, general, `*`→G) | G / GA (GAA AC generator) | confirmed |
| 6 | Two-winding transformer / Μετασχηματιστής δύο τυλιγμάτων | **S00841** (Form 1, single-line), S00842 (Form 2) | T / TA (TAA) | confirmed |
| 7a | Switch, make contact / Διακόπτης, επαφή κλεισίματος | **S00227** | Q (DB: K, Q) | confirmed |
| 7b | Disconnector / Αποζεύκτης (απομονωτής) | **S00288** (+ qualifier S00220) | Q / QB (QBA) | confirmed |
| 7c | Switch-disconnector / Διακόπτης φορτίου (αποζεύκτης φορτίου) | **S00290** (+ qualifier S00221) | Q / QB (QBA) | confirmed |
| 7d | Fuse / Ασφάλεια (τήκτη) | **S00362** (general), S00363 | F / FC (FCA) | confirmed |
| 7e | Fuse-switch / fuse-disconnector / fuse switch-disconnector (ασφαλειοδιακόπτης / ασφαλειοαποζεύκτης / ασφαλειοαποζεύκτης φορτίου) | **S00368** / **S00369** / **S00370** | F+Q (DB: F, Q) / QB (QBB) | confirmed |
| 7f | Circuit breaker (MCB/MCCB) / Διακόπτης ισχύος, μικροαυτόματος | **S00287** (+ qualifier S00219); S01859 disconnecting CB | Q / QA (QAB); MCB also listed as F / FC (FCB) | confirmed |
| 7g | RCD (RCCB/RCBO) / Διακόπτης διαφυγής έντασης (ΔΔΕ) | no dedicated symbol. Compose: S00287 or S00290 + mechanical link S00145 + measuring relay S00327 with residual-current qualifier (S00331 differential current or S00333 earth-fault current) | F / FB (FBA) | **not confirmed** (composite; documented alternative) |
| 7h | Contactor main contact / Κύρια επαφή ρελέ ισχύος (επαφέα) | **S00284** (+ qualifier S00218) | Q / QA (QAA) | confirmed |
| 7i | Relay/contactor coil / Πηνίο ρελέ | **S00305** (Form 1), S00306 (Form 2) | Q for a contactor, K / KF for a relay (DB: K) | confirmed |
| 8 | SPD / surge arrester (Απαγωγός υπερτάσεων), DC & AC | **S00373** surge diverter; alternative S00558 varistor; S00371 spark gap | F / FA (FAD; FAB varistor) | ID confirmed; DC/AC marking probable |
| 9a | Energy meter kWh / Μετρητής ενέργειας | **S00933** (watt-hour meter), built on S00912 (integrating instrument) | P / PG (PGH) (alt. B / BH "BHC") | confirmed |
| 9b | Bidirectional (import/export) meter / Αμφίδρομος μετρητής | **S00937** (both directions); S00935 / S00936 (one direction w.r.t. busbars) | P / PG (PGH) | confirmed (ID); geometry probable |
| 9c | Power-flow sensor (zero export) / Αισθητήρας ροής ισχύος | no dedicated symbol. S00910 indicating instrument with "W" (wattmeter), or S00213 converter (measuring transducer) | B / BJ (power sensing) | **not confirmed** |
| 9d | Current transformer / Μετασχηματιστής έντασης | **S00850** (Form 1), S00851 (Form 2) | B / BC (BCA) | confirmed |
| 9e | Voltmeter / Βολτόμετρο; Ammeter / Αμπερόμετρο | **S00913** (V); ammeter = **S00910** with "A" (A00144) | P / PG (PGA, PGC) | confirmed |
| 10 | Signal lamp / Ενδεικτική λυχνία | **S00965**, S00966 (flashing) | P / PF (PFA) (a lamp for lighting is E / EA) | confirmed |
| 11 | Earth / Γείωση; PE / Γείωση προστασίας; functional earth / Λειτουργική γείωση; equipotential bonding / Ισοδυναμική σύνδεση; earthing bar / Ζυγός γείωσης | **S00200**, **S00202**, **S01408**, **S00204** (protective), **S01409/S01410** (functional); bar: no dedicated symbol | W / WE (WEA earthing busbar, WEB earthing conductor); DB: "–, W, X" | IDs confirmed; S01408/S01409 geometry probable |
| 12 | Terminal / Ακροδέκτης; terminal strip / Κλεμμοσειρά; connection point / Σημείο σύνδεσης; crossing; busbar / Ζυγός | **S00017**, **S00018**, **S00016**, S00019/S00020 (T), S00021/S00022 (double junction); busbar: no dedicated symbol | X / XD (XDA); busbar W / WD (WDA) | confirmed (busbar: probable) |
| 13 | Socket outlet / Ρευματοδότης; general load / Φορτίο | **S00457**, **S00460** (with protective contact); load: no symbol (use S00059 object) | X / XD (XDB); load per its kind (E, M, …) | socket confirmed; load **not confirmed** |
| 14 | Supply network / PCC / Δίκτυο ΧΤ, Σημείο σύνδεσης | no dedicated LV-network symbol; candidates S01903 "AC power supply", S00455 "Consumers terminal / service entrance" | (network is outside the installation); connection X | **not confirmed** |
| 15 | Enclosure / panel boundary / Όριο πίνακα | **S00064** Boundary (dash-dot); S00062/S00063 Envelope | U / UC (UCA enclosure) or the assembly's own code (e.g. =A, −A1) | confirmed |
| 16 | Conductor marking / Σήμανση αγωγών | **S00001**, **S00002** (strokes), **S00003** (1 stroke + number), S00004, S00005, S00446–S00449 (N, PE, PEN markers), S01401/S01403 (DC/AC) | W / WD (WDB LV cable) | confirmed |
| 17 | Presentation rules (IEC 61082-1, ISO 81714-1) | — | — | partly confirmed (see §17) |

---

## Conventions used below

- "QET file" means `https://github.com/qelectrotech/qelectrotech-elements/blob/main/10_electric/91_en_60617/<path>`. Raw form: `https://raw.githubusercontent.com/qelectrotech/qelectrotech-elements/main/10_electric/91_en_60617/<path>`.
- QET coordinates: `line (x1,y1)-(x2,y2)`, `rect x,y,w,h` (top-left corner), `ellipse x,y,w,h` (bounding box), `arc x,y,w,h start/angle` (Qt degrees, counter-clockwise from 3 o'clock), `terminal (x,y) dir`. Units are px with y pointing down.
- "DB" means data read from the IEC 60617 database symbol page. "A000nn" are IEC 60617 application notes (text from the Czech ÚNMZ handbook, which reproduces the DB notes).

---

## 1. Photovoltaic cell / module / PV generator (Φωτοβολταϊκό στοιχείο / πλαίσιο / γεννήτρια)

**(a) Official symbols**

| ID | Name | Earlier published in | Status |
|---|---|---|---|
| **S00686** | Photovoltaic cell | IEC 60617-5 05-06-03 | Standard |
| **S00899** | Static generator, general symbol | IEC 60617-6 06-16-01 | Standard. Application note A00131: "For a rotating generator use S00819" |
| **S00908** | Photovoltaic generator | IEC 60617-6 06-18-06 | Standard (released 2001-07-01, keywords generators / non-rotary power generators; Autodesk ACE block `HPW1_S00908`) |
| S00399 / S00400 | Solar generating station, planned / in service (network-map symbol, function class G) | 11-02-09 / 11-02-10 | Standard, read in the DB. **Not** for circuit SLDs: application class is network maps |

There is **no separate "PV module" or "PV string" symbol** in IEC 60617. The 2018 index and the 2011 handbook contain only S00686, S00908 and S00399/S00400 for PV.

**(b) Geometry**

- **S00686 Photovoltaic cell.** QET `en_60617_05/en_60617_05_06/en_60617_05_06_03.elmt`.
  - Vertical lead from (0,-50) to (0,-28).
  - Short plate: (-5,-28)-(5,-28), width 10.
  - Long plate: (-10,-22)-(10,-22), width 20. The gap between the plates is 6.
  - Lead from (0,-22) to (0,0).
  - Two parallel incident-light arrows at 45°, coming from the upper left toward the cell: (-20,-40)→(-10,-30) and (-25,-35)→(-15,-25), with **filled triangular arrowheads at the cell end**.
  - Terminals at (0,-50) N and (0,0) S.
  - This is the battery-cell symbol (long plate = positive per S00898) plus the "radiation, incident" arrows.
- **S00908 Photovoltaic generator.** QET `en_60617_06/en_60617_06_18/en_60617_06_18_06.elmt`.
  - Square 60×60 (`rect -10,-20,60,60`) = the static generator S00899.
  - Letter **"G"** at the top centre (15,0).
  - Inside, a cell symbol lying horizontally in the lower half:
    - lead (10,20)-(20,20);
    - short plate x=20, y 15…25 (length 10);
    - long plate x=25, y 10…30 (length 20);
    - lead (25,20)-(35,20).
  - Two parallel incident-radiation arrows outside the left side, pointing down-right toward the square: lines (-26,14)-(-16,24) and (-31,19)-(-21,29), filled arrowheads at the lower-right ends.
  - The QET file has **no terminals defined**. Connection points are taken at the middle of the top and bottom sides (or left/right sides) of the square.
  - Proportions: cell ≈ 1/3 of the square width, centred.
- **S00899 Static generator, general.** QET `en_60617_06/en_60617_06_16/en_60617_06_16_01.elmt`. Square 40×40 with "G" in the centre.

**The engineer's "▭◁" symbol** is a long rectangle, one short side of which is the base of an inward-pointing triangle. **It does not match S00686, S00908 or any other IEC 60617 entry found** in the 1572-entry ID list.

- It *does* exist as a **non-EN-60617** element in QElectroTech's general library: `10_electric/10_allpole/392_generators_sources/10_generators/photovoltaic_solar_module.elmt` ("Photovoltaic solar module", authors conrad-heimbold and plc-user).
  - Rectangle 6×20 (`rect -3,-10,6,20`, ratio 1:3.33, long axis vertical).
  - Triangle polygon (-3,-10), (0,-5), (3,-10). Its base is the top short side and its apex lies on the axis, 5 px (= ¼ of the length) inside.
  - Leads (0,-20)…(0,20), so 10-px terminal lines on each short side.
  - Terminals "1" at (0,-20) (the triangle end) and "2" at (0,20).
- So the shape is a real, recognisable convention in European PV schematics, but **its source is not IEC 60617**.
- Recommendation for "no mixing":
  - Use **S00908** for the PV generator / array / sub-array block in the overview SLD.
  - If individual modules must be shown (string detail), the only IEC-traceable option is **S00686** (photovoltaic cell) as the module symbol. IEC 60617 has no module symbol, so a cell symbol labelled e.g. "PV module 450 Wp" is the closest compliant choice.
  - If the engineer still wants "▭◁", document it in the drawing legend as a project-specific symbol, as IEC 60617 permits when a legend explains non-standard symbols (A00144 logic, IEC 61082-1 5.12.1). Status: **not confirmed** as IEC.

**(c) Text inside the symbol:**

- S00908 contains the letter "G" (part of the symbol).
- S00686 contains no text.
- Ratings (kWp, Voc, Isc) go beside the symbol, not inside.

**(d) Letter code:** G (initiating a flow; DB function class for S00399/S00400 = "G Initiating a flow"). 2019: GC "solar to electrical energy generating object", GCA crystalline PV module, GCB thin-film. Typical designation −G1 (array), −G1.1 (string).

**(e) Sources:** [1] DB index list, [2] Czech handbook pp. 51–52 (S00899, S00908, A00131), [3] QET files above, [7] Autodesk ACE "IEEE/IEC symbol preview – Electronics" (`HPW1_S00908 … Photovoltaic Generator`), [4] DB page S00400.

**(f) Confidence:** IDs **confirmed**; S00908 geometry **probable** (QET); "▭◁" **not confirmed** as IEC 60617.

---

## 2. PV string and PV array representation (στοιχειοσειρά, συστοιχία)

**(a)** IEC 60617 has no PV-string symbol. The relevant general tools:

| ID | Name | Use |
|---|---|---|
| **S00023** | Branching (alt. name "Junction") | "Junction common to a group of identical and repeated parallel circuits" (DB remark). Use for *m parallel strings*. |
| S00002 / S00003 | Group of connections (number indicated) | Number of conductors on one line |
| S00001 | Connection | String cable |

- **Application note A00003 (S00023):** "n" is replaced by the total number of circuits. The number shall be placed adjacent to the connection symbol; see IEC 61082-1. A pair of mirror-image symbols defines the extent of the circuit(s).
- IEC 61082-1:2014 has clause **5.16 "Presentation of ranges and set of elements"** and 7.1.3 "Connecting lines" (TOC confirmed). The clause text could not be read.
- IEC 62548 (PV array design) has Figures 2–4 "PV array diagram – single string / multiple parallel string / sub-arrays" (TOC confirmed). Figure content could not be read.

**(b) Recommended drawing (probable, built only from IEC elements):**

- **Series modules (one string):**
  - Draw the first and the last module symbol in line on the conductor.
  - Join them with a **dashed** connecting line (IEC 61082-1 uses dashed lines for omitted repeated parts).
  - Write the count beside the dashed segment, e.g. `n = 18` or `18 × 450 Wp`.
  - Polarity: mark "+" at the top terminal and "−" at the bottom terminal (qualifiers S00077 positive polarity and S00078 negative polarity, 02-02-13/14).
- **Parallel strings:**
  - Draw one string completely.
  - On the string's connection to the DC busbar/combiner, place S00023 (QET `en_60617_03/en_60617_03_02/en_60617_03_02_09.elmt`):
    - conductor (-40,0)-(40,0);
    - filled junction dot Ø5 at (0,0);
    - from the dot, a vertical line up 20 then a horizontal stroke 20 to the right, `polygon (0,0),(0,-20),(20,-20)` open;
    - the letter **n** written beside it at (-15,-25).
  - Replace n by the string count, e.g. "3".
  - Per A00003, the mirrored symbol is placed at the other end of the repeated group.
- **Whole array:** one **S00908** block with annotation (e.g. `PV1: 2 × 18 × 450 Wp = 16.2 kWp`). Strings are shown only on a detail sheet.

**(c) Text:** counts and ratings beside the symbol, never inside the module symbol.

**(d) Letter code:** G (GC). The string can be −G1.1, −G1.2… and the array −G1.

**(e) Sources:** [2] Czech handbook p. 27 (S00023, A00003), [1] DB page S00023 (remark), [3] QET file, [9] IEC 61082-1:2014 sample (TOC), [12] IEC 62548:2016 and 62548-1:2023 samples (TOC only).

**(f) Confidence:** **probable**. The S00023 rule is confirmed; the dashed-line omission is convention plus IEC 61082-1 5.16 (text not verified).

---

## 3. Inverter, DC/DC converter, rectifier (Αντιστροφέας, Μετατροπέας DC/DC, Ανορθωτής)

**(a)**

| ID | Name | Earlier |
|---|---|---|
| **S00213** | Converter, general symbol (alt. names: power converter; signal converter; measuring transducer; repeater). DB function class **B, T** | 02-17-06 |
| S00214 | Conversion, general symbol | 02-17-07 |
| **S00893** | DC/DC converter | 06-14-02 |
| **S00894** | Rectifier | 06-14-03 |
| S00895 | Rectifier in full wave (bridge) connection | 06-14-04 |
| **S00896** | Inverter | 06-14-05 |
| **S00897** | Rectifier/inverter | 06-14-06 |
| S01904 | Frequency converter (newer DB symbol, drawing not seen) | — |

- **A00055 (S00213):** If the direction of conversion is not obvious, it can be shown by an arrow on the outline.
- **A00056 (S00213):** Symbols or text for the input and output quantity, waveform etc. may be placed in each half of the general symbol; see S00894 for an example.

**(b) Geometry** (QET `en_60617_06/en_60617_06_14/en_60617_06_14_0x.elmt`):

- **Square 40×40** (`rect -40,-40,40,40`) with **one diagonal from the bottom-left corner to the top-right corner**: (-40,0)-(0,-40).
- **Input quantity in the upper-left triangle, output quantity in the lower-right triangle.**
- **DC mark** (S01401 form; see §16):
  - a solid line 16 long, (-36,-36)-(-20,-36);
  - below it, at 4 px, a dashed line of three 6-px dashes with 4-px gaps: (-36,-32)-(-30,-32) and (-26,-32)-(-20,-32), plus the middle dash.
  - The mark sits in the upper-left corner region.
- **AC mark "~"** (S01403): two half-arcs, each 10 wide and 5 high, forming one sine period ≈ 20 wide. In the inverter it is placed at the lower right, centred near (-15,-8).
- Per symbol:
  - **S00896 Inverter:** DC upper-left, AC lower-right.
  - **S00894 Rectifier:** AC upper-left (arcs at y≈-30), DC lower-right (solid (-20,-8)-(-4,-8) plus dashed line at y=-4).
  - **S00893 DC/DC:** DC in both triangles.
  - **S00897 Rectifier/inverter:** AC upper-left, DC lower-right, plus two small open chevrons on the diagonal indicating both directions. The QET drawing adds `polygon (-28,-4),(-32,0),(-28,4)` and `(-16,-4),(-12,0),(-16,4)`.
  - **S00895:** a different form: a diamond (square rotated 45°, 40×40) with a diode inside.
- QET's `06_14_01` (general converter) contains only the diagonal, with the rectangle missing. This is a defect in the QET file; the IEC symbol S00213 is a square with a diagonal.
- **Connection points:** the centre of the left and right sides (horizontal signal flow, IEC default left→right) or of the top and bottom sides when the drawing is rotated. QET defines no terminals.
- **Hybrid inverter (PV + battery):** IEC has no specific symbol. Compose it from S00896 (PV/battery DC side → AC). Because the battery port is bidirectional, either:
  - add a DC/DC S00893 block on the battery side inside a dash-dot boundary S00064, or
  - follow the DEDDIE example, which draws a square with a diagonal and "=" / "~" and an internal battery symbol (see §14).

**(c) Text inside:** only the kind-of-current marks (=, ~; or the letters "DC"/"AC" per S01402/S01404). Ratings go outside.

**(d) Letter code:** T (DB function class "T Converting but maintaining kind" for S00213). 2019: **TBB inverter**, **TBA rectifier**, **TBC bidirectional converter**, **TAB DC/DC converter**. Example: −T1.

**(e) Sources:** [1] DB page S00213 (names, notes A00055/A00056, function class), [2] Czech handbook pp. 23, 50, [3] QET files, [10] fisekon/fasecad 81346-2:2019 tables.

**(f) Confidence:** **confirmed** (IDs and geometry consistent across QET and the IEC notes).

---

## 4. Battery / accumulator (Συσσωρευτής, μπαταρία) and storage

**(a)**

| ID | Name |
|---|---|
| **S00898** | Primary cell (alt. name "Battery"). Remark: "The longer line represents the positive pole, the shorter one the negative pole." (06-15-01) |
| **S01341** | Secondary cell |
| **S01342** | Battery of primary or secondary cells |

No "battery energy storage system" symbol exists. Draw a BESS as S01342 (and S00893 / S00896 for its converter) inside an S00064 boundary, or as an S00059 object box labelled "BESS".

**(b) Geometry** (QET `en_60617_06/en_60617_06_15/en_60617_06_15_01.elmt`, horizontal):

- Lead (-10,0)-(0,0).
- **Short plate** x=0 from y -5 to 5 (length 10) = **negative**.
- **Long plate** x=5 from y -10 to 10 (length 20) = **positive**.
- Plate spacing 5. Lead (5,0)-(15,0).
- Ratio long:short = 2:1, spacing = ¼ of the long plate.
- Many printed IEC editions draw the short plate thicker. The QET file uses equal widths. Not confirmed; equal widths are acceptable because line width carries no meaning (DB rule).
- **Battery of cells (S01342):** two cells joined by a **dashed line** between them (omitted cells), conventionally drawn with the cell pair at each end. Exact DB drawing not seen, so this is probable.

**(c) Text:** none inside. Write "+" at the long plate if needed, and the voltage and capacity beside it (e.g. `51.2 V 10 kWh`).

**(d) Letter code:**
- 2019: rechargeable battery **C / CC (CCA)** "storing object".
- Primary battery G / GB (GBA).
- In the 2009 edition, batteries were generally class G. For a BESS use C (−C1) if following 81346-2:2019.

**(e) Sources:** [1] index list, [2] Czech handbook p. 51 (remark text), [3] QET file, [10].

**(f) Confidence:** IDs **confirmed**; geometry of S01342 **probable**.

---

## 5. Generator, rotating (Γεννήτρια)

**(a)** **S00819** Machine, general symbol (06-04-01). The asterisk is replaced by a letter code: C rotary converter, **G generator**, GS synchronous generator, M motor, MG motor/generator, MS synchronous motor (QET file text, reproducing the IEC remark). Examples: S00831/S00833/S00834 (synchronous generators). A00131: for a non-rotating (static) generator use S00899; for a rotating one use S00819.

**(b) Geometry:** QET `en_60617_06/en_60617_06_04/en_60617_06_04_01.elmt`.
- **Circle Ø60** (`ellipse -60,-60,60,60`) with the asterisk at the centre.
- In use: "G" centred, and the kind of current below it or beside it: `G` + `~` / `3~` for an AC generator, or `G` + "=" for DC.
- Connection points: the circle's top and bottom (or left and right) quadrant points.

**(c) Text inside:** yes. The letter(s) G / GS and the current-kind qualifier are part of the symbol.

**(d) Letter code:** G (2019 GA, GAA AC generator).

**(e) Sources:** [1], [2] pp. 40–52, [3].

**(f) Confidence:** **confirmed**.

---

## 6. Two-winding transformer (Μετασχηματιστής δύο τυλιγμάτων)

**(a)** **S00841** Transformer with two windings, general symbol, **Form 1** (06-09-01). S00842 is Form 2 (06-09-02); S00843 is with polarity dots.

- **A00128:** Form 1 uses a circle for each winding. *"Use of this form is suitable only for single-line representation"*; with this form, core symbols are not shown.
- Form 2 uses the inductor (semicircles) S00583 for each winding.

**(b) Geometry, Form 1:** QET `en_60617_06/en_60617_06_09/en_60617_06_09_01.elmt`.
- **Two circles Ø60**, centres 40 apart on the same axis (overlap = 20 = ⅓ D):
  - `ellipse -60,-120,60,60` (centre (-30,-90));
  - `ellipse -60,-80,60,60` (centre (-30,-50)).
- Terminal lines 20 long on the outer poles: (-30,-140)-(-30,-120) and (-30,-20)-(-30,0).
- Terminals at (-30,-140) N and (-30,0) S.
- Vector group, voltages and power go beside the symbol (e.g. `20/0.4 kV Dyn11 250 kVA`). Winding connection marks (Y, Δ) may be drawn inside each circle (examples S00852 and others).

**(c) Text:** optional winding-connection qualifiers inside the circles; ratings outside.

**(d) Letter code:** T (2019 TA, TAA transformer).

**(e) Sources:** [2] Czech handbook pp. 45–46 (A00127–A00130), [1], [3].

**(f) Confidence:** **confirmed**.

---

## 7. Switching and protective devices

### 7.0 How the IEC switchgear symbols are built

Each power-switching symbol = the **make contact S00227** + a **function qualifier placed at the fixed-contact end** (the end opposite the pivot). For S00287 / S00288 / S00290 / S00284 the DB "Applies" field confirms this: they apply S00219 / S00220 / S00221 / S00218 + S00227.

**Qualifiers** (QET `en_60617_07/en_60617_07_01/`):

| ID | Qualifier | Drawing (QET, isolated) |
|---|---|---|
| S00218 | Contactor function | Semicircle, Ø10, with both ends on the fixed-contact line, bulging toward the moving contact: `arc -5,-10,10,10 start 90 span 180` with stub (0,0)-(0,-10) |
| S00219 | Circuit-breaker function | **Cross ×**: two diagonals of a 10×10 square, (5,-5)-(-5,5) and (5,5)-(-5,-5) |
| S00220 | Disconnector (isolator) function | **Bar** perpendicular to the fixed contact, 10 long: (-5,0)-(5,0) |
| S00221 | Switch-disconnector function | **Circle Ø10 with a tangent bar** on the far side: `ellipse -5,-5,10,10` + bar (-5,-5)-(5,-5) |
| S00222 | Automatic tripping function | Small **filled square** 10×10. In applications it is drawn small on the moving contact |
| S00226 | Positive operation | — |

- **A00060:** for some symbols a small circle representing the pivot must be shown (e.g. S00231).
- **A00061** applies to all of these. Text not retrieved.

**Base make contact S00227** (QET `en_60617_07/en_60617_07_02/en_60617_07_02_01.elmt`, vertical):
- Upper (fixed) terminal line (0,-40)-(0,-20), length 20.
- Lower terminal line (0,0)-(0,20), length 20.
- **Moving contact** from the pivot (0,0) to (-8,-23): length ≈ 24.4, inclined ≈ 19° from the axis, toward the **left**, overshooting the fixed-contact end by 3.
- Terminals (0,-40) N and (0,20) S. Total terminal-to-terminal 60 = 6 M. The open "gap" zone (fixed end to pivot) = 20 = 2 M.
- Variant 07_02_02 shows the pivot circle Ø4.
- Note: ISO 81714-1 6.7 asks for inclined lines at 15° increments or simple gradient ratios. 8:23 is not one of them, so for a clean CAD grid use **1:3 (≈18.4°)** or **30°**. Proportions do not change the meaning.

### 7a. Switch / make contact (Διακόπτης, επαφή κλεισίματος)

**S00227** "Make contact, general symbol; Switch, general symbol" (07-02-01). DB function class K, Q; application classes circuit, connection, function and overview diagrams. Geometry as in 7.0. Manually operated switch: S00253 (07-07-01) adds a dashed mechanical link and an actuator. Letter: **Q** (power) / S (manual control switch). **Confirmed.**

### 7b. Disconnector / isolator (Αποζεύκτης / απομονωτής)

**S00288** "Disconnector; Isolator" (07-13-06). DB: Applies S00220 + S00227; function class Q. S00292 is the variant with a manually operated blocking device; S00289 is the two-way disconnector.

Geometry (QET `…07_13/en_60617_07_13_06.elmt`): S00227 + **bar (-3,-20)-(3,-20)** across the end of the fixed contact (6 long). Letter **Q** (2019 QB, QBA "disconnector without built-in fuse"). **Confirmed.**

### 7c. Switch-disconnector / load-break switch (Διακόπτης φορτίου / αποζεύκτης φορτίου)

**S00290** "Switch-disconnector; On-load isolating switch" (07-13-08). DB: Applies **S00221 + S00227**; function class Q. S00291 is the automatic-release variant.

Geometry (QET `…07_13/en_60617_07_13_08.elmt`):
- Fixed terminal line shortened to (0,-40)-(0,-24).
- **Circle Ø4** `ellipse -2,-24,4,4`, i.e. centre (0,-22), spanning y -24…-20.
- **Bar (-2,-24)-(2,-24)** tangent to the circle on the terminal side.
- Moving contact (0,0)-(-8,-23).

So it is **circle + bar**: the disconnector bar plus the switch (load-break) circle. Letter **Q** (2019 QB/QBA lists the switch-disconnector as an example). **Confirmed.**

### 7d. Fuse (Ασφάλεια)

**S00362** "Fuse, general symbol" (07-21-01), DB function class **F**. **S00363** "Fuse": the side that remains live after blowing is shown with a thick line (DB remark). S00364 is the striker fuse.

Geometry (QET `…07_21/en_60617_07_21_01.elmt`):
- **Rectangle 10×30 (1:3)** `rect -5,-15,10,30`.
- **The conductor passes straight through its long axis**: line (0,-30)-(0,30).
- Terminals (0,±30). Terminal lines 15 each side.
- S00363: the top 10×5 of the rectangle is filled (QET draws the "thick line" as a filled band).

Letter **F** (2019 FC, FCA). **Confirmed.**

### 7e. Fuse-switch, fuse-disconnector, fuse switch-disconnector (Ασφαλειοδιακόπτης / ασφαλειοαποζεύκτης / ασφαλειοαποζεύκτης φορτίου)

| ID | Name | DB "Applies" |
|---|---|---|
| **S00368** | Fuse-switch (07-21-07) | — |
| **S00369** | Fuse-disconnector; Fuse isolator (07-21-08) | S00220 + S00368 |
| **S00370** | Fuse switch-disconnector; On-load isolating fuse switch (07-21-09) | S00221 + S00368 |

DB function class F, Q.

Geometry (QET `…07_21/en_60617_07_21_07/08/09.elmt`): **the moving contact *is* the fuse**.
- Lower terminal (0,30)-(0,10).
- Blade from pivot (0,10) to (-5,-10) (gradient 1:4).
- A **fuse rectangle drawn along the blade**, ≈4 wide × 11 long, centred on the blade: polygon corners (-3,6), (-6,-5), (-2,-6), (1,5).
- Fixed terminal (0,-10)-(0,-30).
- **S00369** adds the **bar** (-2,-10)-(2,-10).
- **S00370** adds **circle Ø2 + bar**: circle centre (0,-11), bar at y=-13, fixed terminal shortened to start at y=-13.

Letter **Q** for the switching function (2019 QBB "fused disconnector") or F when the protective function dominates. Pick one rule project-wide; QB/QBB is recommended for fuse switch-disconnectors. **Confirmed.**

### 7f. Circuit breaker, MCB/MCCB (Διακόπτης ισχύος / μικροαυτόματος)

**S00287** "Circuit breaker" (07-13-05). DB: Applies S00219 + S00227; function class Q. Also S01859 "Disconnecting circuit breaker" and S01860 its function qualifier (newer DB symbols, drawing not seen); use these when the breaker is declared suitable for isolation.

Geometry (QET `…07_13/en_60617_07_13_05.elmt`): S00227 + **cross ×** at the fixed-contact end, centred at (0,-20), half-size 2: (-2,-22)-(2,-18) and (2,-22)-(-2,-18).

Thermal/magnetic releases (optional) are shown by S00296-style attached qualifiers. In SLDs the rating is usually written beside the symbol (e.g. `C16 / 6 kA`, `4P 63 A`).

Letter **Q** (2019 QA, QAB). Note: the 2019 table also lists the "miniature circuit-breaker" under F / FCB "overcurrent protecting object". Choose one convention; Q/QA is the long-standing practice. **Confirmed.**

### 7g. Residual current device: RCCB, RCBO (Διακόπτης διαφυγής έντασης, ΔΔΕ)

**(a)** There is **no dedicated RCD symbol** in the 1572-entry IEC 60617 index. The DB provides the building blocks:

- S00327 "Measuring relay; Device related to a measuring relay" (07-16-01). A00091: the asterisk is replaced by letters or qualifiers in this order: measured quantity and its manner of variation, then energy-flow direction, …
- S00331 "Differential current", S00332 "Percentage differential current", **S00333 "Earth fault current"**, S00329 "Residual voltage" (qualifiers, 07-16-xx).
- S00145 "Mechanical link".
- S00287 (circuit breaker) or S00290 (switch-disconnector).

**(b) Best documented alternative** (composite, as used in manufacturer and QET libraries):

- **RCCB (RCD without overcurrent protection):** switch-disconnector S00290 on the line, plus a **dashed mechanical link** (S00145) from the moving contact to a **measuring-relay box S00327** placed beside it. Inside the box write `IΔ` (residual current; the letter symbol for residual current in IEC 60027-1 / IEC 61008 is IΔ, and the rated value is IΔn). Rating beside it: `40 A / 30 mA, type A`.
- **RCBO:** the same, but with the circuit breaker S00287 as the base contact.
- QET's own composite (non-EN-60617 folder, `10_electric/10_allpole/200_fuses_protective_gears/50_residual_current_circuit_breaker/interrupteur_differentiel.elmt`) draws:
  - two poles, each a contact with a **circuit-breaker cross** at the fixed contact;
  - a **toroid** (dashed ellipse/arcs) around both conductors below the contacts;
  - a dashed mechanical link to the toroid.
  - Its `rcbo_01.elmt` adds a release box and a test button "T".
  - These are manufacturer-style, not IEC IDs.

**(c) Text:** `IΔ` inside the relay box is part of the composition; ratings outside.

**(d) Letter code:** **F** (2019 FB "earth fault current protecting object", **FBA residual current device**). Some practices use Q for RCCB/RCBO as switching devices.

**(e) Sources:** [1] DB pages S00327/S00329/S00331/S00333 (names), [2] Czech handbook p. 62 (A00091), [3] QET composite files, [10].

**(f) Confidence:** **not confirmed** (composite symbol, no IEC ID).

### 7h. Contactor main contact (Κύρια επαφή ρελέ ισχύος / επαφέα)

**S00284** "Contactor; Main make contact of a contactor" (07-13-02); "contact opened in the unoperated position" (DB remark). Applies S00218 + S00227; function class Q. S00286 is the main break contact; S00285 the contactor with automatic tripping.

Geometry (QET `…07_13/en_60617_07_13_02.elmt`): S00227 + **semicircle** `arc -2.5,-24.5,5,5 start 90 span 180`, i.e. radius 2.5, centre (0,-22), ends on the axis at y -24.5 and -19.5, bulging toward the moving contact (left).

Letter **Q** (2019 QA, QAA). **Confirmed.**

### 7i. Relay / contactor coil (Πηνίο ρελέ / επαφέα)

**S00305** "Operating device, general symbol; Relay coil, general symbol", **Form 1** (07-15-01); Form 2 is S00306. DB function class K. A00089: an operating device with several windings may be shown by the corresponding number of inclined strokes inside the outline.

Geometry (QET `…07_15/en_60617_07_15_01.elmt`): **rectangle 40×20 (2:1)** `rect -20,-10,40,20`, leads (0,±10)-(0,±20) on the **long sides**, terminals (0,±20).

Letter: the coil carries the designation of the device it belongs to (−Q2 for a contactor, −K1 for a relay; 2019 KF / KFA). **Confirmed.**

**Sources for §7:** [1] DB pages S00218–S00227, S00284–S00305, S00362–S00373; [2] Czech handbook pp. 53–60; [3] QET folder `en_60617_07/…`.

---

## 8. Surge protective device (SPD) / surge arrester (Απαγωγός υπερτάσεων), DC and AC

**(a)**

| ID | Name | Notes |
|---|---|---|
| **S00373** | Surge diverter; Lightning arrester (07-22-03) | DB function class **F** |
| S00371 | Spark gap (07-22-01) | Use for a spark-gap (Type 1) arrester |
| S00372 | Spark gap, double | |
| S00558 | Resistor, voltage dependent (alt. name: **Varistor**) (04-01-03) | Use for a varistor (MOV) SPD |
| S00374 / S00375 | Protective gas discharge tube | Applies S00371 + S00693 |

**(b) Geometry:**

- **S00373** (QET `en_60617_07/en_60617_07_22/en_60617_07_22_03.elmt`):
  - **rectangle 10×20 (1:2)** `rect -5,-10,10,20`;
  - the upper lead enters the rectangle, (0,-20)-(0,-5), and ends in a **filled arrowhead pointing into the box** (triangle (-2,-8), (2,-8), (0,-2));
  - the lower lead (0,10)-(0,20) goes to earth.
  - Terminals (0,±20).
  - In an SLD the SPD is drawn as a **branch from the line to earth**: line side at the top, then the S00200 earth symbol (or PE bar) at the bottom.
- **S00371** spark gap: two filled arrowheads facing each other with a gap, (0,-8)→(0,-2) and (0,8)→(0,2).

**DC vs AC:** IEC 60617 has **no separate DC/AC SPD symbols**. Mark the kind of current with the qualifier S01401 (DC, "=" or "DC") or S01403 (AC, "~" or "AC") **beside** the symbol, plus the SPD type and Uc (e.g. `SPD T2, DC, Uc = 1000 V`; `SPD T1+T2, 3+NPE, Uc = 275 V~`). This follows the general rule that qualifying information is added next to the symbol (S01403/A00258, A00144 logic). Status: probable.

**(c) Text:** none inside the box. Type, Uc and In go beside it.

**(d) Letter code:** **F** (2019 FA "overvoltage protecting object"; **FAD surge protector**; FAB varistor arrester; FAA spark-gap arrester).

**(e) Sources:** [1] DB pages S00371–S00375, [2], [3], QET `10_electric/10_allpole/200_fuses_protective_gears/90_overvoltage_protections/parafoudre.elmt` (same drawing, labelled "EN 60617: 07-22-03"), [10].

**(f) Confidence:** ID **confirmed**; DC/AC marking **probable**.

---

## 9. Meters and instrument transformers

### 9a. Energy meter, watt-hour meter (Μετρητής ενέργειας, kWh)

**(a)** **S00912** "Integrating instrument, general symbol" (alt. name "Energy meter"); **S00933** "Watt-hour meter" (08-04-03). Related: S00938 multi-rate, S00943/S00944 with maximum demand, S00941 slave/repeater.

- **A00144 (S00910–S00912):** the asterisk inside the symbol is replaced by one of:
  - the letter symbol of the **unit** of the measured quantity or a multiple of it (e.g. V, **Wh, kWh**);
  - the letter symbol of the **quantity**;
  - a chemical formula;
  - a graphical symbol.
- Letter symbols are taken from IEC 60027. If the unit is shown, the quantity symbol may be written *below* it.
- "The number of rectangles above the symbol indicates the number of different totals of a multiple-tariff meter" (see S00938/S00939).

**(b) Geometry** (QET `en_60617_08/en_60617_08_04/en_60617_08_04_03.elmt`):
- **Square 40×40** with **"Wh"** centred.
- On top of it, a **band rectangle 40×20** (`rect -20,-60,40,20`), sharing the square's top edge.
- Total outline 40 wide × 60 tall. Connection at the bottom (and top) centre.
- Use "kWh" if desired: a multiple of the unit is allowed by A00144.

**(c) Text inside:** yes, the unit (Wh / kWh / varh) is part of the symbol.

**(d) Letter code:** **P** (2019 PG, **PGH** "meter for consumed or supplied energy"). Fasecad also lists BH/BHC "electric energy meter" (sensing); use P for the billing meter. Example: −P1.

### 9b. Bidirectional (import/export) meter (Αμφίδρομος μετρητής)

**(a)**

| ID | Name | Energy-flow qualifier used |
|---|---|---|
| **S00934** | Watt-hour meter, measuring energy transmitted in one direction only | arrow |
| S00935 | Watt-hour meter, counting the energy flow **from** the busbars | S00104 |
| S00936 | Watt-hour meter, counting the energy flow **towards** the busbars | S00105 |
| **S00937** | Watt-hour meter, counting in **both** energy flow directions | S00106 (bidirectional) |

**(b) Geometry:** the meter of 9a, with the energy-flow qualifier drawn **inside the top band** (QET `…08_04_04…07.elmt`):

- **S00934:** horizontal line (-15,-50)-(15,-50) across the band with a filled arrowhead at the centre, (-4,-48), (-4,-52), (4,-50), pointing right.
- **S00935 / S00936 / S00937:** the same horizontal line plus a **short vertical bar at its left end**, (-16,-52)-(-16,-48), which represents **the busbars**.
  - S00935 (from the busbars): arrowhead pointing **away** from the bar.
  - S00936 (towards the busbars): arrowhead pointing **toward** the bar.
  - **S00937 (both directions):** **two arrowheads pointing outward**, triangles (-4,-48), (-4,-52), (-12,-50) and (4,-48), (4,-52), (12,-50).
- For the utility import/export meter (net-metering), use **S00937**. Define in the legend that "busbars" = the installation side. Alternatively use two registers with S00935 + S00936 (two-rate style).

**(c)** "Wh"/"kWh" inside the square; arrows in the band.

**(d)** P / PG (PGH).

### 9c. Smart meter / power-flow sensor for zero export (Αισθητήρας ροής ισχύος)

**(a)** No IEC 60617 symbol for a "power-flow sensor" or "export limiter". Best documented alternatives:
1. **S00910 Indicating instrument** (circle; A00144: put "W" inside = wattmeter) with the energy-flow qualifier S00106 beside it. Shows "measures active power, both directions".
2. If it is a **measuring transducer** sending a signal to the inverter: **S00213 Converter** (alt. name "measuring transducer"). Write "P" in the input half and the output signal (e.g. "RS485") in the other half (A00056). Draw the signal link to the inverter as a **dashed** line, which is also how DEDDIE draws it (see §14).

**(b) Geometry:** S00910 = **circle Ø40** (QET `en_60617_08/en_60617_08_01/en_60617_08_01_01.elmt`, `ellipse -20,-40,40,40`); the QET pointer is a placeholder for "*". S00213 as in §3.

**(d) Letter code:** **B** (2019 BJ "power sensing object"; BJA power meter).

**(f) Confidence:** **not confirmed** (no dedicated symbol).

### 9d. Current transformer, single-line form (Μετασχηματιστής έντασης)

**(a)** **S00850** "Current transformer, general symbol", **Form 1** (06-09-10); S00851 Form 2 (06-09-11). Examples S00880–S00883, S00890/S00891. A00128: for current and pulse transformers, a straight line may be used for the primary in both forms.

**(b) Geometry, Form 1** (QET `en_60617_06/en_60617_06_09/en_60617_06_09_10.elmt`):
- The **primary conductor is a straight line through the symbol**: (-30,-60)-(-30,0).
- A **circle Ø20** centred on the line at (-30,-30).
- The **secondary** leaves the circle horizontally: (-20,-30)-(10,-30).
- Two **oblique strokes** across the secondary lead (S00002 style: (-10,-20)-(0,-40) and (-5,-20)-(5,-40)) indicate two secondary conductors.
- Ratio beside it, e.g. `100/5 A, 5 VA, cl. 0.5`.

**(d) Letter code:** **B** (2019 BC, BCA current transformer).

### 9e. Voltmeter, ammeter (Βολτόμετρο, Αμπερόμετρο)

**(a)**
- **S00913** Voltmeter (08-02-01).
- **Ammeter:** there is no separate "ammeter" ID in the index (only S00914 "reactive current ammeter"). Use **S00910 Indicating instrument** with **"A"** inside, exactly as A00144 prescribes (unit symbol replaces "*").
- S00916 varmeter, S00917 power-factor meter, S00919 frequency meter.

**(b) Geometry:** **circle Ø40** with the unit letter centred (QET `…08_02_01.elmt`: `ellipse -20,-40,40,40`, text "V").

**(c)** Yes, the unit letter is part of the symbol.

**(d)** **P** (2019 PG, PGA voltmeter, PGC ammeter).

**Sources for §9:** [1], [2] pp. 67–70 (A00144–A00148), [3].

**Confidence:** 9a, 9d, 9e **confirmed**; 9b ID confirmed, geometry **probable**; 9c **not confirmed**.

---

## 10. Signal (indicator) lamp (Ενδεικτική λυχνία)

**(a)** **S00965** "Lamp, general symbol; Signal lamp, general symbol" (08-10-01). S00966 is the flashing type; S00975 is energised by a built-in transformer.

**A00174 (S00965, S00966):** if required, add a colour code: **RD** red, **YE** yellow, **GN** green, **BU** blue, **WH** white. For the lamp type: Ne, Xe, Na, Hg, I, IN (incandescent), EL, ARC, FL, IR, UV, **LED**.

**(b) Geometry** (QET `en_60617_08/en_60617_08_10/en_60617_08_10_01.elmt`):
- **Circle Ø20** with an **X** whose four ends lie on the circle: (-7,-3)-(7,-17) and (-7,-17)-(7,-3), i.e. at 45°, offset ±7 = r/√2.
- Leads attach at opposite quadrant points of the circle (top/bottom or left/right).

**(c)** No text inside. The colour/type code goes **beside** the symbol (e.g. `GN`, `LED`).

**(d)** **P** (2019 PF, PFA "indicator light"). A lamp used for lighting is E (EA).

**(e)** [1], [2] p. 72–73, [3]. **(f) confirmed.**

---

## 11. Earth, PE, functional earth, equipotential bonding, earthing busbar

**(a)**

| ID | Name | Earlier | Notes |
|---|---|---|---|
| **S00200** | Earth, general symbol (alt.: earthing, ground) | 02-15-01 | DB remark: definition IEV 195-02-03 |
| **S01408** | Functional earthing; Functional grounding (US) | DB | Definition IEV 195-01-13 |
| **S00202** | Protective earthing (alt. names: protective earthing **conductor**, protective earthing **terminal**) | 02-15-03 | DB function class "–, W, X"; definition IEV 195-01-11. Applies S00200 |
| **S00204** | Protective equipotential bonding (alt.: protective bonding conductor/terminal) | 02-15-05 | IEV 195-01-15 |
| **S01409** / **S01410** | Functional equipotential bonding (two forms) | DB | IEV 195-01-16 |
| S00201 / S00203 | (former "Noiseless earth" and "Frame, chassis") | 02-15-02 / 02-15-04 | **Not available in the current DB** (HTTP 404 on 2026-12-04). Replaced by the functional symbols above (probable) |

**(b) Geometry** (QET `en_60617_02/en_60617_02_15/`):

- **S00200 Earth:**
  - vertical lead 15 long, (0,-15)-(0,0);
  - **three horizontal lines of decreasing length**: 20 at y=0, 14 at y=5, 8 at y=10 (spacing 5, ratio ≈ 1 : 0.7 : 0.4).
  - QET adds a 1-px fourth dash at y=15. Ignore it.
  - Terminal at the top.
- **S00202 Protective earthing:** the earth symbol of S00200 **enclosed in a circle** (QET: circle Ø40 centred at (0,15)).
  - The QET file has an arc span of 0°, which is a bug. The IEC drawing is a full circle (IEC 60417-5019 PE symbol).
- **S01408 Functional earthing:** IEC drawing not seen. The former "noiseless earth" (QET 02_15_02) is the earth symbol with a **semicircle above it** (arc, centre (0,15), r=20, upper half). Probable form; not confirmed.
- **S00204 Protective equipotential bonding:** horizontal bar 20 long at the end of the lead, closed with a **downward-pointing triangle**: (-10,0)-(0,15)-(10,0). (QET 02_15_05.)
- **S01409/S01410 Functional equipotential bonding:** probably the former "frame/chassis" drawing: a bar with three oblique hatch strokes beneath it (QET 02_15_04: bar (-10,0)-(10,0), strokes (10,0)-(0,15), (0,0)-(-10,15), (-10,0)-(-20,15)). Not confirmed.
- **Earthing busbar (main earthing terminal, ΚΜΓ / ζυγός γειώσεων):** no dedicated IEC 60617 symbol. Draw:
  - a short thick bar (busbar convention, §12) with S00202 (PE) or S00204 attached; or
  - a terminal strip S00018 labelled "PE" / "MET".
- **PE conductor on an SLD line:** use the conductor marker S00447 (§16) or the letters "PE" (A00106 allows the IEC 60445 letters N, PE, PEN instead of the markers).

**(c)** No text inside, except the IEC 60445 letters next to the symbol where used.

**(d) Letter code:** **W** for earthing conductors and bars (2019 **WE**: WEA earthing busbar, WEB earthing cable); X for an earth terminal. The DB function class of S00202 is "–, W, X".

**(e)** [1] DB pages S00200, S00202, S00204 (and 404s for S00201/S00203), [2] Czech handbook p. 23, [3].

**(f)** S00200/S00202/S00204 **confirmed**; S01408–S01410 IDs confirmed, geometry **not confirmed**.

---

## 12. Terminal, terminal strip, connection point, crossing, busbar

**(a)**

| ID | Name | DB function class |
|---|---|---|
| **S00016** | Connection point (alt.: Junction) (03-02-01) | – |
| **S00017** | Terminal (03-02-02) | X |
| **S00018** | Terminal strip (03-02-03). A00002: "Terminal designations may be added." | X |
| **S00019** | T-connection, Form 1 (no dot) (03-02-04) | W, X |
| **S00020** | T-connection, Form 2 ("shown with junction symbol", Applies S00016) (03-02-05) | W, X |
| S00021 / S00022 | Double junction of conductors, Form 1 / Form 2 | |
| S00029 | Junction not interrupting the conductor | |

**(b) Geometry:**

- **Connection point S00016 = filled dot.** QET's T-connection Form 2 (`03_02_05`) and Branching (`03_02_09`) both use a **filled** dot Ø5, `ellipse -2.5,-2.5,5,5` filled black, consistent with the DB ("Applies S00016").
- **Terminal S00017 = small open circle**, same size Ø5.
- **Warning:** QET's standalone files `03_02_01` (junction) and `03_02_02` (terminal) have the fill **swapped** (junction open, terminal filled). Do not copy those two files. The fill rule above is from the DB "Applies" chain and standard practice; *probable* for the exact drawing.
- **Terminal strip S00018:** a row of adjacent rectangles, each 20 wide × 30 tall (QET), one per terminal, with designations written inside or above (A00002).
- **T-junction:** Form 1 (no dot) is allowed. Form 2 (dot) is clearer and commonly preferred.
- **Crossing without connection:** two lines simply cross, with no dot, gap or bridge. A connection at a crossing must be shown with the dot (S00016) or, better, offset as two T-junctions (S00021/S00022). IEC 61082-1 7.1.3 "Connecting lines" covers this; text not read, so probable.
- **Busbar (ζυγός):** no dedicated IEC 60617 symbol in the index. In SLDs a busbar is drawn as a **connecting line of increased width** (emphasis, IEC 61082-1 7.1.10 "Emphasizing of circuits"; ISO 81714-1: additional line widths at a ratio ≥ 2:1) with its designation. The energy-flow qualifiers S00104–S00106 refer to "the busbars", which confirms the concept in the DB. Probable.

**(c)** Terminal designations beside or inside the strip; no text in dots or circles.

**(d)** Terminals and strips **X** (2019 XD, XDA; signal terminals XG/XGB). Busbar **W** (2019 WD, **WDA** low-voltage busbar).

**(e)** [1] DB pages S00016–S00030, [2] pp. 26–27, [3].

**(f)** **confirmed** (busbar: **probable**).

---

## 13. Socket outlet and general load

**(a)**
- **S00457** "Socket outlet (power), general symbol; Receptacle outlet (power), general symbol" (11-13-01).
- **S00460** "Socket outlet (power) with protective contact" (11-13-04).
- Also S00458/S00459 multiple outlet, S00461 with shutter, S00462 with single-pole switch, S00464 with isolating transformer, S01897 "3 phase and 1 phase socket outlet".
- These carry the **installation diagram** application class (architectural plans). In a *circuit/overview* SLD the plug-and-socket S00033 / S00035 (single-line, multipole) is the circuit-diagram equivalent.

**(b) Geometry** (QET `en_60617_11/en_60617_11_13/en_60617_11_13_01.elmt` and `…_04.elmt`):
- **S00457:** a **semicircle Ø20** (upper half, flat side open, no closing line), with a lead coming in perpendicular to the flat side and touching the apex: arc centre (-10,0) r=10; lead (-10,-30)-(-10,-10).
- **S00460** adds a **bar 20 long tangent to the apex**, perpendicular to the lead, (0,-10)-(-20,-10): the protective contact.

**General load (φορτίο):** no "generic load" symbol in IEC 60617. Options:
- **S00059 Object** (rectangle) with a legend inside, e.g. "Loads" or "Φορτία". A00013: "suitable symbols or a legend shall be inserted in or added to the outline".
- The specific symbol of the load (motor S00819 "M", heater, luminaire S00484…).
- DEDDIE's example SLDs draw loads as plain **downward arrows** from a horizontal distribution line, labelled "Φορτία αυτοπαραγωγού". That is a utility drawing convention, not an IEC symbol.

**(d)** Socket **X** (2019 XD, XDB "plug-in low-voltage connection" / XDD power outlet). A load takes the letter of its kind (E heating/lighting, M motor…).

**(e)** [1], [2] pp. 99–100, [3], [6] DEDDIE figures.

**(f)** Socket **confirmed** (installation-diagram class); load **not confirmed**.

---

## 14. Supply network / point of common coupling / utility connection

**(a)** No IEC 60617 symbol specifically for "LV distribution network" or "PCC". Candidates in the DB:
- **S01903 "AC power supply"** (DB, Standard, from change request C00253: "no other applicable symbol"). Drawing **not seen**; a secondary description gives a circle with "~". Not confirmed.
- **S00455 "Consumers terminal, Service entrance equipment"** (11-12-06, installation-diagram class). QET `en_60617_11/en_60617_11_12/en_60617_11_12_06.elmt`: square 20×20 on the incoming line, with a filled dot at its centre, line through.
- S00389/S00390 substation and S00405/S00406 converting substation are network-map symbols.

**(b) Recommended practice (probable)**, following the Greek DSO's own example SLDs (DEDDIE/HEDNO FAQ on storage with net-metering, Figures 1–3):
- At the top of the sheet, a **horizontal line** labelled **"Δίκτυο ΧΤ"** (LV network) with the system data written per A00258 (S01403), e.g. `3/N ~ 400/230 V 50 Hz TN-C-S`. A00258 example: "3/N 400/230 V 50 Hz" and "3/N AC 400/230 V 50 Hz".
- Under it, the DSO meter ("Μετρητής 2"; DEDDIE draws it as a square with a bidirectional arrow and "A"). In an EN 60617-strict drawing, use **S00937**.
- A **red horizontal line "Όριο Δικτύου/Χρήστη"** marking the network/user boundary. In IEC terms this is the boundary S00064 (dash-dot) with a legend; the red colour is a DEDDIE convention.
- The DEDDIE figures also show:
  - an "S" box = energy-flow-direction sensor, linked to the converter controller by a **dashed** communication line;
  - converters as a square with a diagonal and "=" / "~" (S00896 style);
  - the battery as a cell symbol in a square;
  - meters 1 and 3 as squares with arrows.
- These DSO drawings are schematic and **not fully EN 60617** (e.g. their meter symbols are not S00933). Keep the layout but use the IEC symbols.

**(d)** The network is not part of the installation's designation structure. The connection point/service box can be −X0 (X: connecting).

**(e)** [6] DEDDIE page and images (`erotisi11ab-1.png`, `erotisi11c.png`, `erotisi12a…d.png`), [1], [2] p. 99.

**(f)** **not confirmed** (no dedicated IEC symbol; documented DSO practice given).

---

## 15. Enclosure / switchboard outline (Όριο πίνακα)

**(a)**
- **S00064 Boundary** (02-01-06):
  - A00018: "Any combination of short and long dashes may be used."
  - A00019: "The symbol may be drawn in any convenient shape."
- **S00062/S00063 Envelope** (Form 1/Form 2):
  - A00016: may be split into parts.
  - A00017: used to show a group of objects associated physically, mechanically or functionally.
  - A00014: special protective properties may be noted.
  - A00015: may be omitted if no confusion; must be shown if it has a connection.
- **S00059–S00061 Object** (solid outline).
- IEC 61082-1:2014 has clause **7.1.5 "Boundary frames"** (TOC confirmed).

**(b) Geometry:**
- **Dash-dot (long dash, short dash) rectangle** around the switchboard contents. QET `en_60617_02/en_60617_02_01/en_60617_02_01_06.elmt`: `line (-20,0)-(20,0)` with style `dashdotted`.
- Use the ISO 128-20 line type 04, "long-dashed dotted" (chain line), in the thin width. Write the board designation (e.g. `=A1  Γενικός Πίνακας`) at the top-left, inside or outside the frame.
- Use the **Envelope** (also dash-dot/dashed) when the outline represents a physical housing with a connection to it (e.g. a metal enclosure connected to PE).

**(c)** Board name and designation are text beside or inside the frame, not part of the symbol.

**(d)** The board as an object: **U** for the enclosure itself (2019 UC/UCA "enclosure"). The assembly is often designated with A (e.g. =A1 or −A1, "two or more purposes").

**(e)** [1] DB pages S00059–S00064, [2] p. 11, [3], [9] TOC.

**(f)** **confirmed**.

---

## 16. Conductor markings and cable annotation

**(a)**

| ID | Name | Note |
|---|---|---|
| **S00001** | Connection, general symbol (alt.: conductor; cable; line; transmission path) | DB remark: see also S00058 |
| **S00002** | Group of connections (number indicated), **Form 1**: one oblique stroke per conductor | DB remark: "Three connections shown." |
| **S00003** | Group of connections, **Form 2**: **one stroke + the number** | |
| S00058 | Group of connections | |
| **S00004** | Direct current circuit | DB remark example: "110 V, two aluminium conductors of 120 mm²" |
| **S00005** | Three-phase circuit | DB remark example: "50 Hz, 400 V, three conductors of 120 mm², with neutral of 50 mm². 3N may be replaced by 3+N." |
| S00446 / S00447 / S00448 / S00449 | Neutral conductor / Protective conductor / Combined PEN / Three-phase wiring with N and PE (11-11-01…04) | A00106: may be replaced by letter symbols per IEC 60445 |
| **S01401 / S01402** | Direct current, Form 1 (graphic) / Form 2 ("DC") | |
| **S01403 / S01404** | Alternating current, Form 1 ("~") / Form 2 ("AC") | A00258 examples |
| S00077 / S00078 | Positive / negative polarity (+ / −) | |

**Application note A00193 (S00001–S00005):**
- When one line represents a group of conductors, the number of connections may be shown **either by the corresponding number of oblique strokes or by one oblique stroke followed by a figure** giving the number.
- Additional information may be given: kind of current, distribution system, frequency, voltage, number of conductors, **cross-section of each conductor**, chemical symbol of the conductor material.
- **The number of conductors is followed by the cross-section, separated by "×". If different cross-sections are used, they are separated by "+".**

**A00194:** dimensional data for cables per IEC 60189 / 61156 / 61196 … The length of the connection symbol may be adapted to the layout.

**A00192 (S00002/S00003 and S01414/S01415):** further strokes rules.

**(b) Geometry:**

- **Strokes** (QET `en_60617_03/en_60617_03_01/en_60617_03_01_02.elmt`): each stroke spans 10 along the line and ±10 across, i.e. inclined ≈ 63° to the line, sloping "/" for a horizontal line. Strokes are spaced 5 apart; three strokes at x = -5, 0, 5 (centres).
- **Form 2** (`…_03.elmt`): a single stroke (-5,10)-(5,-10) with the number written next to it.
- **When to use which:** use individual strokes for small counts (2–3, maybe 4). Use **one stroke + number** for larger counts or when space is short. Both forms are standard; a drawing should use one consistently.
- **Annotation format** (A00193 + S00004/S00005 remarks + A00258):
  - `3/N/PE ~ 50 Hz 400/230 V` (system) above the line;
  - cable data e.g. **`5 × 16 mm² Cu`**, or with mixed sections **`3 × 120 mm² + 1 × 70 mm²`**, optionally with the type (e.g. `NYY-J 5×16 mm²`, `H1Z2Z2-K 1×6 mm²`).
  - A00258 also allows the system type (TN-S, TT…) from IEC 60364 to be added.
- **N / PE / PEN markers on a single line** (QET `en_60617_11/en_60617_11_11/`):
  - **Neutral S00446:** an oblique stroke with a **small dot** at its upper end. QET draws it filled, Ø3.
  - **Protective S00447:** an oblique stroke with a **short bar** (6 long) across its upper end, i.e. a "T".
  - **PEN S00448:** stroke with both the dot (mid-stroke) and the bar.
  - **S00449:** three plain strokes (phases) + an N stroke + a PE stroke, all crossing the same line.
  - Equivalent per A00106: the letters **N, PE, PEN** (IEC 60445).
- **DC / AC marks** (QET `en_60617_02/en_60617_02_02/…_03.elmt`, `…_04.elmt`):
  - **DC Form 1:** a solid line (20 long) with a **dashed line of equal length below** it (the IEC 60417-5031 form; QET (-10,-10)-(10,-10) solid, (-10,0)-(10,0) dashed). DB drawing not seen, so probable.
  - **AC Form 1:** "~" (one sine period).
  - Form 2 is the letters "DC" / "AC" (IEC 61293 letter symbols, upper case without dots). Use these in the circuit annotations, e.g. `DC 1000 V` or `= 1000 V`, and `3/N AC 400/230 V 50 Hz`.

**Line types for DC, AC, PE, signal:**
- **IEC 60617 / IEC 61082-1 do not define different line types for DC vs AC or for PE power conductors.** All connections are continuous lines (S00001). The kind of current and PE are shown with the qualifiers and markers above.
- Dashed lines in IEC 60617 have specific meanings:
  - **mechanical link** S00144/S00145;
  - screens S00065 (dashed);
  - envelope/boundary (dash-dot);
  - in practice, signal/communication links (e.g. the DEDDIE "communication" line between the flow sensor and the inverter).
- Recommendation:
  - power conductors (DC and AC): continuous;
  - communication/signal: dashed, defined in the legend;
  - mechanical links: dashed per S00145;
  - boundaries: dash-dot.
- Colour (e.g. DC red/black, PE green-yellow) is allowed only as a supplement (IEC 61082-1 5.3 "Colours, shading and patterns"); the drawing must remain readable in monochrome.

**(d)** Cables **W** (2019 WD, **WDB** low-voltage cable; earthing cable WEB; signal/data cable WG, WGA/WGB). Example: −W1.

**(e)** [1] DB pages S00001–S00005 (remarks), [2] pp. 12, 25–26, 98 (A00193, A00194, A00258, A00106), [3].

**(f)** **confirmed** (DC Form 1 drawing **probable**).

---

## 17. Presentation rules (IEC 61082-1, ISO 81714-1, IEC 60617 DB introduction)

What was read directly:

1. **Module M and grid.**
   - IEC 60617 DB introduction: "The symbols in the database are shown on a grid pattern with a **modulus M** to specify symbol proportions. For readability **the modulus shall be equal to or greater than the lettering height**."
   - ISO 81714-1:2010 6.5: symbols are designed on an orthogonal grid of lines spaced **1 M**, which may be subdivided into a 0.1 M or a 0.125 M grid.
   - **M = 2.5 mm:** IEC 61082-1:2006 Figure 7 is titled "Example of a reference grid (Page A3 landscape, **module size 2,5 mm**, reference grid 16 M)". ISO 14617-1 (graphical symbols for diagrams, non-electrical) states the module M = 2.5 mm (search snippet; secondary).
   - **Recommendation: M = 2.5 mm.** Place all connect nodes (terminals) on the 2.5 mm grid, and in practice on a multiple of it.
2. **Line width.**
   - ISO 81714-1:2010 6.6: "The relation between the line width and the module size M … shall be **1:10**. Characters and lines of graphical symbols should have the same line width. Standardized line widths given in ISO 128-20 should be used. If additional line widths are required, the ratio between any two line widths should be **at least 2:1**."
   - So with M = 2.5 mm: **0.25 mm** for symbols, connecting lines and text, and **0.5 mm** (or 0.7 mm) for emphasised lines such as busbars and main circuits (IEC 61082-1 7.1.10 "Emphasizing of circuits", heading only).
   - IEC 61082-1:2014 has clause **5.10 "Line widths"** (not readable here). The values above follow its normative references (ISO 128-20, ISO 81714-1).
3. **Text height.**
   - Lettering per **ISO 3098-5** (CAD lettering, normative reference of IEC 61082-1).
   - ISO 3098-0 nominal heights 1.8 / **2.5** / **3.5** / 5 / 7 mm, with stroke width h/14 or h/10. For h = 2.5 mm the line width is 0.25 mm (ISO 3098-0 table, search snippet).
   - Since M ≥ text height (DB rule): **2.5 mm text for designations and ratings, 3.5 mm for titles**.
4. **Lines and angles** (ISO 81714-1 6.7):
   - lines meeting at an acute angle not less than 15°;
   - inclined lines in **15° increments** or simple gradient ratios (1:1, 2:1, 3:1, 4:1);
   - lines begin and end on grid intersections; arc end points on grid intersections; curves only from arcs and straight lines;
   - outline lines carrying connect nodes on the 0.5 M or 1 M grid.
5. **Orientation** (IEC 60617 DB introduction):
   - "Most symbols of IEC 60617 are designed for a **signal flow from left to right**. This principle should also be maintained in all diagrams."
   - Symbols "may be turned or mirror-imaged if the meaning will not thereby be changed".
   - Block symbols containing letters or qualifiers "shall be oriented so that they can be **read from the bottom edge or from the right-hand edge**".
   - Implication for the editor: when a symbol is rotated, keep its internal text upright (rotate 0° or 90° only, never upside-down).
   - In LV SLDs the usual layout is top-down power flow (network at the top). This is a permitted rotation, so keep the text readable.
   - IEC 61082-1:2014 Figure 75 "Orientation of contact symbols" (not read).
6. **Terminals** (IEC 60617 DB introduction): "Most symbols are shown without explicit symbols for any terminals. Generally, it is not necessary to add symbols for terminals … In a few cases, the terminals are part of the symbol." Do **not** auto-draw terminal circles at every connect node; draw S00017 only where a real terminal is meant.
7. **Terminal / connecting-line spacing.**
   - ISO 15519-1 (secondary snippet): parallel connecting lines at **1 M** spacing, on grid lines.
   - The EN 60617-7 preface (secondary snippet): switchgear symbols laid out so that the distance between connecting lines is a multiple of a module, using **2 M** to leave room for terminal designations.
   - **Recommendation:** multipole devices and parallel feeders at **2 M = 5 mm** pole pitch minimum, typically 10 mm in an SLD. Status: probable.
8. **Choice of symbols** (DB introduction):
   - Use the **preferred form** ("Form 1") if practical, otherwise the form appropriate to the application class.
   - Use "general symbols" when more specific ones are neither required nor desired.
   - Do not overload a symbol with qualifiers.
   - Composite symbols are built from existing ones ("Applies" field), with qualifiers inside, outside or across the basic symbol.
9. **Application classes:** each DB symbol lists the document kinds it is meant for. The **"Overview diagram (including … single-line diagrams)"** class is the one for SLDs. For example, S00227 is valid for "Circuit, Connection, Function, Overview diagrams"; S00457 (socket) is an "installation diagram" symbol.
10. **Reference designations:** per IEC 81346-1/-2, presented near the symbol (IEC 61082-1 7.1.6). Examples:
    - `−Q1` (circuit breaker), `−F1` (fuse), `−F2` (SPD), `−T1` (inverter), `−G1` (PV array), `−C1` (battery), `−P1` (energy meter), `−B1` (CT/power sensor), `−X1` (terminals), `−W1` (cable);
    - the board as `=A1` or `+A1` (location).

**Sources:** [1] IEC DB info document (sections "Symbol size", "Orientation of symbols", "Representation of terminals", "Choice of symbols"), [8] ISO 81714-1:2010 sample (6.5–6.7), [9] IEC 61082-1:2014 sample (TOC, normative references), [9b] IEC 61082-1:2006 sample (Figure 7 caption).

**Confidence:** items 1, 2 (ratio), 4, 5, 6, 8, 9 **confirmed**; the exact IEC 61082-1 5.10/5.11 values and item 7 **probable**.

---

## Appendix A — QElectroTech files used (CC BY 3.0, © The QElectroTech team; attribution required)

Base: `https://github.com/qelectrotech/qelectrotech-elements/tree/main/10_electric/91_en_60617/`

| Symbol | File |
|---|---|
| PV cell 05-06-03 | `en_60617_05/en_60617_05_06/en_60617_05_06_03.elmt` |
| PV generator 06-18-06 | `en_60617_06/en_60617_06_18/en_60617_06_18_06.elmt` |
| Static generator 06-16-01 | `en_60617_06/en_60617_06_16/en_60617_06_16_01.elmt` |
| Machine 06-04-01 | `en_60617_06/en_60617_06_04/en_60617_06_04_01.elmt` |
| Converters 06-14-01…06 | `en_60617_06/en_60617_06_14/en_60617_06_14_0[1-6].elmt` |
| Cell 06-15-01 | `en_60617_06/en_60617_06_15/en_60617_06_15_01.elmt` |
| Transformer 06-09-01/02, CT 06-09-10/11 | `en_60617_06/en_60617_06_09/…` |
| Switch qualifiers 07-01-01…05 | `en_60617_07/en_60617_07_01/…` |
| Make contact 07-02-01/02 | `en_60617_07/en_60617_07_02/…` |
| Power switching 07-13-01…13 | `en_60617_07/en_60617_07_13/…` |
| Coil 07-15-01 | `en_60617_07/en_60617_07_15/en_60617_07_15_01.elmt` |
| Measuring relay 07-16-01 | `en_60617_07/en_60617_07_16/en_60617_07_16_01.elmt` |
| Fuses 07-21-01…09 | `en_60617_07/en_60617_07_21/…` |
| Arresters 07-22-01…03 | `en_60617_07/en_60617_07_22/…` |
| Instruments 08-01, 08-02, meters 08-04 | `en_60617_08/…` |
| Lamps 08-10 | `en_60617_08/en_60617_08_10/…` |
| Earth 02-15-01…05 | `en_60617_02/en_60617_02_15/…` |
| DC/AC 02-02-03/04 | `en_60617_02/en_60617_02_02/…` |
| Outlines 02-01 | `en_60617_02/en_60617_02_01/…` |
| Energy flow 02-05-06…08 | `en_60617_02/en_60617_02_05/…` |
| Conductors 03-01, junctions 03-02 | `en_60617_03/…` |
| Socket outlets 11-13, conductor ID 11-11, service entrance 11-12 | `en_60617_11/…` |
| *Non-EN-60617* PV module "▭◁" | `10_electric/10_allpole/392_generators_sources/10_generators/photovoltaic_solar_module.elmt` |
| *Non-EN-60617* RCD / RCBO composites | `10_electric/10_allpole/200_fuses_protective_gears/50_residual_current_circuit_breaker/interrupteur_differentiel.elmt`, `rcbo_01.elmt` |
| SPD (labelled EN 60617 07-22-03) | `10_electric/10_allpole/200_fuses_protective_gears/90_overvoltage_protections/parafoudre.elmt` |

Known QET defects found (do not copy):
- `02_15_03` protective-earth circle has a 0° arc.
- `06_14_01` converter has no square.
- `03_02_01` / `03_02_02` junction and terminal fills are swapped.
- `06_18_06` has no terminals.
- Several EN 60617 elements define no terminals at all.

## Appendix B — Greek terms used

φωτοβολταϊκό πλαίσιο / στοιχειοσειρά / συστοιχία / φωτοβολταϊκή γεννήτρια; αντιστροφέας (inverter); μετατροπέας DC/DC; ανορθωτής; συσσωρευτής, μπαταρία, σύστημα αποθήκευσης ενέργειας (ΣΑΕ); γεννήτρια; μετασχηματιστής; διακόπτης (επαφή κλεισίματος); αποζεύκτης / απομονωτής; διακόπτης φορτίου (αποζεύκτης φορτίου); ασφάλεια (τήκτη); ασφαλειοαποζεύκτης; ασφαλειοαποζεύκτης φορτίου; διακόπτης ισχύος / μικροαυτόματος; διακόπτης διαφυγής έντασης (ΔΔΕ, «ρελέ διαφυγής»); ρελέ ισχύος / επαφέας (contactor); πηνίο; απαγωγός υπερτάσεων (SPD); μετρητής ενέργειας, αμφίδρομος μετρητής; μετασχηματιστής έντασης; βολτόμετρο; αμπερόμετρο; ενδεικτική λυχνία; γείωση, γείωση προστασίας (PE), λειτουργική γείωση, ισοδυναμική σύνδεση (προστατευτική / λειτουργική), ζυγός γειώσεων (ΚΜΓ); ακροδέκτης, κλεμμοσειρά, σημείο σύνδεσης (κόμβος), ζυγός (μπάρα); ρευματοδότης; φορτίο / κατανάλωση; δίκτυο ΧΤ, όριο δικτύου/χρήστη, σημείο σύνδεσης; ηλεκτρικός πίνακας; αγωγός, καλώδιο, διατομή.

---

## Sources

1. **IEC 60617 database (official).**
   - Symbol pages `https://library.iec.ch/grasymb/grasymb.nsf/(SysSymbol)/S00001` … `/S00400`: read directly 2026-12-04 (name, earlier publication, function class, remarks). Access stopped at a human-verification page, which was not bypassed.
   - Snapshot PDF https://library.iec.ch/grasymb/grasymb.nsf/9DB0E03D9B0C7678C1258CA0001D389D/%24FILE/IEC60617_Snapshot_2025-03-04.pdf: **HTTP 403, not read**.
   - Webstore page https://webstore.iec.ch/en/publication/2723: IEC 60617:2026 DB, ed. 1.0, 2026-03-04, ~1500+ symbols; no preview PDF.
   - IEC info document "IEC 60617 – Graphical Symbols for Diagrams" (2018, complete ID/name list and usage rules), public mirror: http://www.normservis.cz/download/view/iec/info_iec60617_DB.pdf
2. **ÚNMZ / CTN-ESiCCO, "Grafické značky používané na schématech a výkresech v elektrotechnice podle databáze IEC 60617DB" (2011)**, a selection of the IEC DB with IDs and application notes: https://homel.vsb.cz/~mlc37/TVB(FEI)/Znacky-IEC60617_DB.pdf
3. **QElectroTech elements, EN 60617 collection** (CC BY 3.0): https://github.com/qelectrotech/qelectrotech-elements/tree/main/10_electric/91_en_60617 (files in Appendix A).
4. Web-search snippets of IEC DB pages: S00686 (Photovoltaic cell), S00908, S00899, S01903 (AC power supply, change request C00253).
5. Consultform, "IEC 60617 SYMBOLS" (secondary, names only): http://www.consultform.ro/electrotehnica/wp-content/uploads/2020/11/IEC_60617_SYMBOLS.pdf
6. **HEDNO/DEDDIE**, FAQ on storage with RES/CHP of self-producers with net metering, with example SLDs: https://www.deddie.gr/en/support/installation-of-storage-systems-together-with-res-and-chp-stations-from-self-producers-with-net-metering-in-accordance-with-ministerial-decision/. Images: https://www.deddie.gr/wp-content/uploads/2025/12/erotisi11ab-1.png, …/erotisi11c.png, …/erotisi12a.png (b, c, d).
7. Autodesk AutoCAD Electrical help, IEC-60617 symbol previews (`HPW1_S00908` "Photovoltaic Generator", `HPW1_S00903…S00907`): https://help.autodesk.com/cloudhelp/2025/ENU/AutoCAD-Electrical/files/GUID-861363BD-49C1-4951-8114-1559F4D887CE.htm
8. ISO 81714-1:2010 sample (clauses 6.5 Grid; module, 6.6 Line width and module size, 6.7 Lines and arcs): https://cdn.standards.iteh.ai/samples/17099/30e16ed54f714022aac9a20ea8685db2/ISO-81714-1-2010.pdf
9. IEC 61082-1:2014 sample (TOC, normative references): https://cdn.standards.iteh.ai/samples/19897/2d9fca205e194863a04013d515c0e149/IEC-61082-1-2014.pdf. 9b: IEC 61082-1:2006 sample (Figure 7 caption, module 2.5 mm): https://cdn.standards.iteh.ai/samples/12806/d238628bfbf04cdab4d2325ed86f149c/IEC-61082-1-2006.pdf
10. IEC 81346-2:2019 letter codes (secondary tables): https://fisekon.com/en/calculators/letter-codes/ and https://fasecad.com/iec-81346-reference-designation
11. ISO 3098-0:1997 sample (lettering heights and line widths): https://cdn.standards.iteh.ai/samples/24792/1811286881f24ea49763a66a747029c8/ISO-3098-0-1997.pdf (search snippet only).
12. IEC 62548:2016 and IEC 62548-1:2023+A1:2025 samples (TOC: Figures 2–4 PV array diagrams): https://cdn.standards.iteh.ai/samples/22202/f8767a8d9ee94f3c8452018aaa563dc7/IEC-62548-2016.pdf, https://cdn.standards.iteh.ai/samples/iec/iec-62548-1-2023/be740c2b9c94498c9b6929828653f34f/iec-62548-1-2023-amd1-2025-csv.pdf
13. Wikipedia: not used.

### Open points to close with a DB subscription or a paid copy of the standards
- Exact drawings of S00908, S01342, S01401 (DC Form 1), S01408–S01410, S01859/S01860, S01903.
- IEC 61082-1:2014 clauses 5.10, 5.11, 5.12, 5.16, 7.1.3, 7.1.5, 7.1.10.
- IEC 81346-2:2019 tables, to confirm the 2- and 3-letter codes.
- IEC 62548 Figures 2–4, for the PV string presentation.
