import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Browser, connectFailure} from '../lib/browser.js';
import {ManagedBrowser} from '../lib/managed-browser.js';
import {NativeGroups} from '../lib/tab-groups.js';

const owner = 'session-1234567890abcdef';

function profile(sessions) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-control-'));
  const shared = join(dir, 'shared-groups');
  mkdirSync(shared, {recursive: true});
  writeFileSync(join(shared, 'dsh-control-sessions.json'), JSON.stringify({
    version: 1,
    endpoint: 'ws://127.0.0.1:1/devtools/browser/x',
    controllerId: 'controller',
    sessions,
  }));
  return dir;
}

const group = {id: 259234370, windowId: 1294737203};

test('a saved group without live tabs is not a group', () => {
  const empty = profile({[owner]: {owner, title: 'DSH · 路', color: 'blue', group, tabs: [], active: null}});
  assert.equal(new ManagedBrowser({browserProfileDir: empty}).saved(owner), null);
  assert.equal(new Browser({preserveBrowserOnExit: true, browserProfileDir: empty}).groupStatus(owner), null);
});

test('a saved group with live tabs still reconnects', () => {
  const live = profile({[owner]: {owner, title: 'DSH · 路', color: 'blue', group, tabs: [{id: 'tab-1', targetId: 'target-1'}], active: 'tab-1'}});
  const saved = new ManagedBrowser({browserProfileDir: live}).saved(owner);
  assert.equal(saved?.tabs.length, 1);
  const status = new Browser({preserveBrowserOnExit: true, browserProfileDir: live}).groupStatus(owner);
  assert.equal(status?.reconnectPending, true);
  assert.equal(status?.tabs, 1);
  assert.equal(status?.nativeGroupId, group.id);
});

test('renaming through a live page reuses assign, so an older worker can do it', async () => {
  const groups = new NativeGroups({}, undefined);
  const assigned = [];
  groups.command = async () => {throw new Error('a worker without the rename operation must not be asked for it');};
  groups.assign = async (page, record, windowId) => {assigned.push({page, windowId, title: record.groupTitle, groupId: record.group.id});record.group = {id: 7, title: record.groupTitle, color: 'blue', windowId: 1, tabId: 3};return record.group;};
  const record = {groupTitle: 'DSH · 摘要标题 · abcdef', color: 'blue', group: {id: 7, windowId: 1, tabId: 3}};
  const page = {isClosed: () => false};
  const result = await groups.rename(record, page);
  assert.deepEqual(assigned, [{page, windowId: undefined, title: 'DSH · 摘要标题 · abcdef', groupId: 7}]);
  assert.equal(result.title, 'DSH · 摘要标题 · abcdef');
  assert.deepEqual(record.group, {id: 7, title: 'DSH · 摘要标题 · abcdef', color: 'blue', windowId: 1, tabId: 3});
});

test('renaming without a live page uses the rename operation', async () => {
  const groups = new NativeGroups({}, undefined);
  const sent = [];
  groups.command = async args => {sent.push(args);return {id: 7, title: args.title, color: 'blue', windowId: 1};};
  const record = {groupTitle: 'DSH · 摘要标题 · abcdef', group: {id: 7, windowId: 1, tabId: 3}};
  const result = await groups.rename(record, {isClosed: () => true});
  assert.deepEqual(sent, [{op: 'rename', groupId: 7, title: 'DSH · 摘要标题 · abcdef'}]);
  assert.equal(result.title, 'DSH · 摘要标题 · abcdef');
  assert.deepEqual(record.group, {id: 7, title: 'DSH · 摘要标题 · abcdef', color: 'blue', windowId: 1, tabId: 3});
});

test('renaming without a native group does nothing', async () => {
  const groups = new NativeGroups({}, undefined);
  groups.command = async () => {throw new Error('the group command must not run');};
  assert.equal(await groups.rename({groupTitle: 'DSH · x', group: undefined}, {isClosed: () => false}), null);
});

test('a connect timeout names the pending Chrome consent prompt', () => {
  const timeout = connectFailure(new Error('browserType.connectOverCDP: Timeout 15000ms exceeded.\nCall log:\n  - <ws connecting> ws://127.0.0.1:9222/devtools/browser/x'));
  assert.equal(timeout.code, 'BROWSER_CONSENT_REQUIRED');
  assert.match(timeout.message, /要允许远程调试吗/);
  const refused = new Error('connect ECONNREFUSED 127.0.0.1:9222');
  assert.equal(connectFailure(refused), refused);
});
