// Live takeover test on the user's Chrome: connect, adopt the Baidu tab, search
// "test", confirm the result, then ungroup the tab and release.
import {chromium} from 'playwright-core';
import {Browser} from './lib/browser.js';

// Give the real connectUser path a long window for Chrome's consent prompt.
const original = chromium.connectOverCDP.bind(chromium);
chromium.connectOverCDP = (endpoint, options) => original(endpoint, {...options, timeout: 180000});

const owner = 'session-live-takeover-test';
const browser = new Browser({preserveBrowserOnExit: false, browserChannel: 'chrome', operationTimeoutMs: 30000});
const signal = new AbortController().signal;
browser.setLabel(owner, '接管测试');

try {
  const connected = await browser.connectUser(owner, 'auto');
  const matching = connected.available.filter(tab => /baidu/i.test(tab.url));
  console.log('connected | candidates:', connected.available.length, '| baidu tabs:', matching.length);
  if (!matching.length) { console.log('no Baidu tab found; titles:', connected.available.map(t => t.title).join(' | ')); throw new Error('NO_BAIDU_TAB'); }
  const target = matching[0];
  console.log('target tab:', JSON.stringify({title: target.title, url: target.url}));

  const adopted = await browser.adopt(owner, target.id);
  console.log('adopted | tabId:', adopted.tabId, '| group:', adopted.group?.title, '| nativeGroupId:', adopted.group?.nativeGroupId);

  const first = await browser.observe(owner, adopted.tabId);
  const box = first.elements.find(e => e.tag === 'input' || e.tag === 'textarea' || e.search);
  console.log('observed | url:', first.url, '| elements:', first.elements.length, '| search box:', JSON.stringify(box && {elementId: box.elementId, tag: box.tag, name: box.name}));
  if (!box) throw new Error('NO_SEARCH_BOX');

  const typed = await browser.execute(owner, 'type', {elementId: box.elementId, text: 'test', replace: true}, first, signal);
  console.log('typed | performed:', typed.performed, '| tabId:', typed.tabId);

  const second = await browser.observe(owner, adopted.tabId);
  console.log('after typing | url:', second.url, '| text has "test":', /test/i.test(second.text));

  await browser.execute(owner, 'key', {key: 'Enter'}, second, signal);
  await new Promise(r => setTimeout(r, 2500));
  const third = await browser.observe(owner, adopted.tabId);
  console.log('after Enter | title:', third.title, '| url:', third.url.slice(0, 120));

  // Restore: move the tab back out of the group so the user's window looks normal.
  const record = browser.sessions.get(owner);
  const page = record.tabs.get(adopted.tabId);
  const groups = record.host.groups;
  const targetId = await groups.target(page);
  const tab = await groups.command({op: 'check', targetId});
  const worker = record.context.serviceWorkers().find(w => /chrome-extension:\/\//.test(w.url()));
  await worker.evaluate(id => chrome.tabs.ungroup(id), tab.tabId);
  console.log('tab ungrouped | browser tab id:', tab.tabId);
} catch (error) {
  console.log('FAILED:', error.code ?? 'ERROR', '-', String(error.message).split('\n')[0]);
} finally {
  try { console.log('released:', JSON.stringify(await browser.release(owner))); } catch (error) { console.log('release failed:', error.message); }
}
process.exit(0);
