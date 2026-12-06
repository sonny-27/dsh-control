import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isLosslessJson, losslessJson} from '../lib/lossless.js';

// elementInfo runs inside the page, so exercise the real source with DOM fakes.
const source = readFileSync(new URL('../lib/browser.js', import.meta.url), 'utf8');
const definition = source.match(/^function elementInfo\(el\) \{\r?\n[\s\S]*?^\}\r?$/m);
assert.ok(definition, 'elementInfo must stay a single top-level function');
const elementInfo = new Function('window', 'document', `${definition[0]}; return elementInfo;`)(
  {__dshControlDOMWatchV1: {ids: new Map(), sequence: 0}},
  {activeElement: null, getElementById: () => null},
);

function element(overrides = {}) {
  const attributes = {role: 'img', 'aria-label': 'icon', ...(overrides.attributes ?? {})};
  return {
    tagName: overrides.tagName ?? 'svg',
    isContentEditable: overrides.isContentEditable,
    href: overrides.href,
    type: overrides.type,
    checked: overrides.checked,
    readOnly: overrides.readOnly,
    disabled: overrides.disabled,
    labels: overrides.labels,
    parentElement: overrides.parentElement ?? null,
    innerText: overrides.innerText,
    textContent: overrides.textContent,
    value: overrides.value,
    getAttribute: name => (name in attributes ? attributes[name] : null),
    hasAttribute: name => name in attributes,
    closest: () => null,
    ...overrides.extra,
  };
}

test('SVG and MathML observations stay lossless JSON', () => {
  // SVG nodes have no isContentEditable and expose href as SVGAnimatedString.
  const info = elementInfo(element());
  assert.equal(info.editable, false);
  assert.equal(info.editingHost, false);
  assert.equal(info.href, null);
  assert.ok(isLosslessJson(info), 'no undefined or non-plain value may reach DSH');

  const link = elementInfo(element({tagName: 'a', href: {baseVal: 'https://example.com/'}, attributes: {role: 'link'}}));
  assert.equal(link.href, 'https://example.com/');
  assert.ok(isLosslessJson(link));
});

test('HTML controls keep their previous fields', () => {
  const anchor = elementInfo(element({tagName: 'a', isContentEditable: false, href: 'https://example.com/', innerText: 'plain anchor', attributes: {role: null, 'aria-label': null}}));
  assert.equal(anchor.href, 'https://example.com/');
  assert.equal(anchor.name, 'plain anchor');
  assert.equal(anchor.editable, false);
  assert.equal(anchor.editingHost, false);
  assert.equal(anchor.role, null);
  assert.equal(anchor.type, null);

  const field = elementInfo(element({tagName: 'input', isContentEditable: false, type: 'text', value: 'draft', attributes: {role: null, 'aria-label': null, placeholder: 'name'}}));
  assert.equal(field.name, 'name');
  assert.equal(field.password, false);
  assert.ok(isLosslessJson(field));
});

class Animated {
  constructor(baseVal) { this.baseVal = baseVal; }
}

test('losslessJson repairs every value DSH rejects', () => {
  assert.equal(isLosslessJson({editable: undefined}), false);
  assert.equal(isLosslessJson({rect: {x: NaN}}), false);
  assert.equal(isLosslessJson({scale: Infinity}), false);
  assert.equal(isLosslessJson({origin: -0}), false);
  assert.equal(isLosslessJson({href: new Animated('x')}), false);
  assert.equal(isLosslessJson([1, , 3]), false);
  assert.equal(isLosslessJson({nested: {deep: [{value: undefined}]}}), false);

  const cyclic = {name: 'loop'};
  cyclic.self = cyclic;
  assert.equal(isLosslessJson(cyclic), false);

  const repaired = losslessJson({
    editable: undefined,
    editingHost: undefined,
    rect: {x: NaN, y: 12},
    href: new Animated('https://example.com/'),
    holes: [1, , 3],
    when: new Date(0),
    big: 10n,
    fn: () => 'ignored',
    cyclic,
  });
  assert.ok(isLosslessJson(repaired));
  assert.equal(repaired.editable, null);
  assert.equal(repaired.editingHost, null);
  assert.equal(repaired.rect.x, null);
  assert.equal(repaired.rect.y, 12);
  assert.equal(repaired.href, 'https://example.com/');
  assert.deepEqual(repaired.holes, [1, null, 3]);
  assert.equal(repaired.fn, null);
  assert.equal(repaired.cyclic.self, null);
});

test('valid observations pass through unchanged', () => {
  const observation = {kind: 'browser', elements: [{elementId: 'e0', rect: {x: 1, y: 2, width: 3, height: 4}, editable: false}], text: '中文'};
  assert.ok(isLosslessJson(observation));
  assert.deepEqual(losslessJson(observation), observation);
});
