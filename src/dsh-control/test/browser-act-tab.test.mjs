import test from 'node:test';
import assert from 'node:assert/strict';
import {Browser} from '../lib/browser.js';

// A background tab can be acted on while another tab is the session's active
// one. The result must name the tab that received the input, because the caller
// builds postObservation from it.
function fixture() {
  const clicks = [];
  const acted = {name: 'acted', mouse: {click: async (x, y, options) => clicks.push({page: 'acted', x, y, options})}};
  const active = {name: 'active', mouse: {click: async (x, y, options) => clicks.push({page: 'active', x, y, options})}};
  const record = {owner: 'A', active: 'active-tab', tabs: new Map([['acted-tab', acted], ['active-tab', active]]), observations: new Map()};
  const browser = new Browser({preserveBrowserOnExit: false});
  browser.record = () => record;
  browser.validate = async () => ({page: acted, elements: new Map(), expected: new Map()});
  browser.preparePointer = async () => ({x: 12, y: 34});
  browser.show = async () => {};
  browser.pendingPages = async () => {};
  return {browser, clicks, observation: {tabId: 'acted-tab', nativeObservation: 'token'}};
}

test('acting on a background tab reports and observes that tab', async () => {
  const {browser, clicks, observation} = fixture();
  const result = await browser.execute('A', 'click', {elementId: 'e0'}, observation, new AbortController().signal);
  assert.equal(result.performed, true);
  assert.equal(result.tabId, 'acted-tab');
  assert.deepEqual(clicks, [{page: 'acted', x: 12, y: 34, options: {button: 'left', clickCount: 1}}]);
});

test('the active tab id is only a fallback when no observation names a tab', async () => {
  const {browser} = fixture();
  const result = await browser.execute('A', 'click', {elementId: 'e0'}, {}, new AbortController().signal);
  assert.equal(result.tabId, 'active-tab');
});
