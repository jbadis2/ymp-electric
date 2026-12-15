import { numberFormat, t } from '../../i18n.js?v=__BUILD__';
import { drawingBBox } from '../sld/geom.js?v=__BUILD__';
import { renderDrawing } from '../sld/render.js?v=__BUILD__';
import { cablePoints, lengthOf, voltageCheck } from './model.js?v=__BUILD__';

const SYMBOL = {
  cabinet: { type: 'inverter_bi', column: 0, ports: { ac: 'ac' } },
  cabinetDc: { type: 'battery', column: 0, ports: { dc: 'a' } },
  container: { type: 'battery', column: 0, ports: { dc: 'a' } },
  containerAc: { type: 'inverter_bi', column: 0, ports: { ac: 'ac' } },
  dcdc: { type: 'dcdc', column: 1, ports: { in: 'b', out: 'a' } },
  dc: { type: 'terminal', column: 2, ports: { dc: 'a' } },
  pcs: { type: 'inverter_bi', column: 3, ports: { ac: 'ac', dc: 'dc' } },
  ac: { type: 'terminal', column: 4, ports: { ac: 'b' } },
};

export function schematic(project) {
  const columns = [...new Set(project.equipment.map((item) => SYMBOL[item.type].column))].sort((a, b) => a - b);
  const rows = new Map();
  const terminals = new Map();
  const elements = project.equipment.map((item) => {
    const symbol = SYMBOL[item.type];
    const row = rows.get(symbol.column) ?? 0;
    rows.set(symbol.column, row + 1);
    terminals.set(item.id, symbol.ports);
    return { type: symbol.type, id: item.id, tag: item.id, x: columns.indexOf(symbol.column) * 55, y: row * 40, rot: 90 };
  });
  const wires = project.routes.map((route) => {
    const terminal = ({ equipment, key }) => ({ el: equipment, port: terminals.get(equipment)[key] });
    return { id: route.id, kind: route.kind, a: terminal(route.from), b: terminal(route.to), label: route.id };
  });
  return { elements, wires };
}

export function renderSingleLine(parent, project) {
  const note = document.createElement('p');
  note.textContent = t(project.routes.length ? 'be.sldNote' : 'be.noLines');
  parent.replaceChildren(note);
  if (!project.equipment.length) return;

  const drawing = schematic(project);
  const [x0, y0, x1, y1] = drawingBBox(drawing);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const width = x1 - x0 + 20, height = y1 - y0 + 20;
  svg.setAttribute('viewBox', [x0 - 10, y0 - 10, width, height].join(' '));
  svg.setAttribute('width', String(width * 3.5));
  svg.setAttribute('height', String(height * 3.5));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('be.sld'));
  svg.innerHTML = renderDrawing(drawing, { ui: false, cad: false }).svg;
  parent.append(svg);

  if (!project.routes.length) return;
  const list = document.createElement('ul');
  list.className = 'be-circuit-list';
  const format = numberFormat(0, 3);
  for (const route of project.routes) {
    const row = document.createElement('li');
    const from = route.from.equipment + ' / ' + route.from.key.toUpperCase();
    const to = route.to.equipment + ' / ' + route.to.key.toUpperCase();
    row.textContent = route.id + ' · ' + from + ' → ' + to + ' · ' + format.format(lengthOf(cablePoints(project, route))) + ' m';
    const voltage = voltageCheck(project, route);
    if (voltage) {
      const status = document.createElement('span');
      status.className = 'be-voltage';
      status.dataset.state = voltage;
      status.textContent = t('be.voltage.' + voltage);
      row.append(status);
    }
    list.append(row);
  }
  parent.append(list);
}
