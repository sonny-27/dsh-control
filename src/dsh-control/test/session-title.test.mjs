import test from 'node:test';
import assert from 'node:assert/strict';
import {Browser} from '../lib/browser.js';
import {sessionTitle} from '../lib/session-title.js';

const owner = 'session-1234567890abcdef';
const suffix = owner.slice(-6);

test('the folded session/title event is the title source', () => {
  const ctx = {get: name => name === 'sessionTitle' ? {get: () => ({title: '  摘要标题  ', messageSeqs: [], source: {kind: 'fallback'}})} : undefined};
  assert.equal(sessionTitle(ctx, {id: owner}), '摘要标题');
});

test('older session fields are the fallback, and a missing title is empty', () => {
  const none = {get: () => undefined};
  assert.equal(sessionTitle(none, {title: '旧字段'}), '旧字段');
  assert.equal(sessionTitle(none, {meta: {title: '元数据标题'}}), '元数据标题');
  assert.equal(sessionTitle(none, {title: '   '}), '');
  assert.equal(sessionTitle(none, {}), '');
  assert.equal(sessionTitle(none, null), '');
  assert.equal(sessionTitle({get: () => ({get: () => {throw new Error('no log');}})}, {title: '回退'}), '回退');
});

function record(group, page) {
  const renamed = [];
  const value = {owner, groupTitle: `DSH · ${suffix}`, group, tabs: new Map(page ? [['tab-1', page]] : []), host: {groups: {rename: async (r, used) => {renamed.push({title: r.groupTitle, page: used});return {id: 7, title: r.groupTitle, color: 'blue', windowId: 1};}}}};
  return {value, renamed};
}

test('a title that arrives after the group was created renames the native group', async () => {
  const browser = new Browser({preserveBrowserOnExit: false});
  const page = {isClosed: () => false};
  const {value, renamed} = record({id: 7, windowId: 1, tabId: 3}, page);
  browser.sessions.set(owner, value);
  browser.setLabel(owner, '  摘要标题  ');
  assert.equal(value.groupTitle, `DSH · 摘要标题 · ${suffix}`);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(renamed, [{title: `DSH · 摘要标题 · ${suffix}`, page}]);
});

test('an unchanged label does not rename again, and a record without a group only updates the title', async () => {
  const browser = new Browser({preserveBrowserOnExit: false});
  const withGroup = record({id: 7, windowId: 1}, {isClosed: () => false});
  browser.sessions.set(owner, withGroup.value);
  browser.setLabel(owner, '摘要标题');
  browser.setLabel(owner, '摘要标题');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(withGroup.renamed.length, 1);

  const withoutGroup = record(undefined, {isClosed: () => false});
  browser.sessions.set(owner, withoutGroup.value);
  browser.setLabel(owner, '另一个标题');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(withoutGroup.value.groupTitle, `DSH · 另一个标题 · ${suffix}`);
  assert.deepEqual(withoutGroup.renamed, []);
});
