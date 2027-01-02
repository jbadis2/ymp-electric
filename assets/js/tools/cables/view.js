import { layingIcon } from './cable-art.js?v=__BUILD__';
import { GAPS, LAYINGS, SOILS } from './calc.js?v=__BUILD__';

const text = (key) => `<span data-i18n="cb.${key}"></span>`;
const field = (name, label, unit, { key = name, mode = 'decimal', extra = '' } = {}) => `
  <label class="field" data-field="${name}"><span class="lbl" data-label="${key}" data-i18n="cb.${label}"></span>${extra}
    <span class="input-unit"><input type="text" inputmode="${mode}" name="${name}" autocomplete="off"><i data-unit="${name}">${unit}</i></span>
    <span class="err" aria-live="polite"></span></label>`;
const seg = (name, values, { label = '', keys = {}, show = '' } = {}) => `
  <div class="cb-pick" data-row="${name}"${show}>${label ? `<span class="lbl" data-i18n="cb.${label}"></span>` : ''}
    <div class="cb-seg" role="group" data-i18n-aria="cb.${label || name}">${values.map((v) => `<button type="button" data-set="${name}" data-value="${v}">${keys[v] ?? text(`${name}.${v}`)}</button>`).join('')}</div></div>`;
const laying = (kind) => `
  <div class="cb-laying" data-layings="${kind}" role="group" data-i18n-aria="cb.laying">${LAYINGS[kind].map((id) => `
    <button type="button" data-set="laying" data-value="${id}">${layingIcon(id)}<span data-i18n="cb.laying.${id}"></span></button>`).join('')}</div>`;

const more = (kind) => `
  <details class="cb-more"><summary data-i18n="cb.more"></summary>
    <div class="row-2">
      ${kind === 'dc' ? '' : field('cosphi', 'cosphi', '')}
      ${field('temp', 'temp.air', '°C')}
      ${field('group', 'group', '', { mode: 'numeric' })}
      ${kind === 'dc' ? '' : field('parallel', 'parallel', '', { mode: 'numeric' })}
    </div>
    ${seg('sun', [1, 0], { label: 'sun', keys: { 1: text('sun.1'), 0: text('sun.0') } })}
    ${seg('gap', GAPS, { label: 'gap', keys: { 0: text('gap.0'), 0.25: '<span data-number="0.25">0.25</span> m', 0.5: '<span data-number="0.5">0.5</span> m' } })}
    ${seg('soil', SOILS, { label: 'soil', keys: Object.fromEntries(SOILS.map((v) => [v, `<span data-number="${v}">${v}</span>`])) })}
    ${kind === 'dc' ? '' : `${seg('device', ['breaker', 'fuse'], { label: 'device' })}${field('rating', 'rating', 'A')}`}
  </details>`;

const cable = (kind) => `
  <fieldset class="group"><legend data-i18n="cb.plan.cable"></legend>
    ${kind === 'dc' ? '' : `<div class="cb-two">${seg('material', ['cu', 'al'], { label: 'material' })}${seg('insulation', ['xlpe', 'pvc'], { label: 'insulation', keys: { xlpe: 'XLPE', pvc: 'PVC' } })}</div>
    ${seg('cores', [4, 5, 1], { label: 'cores' })}`}
    <span class="lbl" data-i18n="cb.laying"></span>
    ${kind === 'both' ? laying('dc') + laying('ac') : laying(kind)}
  </fieldset>`;

const hero = `
  <div class="card cb-hero" data-hero>
    <div class="cb-stage" data-stage><div class="cb-art" data-art role="img" data-i18n-aria="cb.picture"></div><div class="cb-cut" data-cut aria-hidden="true"></div></div>
    <div class="cb-answer">
      <div class="cb-answer-main">
        <p class="eyebrow"><span class="step">2</span> ${text('result')}</p>
        <p class="hero-value"><output data-out="size">—</output><span class="unit" data-out-unit>mm²</span></p>
        <p class="cb-type" data-out="type"></p>
        <p class="cb-why" data-out="why" role="status"></p>
    <p class="cb-left" data-out="hot" hidden></p>
      </div>
      <dl class="metrics">
        <div class="accent"><dt data-i18n="cb.m.drop"></dt><dd><span data-out="percent">—</span><small data-out="volts"></small></dd><i class="cb-bar" data-bar="drop" aria-hidden="true"></i></div>
        <div><dt data-i18n="cb.m.iz"></dt><dd><span data-out="iz">—</span><small data-out="need"></small></dd><i class="cb-bar" data-bar="load" aria-hidden="true"></i></div>
        <div><dt data-i18n="cb.m.loss"></dt><dd><span data-out="loss">—</span><small data-out="lossPercent"></small></dd></div>
        <div><dt data-i18n="cb.m.reach"></dt><dd><span data-out="reach">—</span><small data-out="reachAt"></small></dd></div>
      </dl>
    </div>
  </div>`;

const part = (kind) => `
  <section class="card cb-part" data-part="${kind}">
    <div class="card-head"><h3 data-i18n="cb.plan.${kind}"></h3></div>
    <div class="cb-stage" data-stage><div class="cb-art" data-art role="img" data-i18n-aria="cb.picture"></div><div class="cb-cut" data-cut aria-hidden="true"></div></div>
    <p class="hero-value"><output data-out="size">—</output><span class="unit" data-out-unit>mm²</span></p>
    <p class="cb-type" data-out="type"></p>
    <p class="cb-why" data-out="why" role="status"></p>
    <p class="cb-left" data-out="hot" hidden></p>
    <dl class="table" data-facts>
      <div><dt data-i18n="cb.plan.metres"></dt><dd data-out="metres">—</dd></div>
      <div><dt data-i18n="cb.plan.worst"></dt><dd data-out="worst">—</dd></div>
      <div><dt data-i18n="cb.plan.by"></dt><dd data-out="by">—</dd></div>
      ${kind === 'ac' ? '<div><dt data-out="device"></dt><dd data-out="rating">—</dd></div>' : ''}
      <div><dt data-i18n="cb.plan.group"></dt><dd data-out="group">—</dd></div>
      <div><dt data-i18n="cb.plan.loss"></dt><dd data-out="loss">—</dd></div>
    </dl>
    <div class="cb-sizes" data-sizes></div>
    <p class="cb-left" data-out="left" hidden></p>
  </section>`;

export const markup = `
  <nav class="modes" role="group" data-i18n-aria="cb.modes">
    <button type="button" class="mode" data-mode="one"><svg viewBox="0 0 40 24" aria-hidden="true"><path d="M2 12h13M15 7h10v10H15zM25 9.500h8M25 14.500h8M36 9.500h2M36 14.500h2"/></svg>
      <span><b data-i18n="cb.mode.one"></b><small data-i18n="cb.mode.one.sub"></small></span></button>
    <button type="button" class="mode" data-mode="plan"><svg viewBox="0 0 40 24" aria-hidden="true"><path d="M3 4h14v6H3zM3 14h14v6H3zM17 7h6v10h-6M23 12h8M31 8h6v8h-6z"/></svg>
      <span><b data-i18n="cb.mode.plan"></b><small data-i18n="cb.mode.plan.sub"></small></span></button>
  </nav>

  <form class="grid" data-view="one" novalidate autocomplete="off">
    <section class="card inputs">
      <div class="card-head"><h2><span class="step">1</span> ${text('inputs')}</h2><button type="button" class="link-btn" data-reset data-i18n="cb.reset"></button></div>
      <fieldset class="group">
        ${seg('kind', ['dc', 'ac1', 'ac3'])}
        <div class="row-2">${field('voltage', 'voltage.ac', 'V')}
          ${field('current', 'current.ac', 'A')}${field('power', 'power', 'kW')}${field('isc', 'isc', 'A')}</div>
        ${seg('load', ['current', 'power'], { keys: { current: '<span data-i18n="cb.current.ac"></span>', power: '<span data-i18n="cb.power"></span>' } })}
        <div class="row-2">${field('length', 'length', 'm')}${field('limit', 'limit', '%')}</div>
      </fieldset>
      ${cable('both')}
      ${more('ac')}
    </section>
    <section class="results">
      ${hero}
      <section class="card"><div class="card-head"><h3 data-i18n="cb.sizes"></h3><button type="button" class="link-btn" data-auto data-i18n="cb.auto" hidden></button></div>
        <div class="cb-sizes" data-sizes></div></section>
      <section class="card cb-how"><div class="card-head"><h3 data-i18n="cb.how"></h3><span class="badge" data-out="basis"></span></div>
        <dl class="table" data-how></dl><p class="cb-scope" data-i18n="cb.scope"></p></section>
    </section>
  </form>

  <form class="grid" data-view="plan" novalidate autocomplete="off" hidden>
    <section class="card inputs">
      <div class="card-head"><h2><span class="step">1</span> ${text('plan.title')}</h2><button type="button" class="link-btn" data-refresh data-i18n="cb.plan.refresh"></button></div>
      <div class="cb-plan" data-plan><b data-out="name"></b><span data-out="counts"></span><em data-out="changed" hidden></em></div>
      <div data-scope="dc"><p class="cb-side" data-i18n="cb.plan.dc"></p>
        <div class="cb-from" data-from hidden><button type="button" class="link-btn" data-sizing data-i18n="cb.plan.sizing"></button></div>
        <div class="cb-three">${field('vmp', 'plan.vmp', 'V')}${field('current', 'current.dc', 'A')}${field('isc', 'isc', 'A')}</div>
        ${field('limit', 'limit', '%')}
        ${cable('dc')}${more('dc')}</div>
      <div data-scope="ac"><p class="cb-side" data-i18n="cb.plan.ac"></p>
        <div class="row-2">${field('voltage', 'voltage.ac', 'V')}${field('limit', 'limit', '%')}</div>
        <div data-amps></div>
        ${cable('ac')}${more('ac')}</div>
    </section>
    <section class="results">
      <div class="cb-parts">${part('dc')}${part('ac')}</div>
      <section class="card cb-list"><div class="card-head"><h3 data-i18n="cb.plan.list"></h3>
        <div class="cb-tools"><div class="cb-seg" role="group" data-i18n-aria="cb.plan.list"><button type="button" data-tab="dc">DC</button><button type="button" data-tab="ac">AC</button></div>
        <button type="button" class="btn" data-excel><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.500 10.500L12 15l4.500-4.500M5 20h14"/></svg><span data-i18n="cb.excel"></span></button></div></div>
        <div class="cb-scroll"><table><thead><tr>${['cable', 'length', 'amps', 'volts', 'drop', 'ok'].map((key) => `<th data-i18n="cb.plan.${key}"></th>`).join('')}</tr></thead><tbody data-rows></tbody></table></div>
        <p class="cb-scope" data-i18n="cb.scope"></p></section>
    </section>
  </form>

  <section class="card cb-empty" data-view="empty" hidden><p data-out="empty"></p><button type="button" class="btn" data-open data-i18n="cb.plan.open"></button></section>`;
