import { applyStatic, numberFormat, registerStrings, t } from '../../i18n.js?v=__BUILD__';

registerStrings({
  el: {
    'bp.name': 'BESS Layout',
    'bp.intro': 'Σχεδιαστική προεπισκόπηση χωροθέτησης και ηλεκτρολογικής σύνδεσης',
    'bp.topology': 'Τοπολογία έργου',
    'bp.ac': 'AC-coupled με Φ/Β',
    'bp.dc': 'DC-coupled με Φ/Β',
    'bp.standalone': 'Μεμονωμένο BESS',
    'bp.plan': 'Κάτοψη',
    'bp.planType': 'Ενδεικτική διάταξη',
    'bp.sld': 'Μονογραμμικό',
    'bp.sldType': 'Εννοιολογικό',
    'bp.boundary': 'Όριο γηπέδου',
    'bp.fence': 'Περίφραξη',
    'bp.door': 'Ζώνη θύρας',
    'bp.road': 'Οδός πρόσβασης',
    'bp.north': 'Β',
    'bp.fixedPvShort': 'Σταθερά Φ/Β',
    'bp.fixedPv': 'Φ/Β · κλειδωμένο υπόβαθρο',
    'bp.exitShort': 'Έξοδος AC',
    'bp.exit': 'Σημείο σύνδεσης AC',
    'bp.dcBus': 'Ζυγός DC',
    'bp.acBus': 'Ζυγός AC',
    'bp.pv': 'Φ/Β',
    'bp.dcPv': 'Φ/Β DC',
    'bp.sharedShort': 'Κοινό PCS',
    'bp.shared': 'Κοινός μετατροπέας',
    'bp.pvInverter': 'Inverter Φ/Β',
    'bp.internal': 'PCS εντός',
    'bp.connectionShort': 'Σύνδεση',
    'bp.connection': 'Σημείο σύνδεσης',
    'bp.planSummary': 'Ενδεικτική κάτοψη {mode}. Απόσταση από περίγραμμα μπαταρίας έως PCS {gap} m.',
    'bp.summary.ac': 'Η μπαταρία μέσω του PCS και το cabinet με ενσωματωμένο PCS καταλήγουν μαζί με τον inverter Φ/Β στον κοινό ζυγό AC.',
    'bp.summary.dc': 'Η μπαταρία μέσω DC/DC και τα Φ/Β καταλήγουν σε κοινό ζυγό DC. Ο κοινός μετατροπέας συνδέει τον ζυγό με το σημείο σύνδεσης AC.',
    'bp.summary.standalone': 'Η μπαταρία συνδέεται μέσω PCS στο σημείο σύνδεσης AC.',
  },
  en: {
    'bp.name': 'BESS Layout',
    'bp.intro': 'Siting and electrical connection preview',
    'bp.topology': 'Project topology',
    'bp.ac': 'AC-coupled with PV',
    'bp.dc': 'DC-coupled with PV',
    'bp.standalone': 'Standalone BESS',
    'bp.plan': 'Site plan',
    'bp.planType': 'Illustrative layout',
    'bp.sld': 'Single-line diagram',
    'bp.sldType': 'Concept drawing',
    'bp.boundary': 'Site boundary',
    'bp.fence': 'Fence',
    'bp.door': 'Door clearance',
    'bp.road': 'Access road',
    'bp.north': 'N',
    'bp.fixedPvShort': 'Fixed PV',
    'bp.fixedPv': 'PV · locked reference',
    'bp.exitShort': 'AC output',
    'bp.exit': 'AC connection point',
    'bp.dcBus': 'DC bus',
    'bp.acBus': 'AC bus',
    'bp.pv': 'PV',
    'bp.dcPv': 'PV DC',
    'bp.sharedShort': 'Shared PCS',
    'bp.shared': 'Shared converter',
    'bp.pvInverter': 'PV inverter',
    'bp.internal': 'Integrated PCS',
    'bp.connectionShort': 'Connection',
    'bp.connection': 'Connection point',
    'bp.planSummary': 'Illustrative site plan for {mode}. Battery to PCS clearance is {gap} m.',
    'bp.summary.ac': 'The battery through its PCS, the cabinet with integrated PCS, and the PV inverter connect to a common AC bus.',
    'bp.summary.dc': 'The battery through a DC/DC converter and the PV share a DC bus. A common converter connects the bus to the AC connection point.',
    'bp.summary.standalone': 'The battery connects to the AC connection point through its PCS.',
  },
});

export function createPreview(root) {
  root.innerHTML = `
    <h1 tabindex="-1" data-i18n="bp.name"></h1>
    <p class="preview-intro" data-i18n="bp.intro"></p>
    <label class="preview-topology">
      <span data-i18n="bp.topology"></span>
      <select>
        <option value="ac" data-i18n="bp.ac"></option>
        <option value="dc" data-i18n="bp.dc"></option>
        <option value="standalone" data-i18n="bp.standalone"></option>
      </select>
    </label>
    <figure class="preview-sheet">
      <figcaption><h2 data-i18n="bp.plan"></h2><small data-i18n="bp.planType"></small></figcaption>
      <canvas role="img"></canvas>
      <ul class="preview-legend">
        <li><i aria-hidden="true"></i><span data-i18n="bp.boundary"></span></li>
        <li><i class="preview-fence" aria-hidden="true"></i><span data-i18n="bp.fence"></span></li>
        <li><i class="preview-ac" aria-hidden="true"></i>AC</li>
        <li><i class="preview-dc" aria-hidden="true"></i>DC</li>
        <li><i class="preview-access" aria-hidden="true"></i><span data-i18n="bp.door"></span></li>
      </ul>
    </figure>
    <figure class="preview-sheet">
      <figcaption><h2 data-i18n="bp.sld"></h2><small data-i18n="bp.sldType"></small></figcaption>
      <canvas role="img"></canvas>
    </figure>`;
  const select = root.querySelector('select');
  const heading = root.querySelector('h1');
  const [plan, diagram] = root.querySelectorAll('canvas');
  const palette = document.createElement('span');
  palette.hidden = true;
  root.append(palette);

  function color(value) {
    palette.style.color = value;
    return getComputedStyle(palette).color;
  }

  function getPalette() {
    return {
      text: color('var(--ink)'), neutral: color('var(--ink-2)'),
      paper: color('var(--surface)'), equipment: color('var(--sun)'),
      dc: color('var(--danger)'), access: color('var(--ok)'),
      fine: color('color-mix(in srgb, var(--ink) 12%, var(--surface))'),
      pv: color('color-mix(in srgb, var(--ink) 17%, var(--surface))'),
      tint: color('color-mix(in srgb, var(--sun) 13%, var(--surface))'),
      accessTint: color('color-mix(in srgb, var(--ok) 12%, var(--surface))')
    };
  }

  function drawing(canvas, width, height, ink) {
    const density = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(density, 0, 0, density, 0, 0);
    const base = parseFloat(getComputedStyle(root).fontSize) || 14;

    function line(points, stroke, weight = 1, dash = []) {
      ctx.beginPath();
      ctx.setLineDash(dash);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = weight;
      points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    function box(x, y, w, h, fill, stroke, dash = []) {
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, w, h);
      }
      if (stroke) line([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], stroke, 1, dash);
    }

    function label(value, x, y, { align = 'left', muted = false, small = false, heavy = false } = {}) {
      ctx.font = `${heavy ? 500 : 400} ${small ? Math.max(11, base * .84) : base}px system-ui, sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = muted ? ink.neutral : ink.text;
      ctx.fillText(value, x, y);
    }

    function port(x, y, stroke, filled = false) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = filled ? stroke : ink.paper;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
    }

    return { line, box, label, port };
  }

  function drawPlan(width, mode, ink) {
    const s = Math.min((width - 16) / 24, 27);
    const shift = (width - 24 * s) / 2;
    const top = 23;
    const narrow = width < 500;
    const { line, box, label, port } = drawing(plan, width, top + 15 * s + 15, ink);
    const x = value => shift + value * s;
    const y = value => top + value * s;
    const path = (points, stroke, weight, dash) => line(points.map(([e, n]) => [x(e), y(n)]), stroke, weight, dash);
    const rect = (e, n, w, h, fill, stroke, dash) => box(x(e), y(n), w * s, h * s, fill, stroke, dash);
    const dot = (e, n, stroke, filled) => port(x(e), y(n), stroke, filled);
    const note = (value, e, n, options) => label(value, x(e), y(n), options);
    const dc = mode === 'dc';
    const ac = mode === 'ac';

    for (let e = 2; e < 24; e += 2) path([[e, 0], [e, 15]], ink.fine);
    for (let n = 2; n < 15; n += 2) path([[0, n], [24, n]], ink.fine);
    rect(0, 0, 24, 15, null, ink.text);
    rect(.7, .7, 22.6, 13.6, null, ink.neutral, [5, 4]);
    rect(.72, 10.85, 22.56, 3.42, ink.fine);
    note(t('bp.road'), 3, 11.85, { small: true, muted: true });
    path([[22, 3.05], [22, 2.1], [21.72, 2.47]], ink.text);
    path([[22, 2.1], [22.28, 2.47]], ink.text);
    note(t('bp.north'), 22, 1.55, { small: true, align: 'center' });

    if (mode !== 'standalone') {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 5; col++) rect(2.15 + col * 1.15, 3.25 + row * 1.55, 1.02, .72, ink.pv, ink.neutral);
      }
      label(t(narrow ? 'bp.fixedPvShort' : 'bp.fixedPv'), x(2.15), y(3.25) - 13, { small: true, muted: true });
    }

    const battery = { e: 11.55, n: 3, w: 6.058, h: 2.438 };
    const pcs = { e: 11.55, n: 7.2, w: 2.815, h: 1.588 };
    const cabinet = { e: 18.55, n: 7.2, w: 1.15, h: 1.61 };
    const converter = { e: 19.25, n: 5.9, w: .96, h: .98 };
    const gap = pcs.n - battery.n - battery.h;
    const batteryPort = battery.e + battery.w;
    const pcsPort = pcs.e + pcs.w;

    if (dc) {
      path([[batteryPort, 4], [19.73, 4], [19.73, 5.9]], ink.dc, 2, [5, 4]);
      path([[20.21, 6.38], [21.15, 6.38], [21.15, 9.17], [16, 9.17], [16, 8.35], [pcsPort, 8.35]], ink.dc, 2, [5, 4]);
      path([[7.77, 7.04], [8.8, 7.04], [8.8, 9.17], [16, 9.17]], ink.dc, 2, [5, 4]);
      dot(16, 9.17, ink.dc, true);
    } else {
      path([[batteryPort, 4], [18.2, 4], [18.2, 6.8], [16, 6.8], [16, 7.62], [pcsPort, 7.62]], ink.dc, 2, [5, 4]);
    }

    const out = [21.7, 10.32];
    path([[12.96, pcs.n + pcs.h], [12.96, 10.32], out], ink.equipment, 2);
    if (ac) {
      path([[19.12, cabinet.n + cabinet.h], [19.12, 10.32]], ink.equipment, 2);
      dot(19.12, 10.32, ink.equipment, true);
    }
    dot(...out, ink.equipment);
    label(t(narrow ? 'bp.exitShort' : 'bp.exit'), x(21.75), y(10.32) + 15, { align: 'right', small: true });

    rect(battery.e, battery.n + battery.h, battery.w, 1.04, ink.accessTint, ink.access, [2, 3]);
    for (let e = battery.e + .3; e < 17.45; e += .53) {
      const run = Math.min(.38, batteryPort - e);
      path([[e, 6.3], [e + run, 5.62]], ink.access, .7);
    }
    rect(battery.e, battery.n, battery.w, battery.h, ink.tint, ink.equipment);
    [12.7, 14.15, 15.6, 16.9].forEach(e => path([[e, 3.28], [e, 5.1]], ink.equipment, .65));
    path([[battery.e, 5.438], [batteryPort, 5.438]], ink.access, 2.2);
    dot(batteryPort, 4, ink.dc);
    label('BESS-01', x(14.58), y(3) - 12, { align: 'center', heavy: true });

    rect(pcs.e, pcs.n, pcs.w, pcs.h, ink.tint, ink.equipment);
    note('∿', 12.96, 8, { align: 'center' });
    dot(pcsPort, dc ? 8.35 : 7.62, ink.dc);
    dot(12.96, pcs.n + pcs.h, ink.equipment);
    label('PCS-01', x(10.95), y(8), { align: 'right', small: narrow });

    if (dc) {
      rect(converter.e, converter.n, converter.w, converter.h, ink.tint, ink.equipment);
      dot(19.73, 5.9, ink.dc);
      dot(20.21, 6.38, ink.dc);
      label(narrow ? 'DC/DC' : 'DC/DC-01', x(21), y(5.35), { align: 'center', small: true });
    }
    if (ac) {
      rect(cabinet.e, cabinet.n, cabinet.w, cabinet.h, ink.tint, ink.equipment);
      rect(cabinet.e, cabinet.n, cabinet.w, .45, ink.equipment);
      path([[18.56, 8.8], [19.67, 8.8]], ink.access, 2);
      dot(19.12, cabinet.n + cabinet.h, ink.equipment);
      label('CAB-01', x(20.2), y(8), { small: true });
    }

    path([[10.95, 5.438], [10.95, 7.2]], ink.text);
    path([[10.72, 5.438], [11.55, 5.438]], ink.text);
    path([[10.72, 7.2], [11.55, 7.2]], ink.text);
    note(`${numberFormat(0, 2).format(gap)} m`, 10.5, 6.3, { align: 'right', small: true });
    path([[2.2, 13.25], [7.2, 13.25]], ink.text, 2);
    path([[2.2, 12.99], [2.2, 13.51]], ink.text);
    path([[7.2, 12.99], [7.2, 13.51]], ink.text);
    note('5 m', 4.7, 13.8, { align: 'center', small: true });

    plan.setAttribute('aria-label', t('bp.planSummary', { mode: select.selectedOptions[0].text, gap: numberFormat(0, 2).format(gap) }));
  }

  function drawDiagram(width, mode, ink) {
    const ac = mode === 'ac';
    const dc = mode === 'dc';
    const narrow = width < 500;
    const height = ac ? 202 : dc ? 155 : 105;
    const { line, box, label, port } = drawing(diagram, width, height, ink);
    const u = Math.min((width - 18) / 5, 138);
    const origin = (width - u * 5) / 2;
    const x = col => origin + u * col;
    const y = ac ? 96 : 56;
    const dcWire = points => line(points, ink.dc, 2, [5, 4]);
    const acWire = points => line(points, ink.equipment, 2);

    function device(cx, cy, symbol, id, note) {
      const half = symbol === '+ −' ? 16 : 17;
      box(cx - half, cy - 13, 2 * half, 26, ink.tint, ink.equipment);
      label(symbol, cx, cy, { align: 'center' });
      label(id, cx, cy + 25, { align: 'center', small: true, heavy: true });
      if (note) label(note, cx, cy + 40, { align: 'center', small: true, muted: true });
    }

    const busX = x(dc ? 2.45 : 3.45);
    const exit = x(4.72);
    const from = x(.48);
    const next = x(1.63);
    const hybrid = x(3.45);
    dcWire([[from, y], [next, y]]);
    if (dc) {
      dcWire([[next, y], [hybrid, y]]);
      dcWire([[busX, y], [busX, 107], [next, 107]]);
      acWire([[hybrid, y], [exit, y]]);
      line([[busX, y - 14], [busX, y + 14]], ink.dc, 3);
      label(t('bp.dcBus'), busX, y - 22, { align: 'center', small: true });
      device(next, 107, t('bp.pv'), t('bp.dcPv'));
      device(next, y, '=/=', 'DC/DC-01');
      device(hybrid, y, '∿', 'PCS-01', t(narrow ? 'bp.sharedShort' : 'bp.shared'));
    } else {
      acWire([[next, y], [exit, y]]);
      if (ac) {
        acWire([[x(.48), 33], [busX, 33], [busX, 158], [next, 158]]);
        line([[busX, y - 14], [busX, y + 14]], ink.equipment, 3);
        label(t('bp.acBus'), busX + 8, y - 23, { small: true });
        port(busX, y, ink.equipment, true);
        device(x(.48), 33, '⊞', t('bp.pv'));
        device(next, 33, '∿', t('bp.pvInverter'));
        device(next, 158, '∿', 'CAB-01', t('bp.internal'));
      }
      device(next, y, '∿', 'PCS-01');
    }
    device(from, y, '+ −', 'BESS-01');
    port(exit, y, ink.equipment);
    label(t(narrow ? 'bp.connectionShort' : 'bp.connection'), x(5) - 3, y + 24, { align: 'right', small: true });
    label('AC', x(5) - 3, y + 39, { align: 'right', small: true, muted: true });
    diagram.setAttribute('aria-label', t('bp.summary.' + mode));
  }

  function render() {
    const width = plan.clientWidth;
    if (!width) return;
    const ink = getPalette();
    drawPlan(width, select.value, ink);
    drawDiagram(diagram.clientWidth, select.value, ink);
  }

  function refresh() {
    applyStatic(root);
    render();
  }

  select.addEventListener('change', render);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
  new MutationObserver(render).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  const resizeObserver = new ResizeObserver(render);
  resizeObserver.observe(plan.parentElement);
  return {
    refresh,
    show() {
      select.value = 'ac';
      refresh();
      heading.focus();
    },
  };
}
