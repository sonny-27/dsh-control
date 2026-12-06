// Instrumented takeover test on the user's Chrome: every step is logged to a file
// with its own timeout, so a stall is visible instead of hanging the process.
// Cleans up any group this run or the previous run left behind.
import {appendFileSync, writeFileSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {Browser} from './lib/browser.js';

const LOG = 'C:/dshdk/_diag/takeover.log';
writeFileSync(LOG, '');
const log = (...parts) => appendFileSync(LOG, `[${new Date().toISOString()}] ${parts.join(' ')}\n`);
const step = async (name, run, ms = 20000) => {
  log('START', name);
  const started = Date.now();
  try {
    const value = await Promise.race([run(), new Promise((_, reject) => setTimeout(() => reject(new Error(`STEP_TIMEOUT_${ms}ms`)), ms))]);
    log('OK   ', name, `${Date.now() - started}ms`);
    return value;
  } catch (error) {
    log('FAIL ', name, `${Date.now() - started}ms`, error.code ?? '', String(error.message).split('\n')[0]);
    throw error;
  }
};

const original = chromium.connectOverCDP.bind(chromium);
chromium.connectOverCDP = (endpoint, options) => original(endpoint, {...options, timeout: 120000});

const owner = 'session-live-takeover-test';
const browser = new Browser({preserveBrowserOnExit: false, browserChannel: 'chrome', operationTimeoutMs: 30000});
const signal = new AbortController().signal;
browser.setLabel(owner, '接管测试');
let adoptedTabId;

try {
  const connected = await step('connectUser', () => browser.connectUser(owner, 'auto'), 150000);
  const matching = connected.available.filter(tab => /baidu/i.test(tab.url));
  log('candidates', connected.available.length, '| baidu tabs', matching.length);
  if (!matching.length) throw new Error('NO_BAIDU_TAB');
  log('target', JSON.stringify({title: matching[0].title, url: matching[0].url}));

  const adopted = await step('adopt', () => browser.adopt(owner, matching[0].id));
  adoptedTabId = adopted.tabId;
  log('adopted', adopted.tabId, '| group', adopted.group?.title, '| nativeGroupId', adopted.group?.nativeGroupId);

  const record = browser.sessions.get(owner);
  const page = record.tabs.get(adopted.tabId);
  log('page state', JSON.stringify(await page.evaluate(() => ({visibility: document.visibilityState, hidden: document.hidden, focus: document.hasFocus()}))));

  const first = await step('observe#1', () => browser.observe(owner, adopted.tabId));
  const box = first.elements.find(e => e.tag === 'input' || e.tag === 'textarea' || e.search);
  log('observed', first.url, '| elements', first.elements.length, '| box', JSON.stringify(box && {elementId: box.elementId, tag: box.tag, name: box.name}));
  if (!box) throw new Error('NO_SEARCH_BOX');

  try {
    await step('type', () => browser.execute(owner, 'type', {elementId: box.elementId, text: 'test', replace: true}, first, signal), 25000);
  } catch (error) {
    log('type stalled; bringing the tab to front and retrying once');
    await step('bringToFront', () => page.bringToFront(), 15000);
    log('page state after bringToFront', JSON.stringify(await page.evaluate(() => ({visibility: document.visibilityState, focus: document.hasFocus()}))));
    await step('type#retry', () => browser.execute(owner, 'type', {elementId: box.elementId, text: 'test', replace: true}, first, signal), 25000);
  }

  const second = await step('observe#2', () => browser.observe(owner, adopted.tabId));
  log('after typing | url', second.url, '| text has test:', /test/i.test(second.text));
  await step('key Enter', () => browser.execute(owner, 'key', {key: 'Enter'}, second, signal), 25000);
  await new Promise(r => setTimeout(r, 2500));
  const third = await step('observe#3', () => browser.observe(owner, adopted.tabId));
  log('after Enter | title', third.title, '| url', third.url.slice(0, 140));
} catch (error) {
  log('ABORT', error.code ?? 'ERROR', String(error.message).split('\n')[0]);
} finally {
  try {
    const record = browser.sessions.get(owner);
    if (record) {
      const groups = record.host.groups;
      const worker = record.context.serviceWorkers().find(w => /chrome-extension:\/\//.test(w.url()));
      const listed = await Promise.race([groups.command({op: 'groups'}), new Promise(r => setTimeout(() => r(null), 10000))]);
      if (listed && worker) {
        for (const group of listed.filter(g => /^DSH ·/.test(g.title ?? ''))) {
          const tabs = await worker.evaluate(id => chrome.tabs.query({groupId: id}), group.id);
          if (tabs.length) await worker.evaluate(ids => chrome.tabs.ungroup(ids), tabs.map(t => t.id));
          log('cleaned group', group.id, group.title, '| tabs ungrouped', tabs.length);
        }
      } else log('cleanup skipped: group list unavailable');
    }
    log('released', JSON.stringify(await browser.release(owner)));
  } catch (error) {
    log('cleanup failed', String(error.message).split('\n')[0]);
  }
}
log('DONE');
process.exit(0);
