'use strict';

// Serialize edits and the migration of legacy lists across tabs.
let pending = Promise.resolve();
const learnerKey = /^homework:[a-f0-9]{64}$/;
const learnerNamesKey = 'homework:learners';
const selectedLearnerKey = 'homework:selection';

const clean = value => (value ?? '').replace(/\s+/gu, ' ').trim();

function taskKey(task) {
  const attachments = (task.attachments ?? [])
    .map(({ name, url }) => JSON.stringify([clean(name), url ?? '']))
    .sort();
  return JSON.stringify([
    clean(task.subject).toLocaleLowerCase('ru-RU').replaceAll('ё', 'е'),
    task.dueDate,
    clean(task.description),
    attachments
  ]);
}

async function taskFingerprint(task) {
  const content = new TextEncoder().encode(taskKey(task));
  const hash = await crypto.subtle.digest('SHA-256', content);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function taskList(tasks) {
  return {
    tasks: tasks.filter(task => !task.deleted),
    deletedCount: tasks.filter(task => task.deleted).length
  };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const popup = sender.url === chrome.runtime.getURL('popup.html');
  const allowed = popup ? ['learners', 'list', 'mark', 'clear-completed', 'restore-deleted'] : ['list', 'import', 'mark'];
  if (sender.id !== chrome.runtime.id || (!sender.tab && !popup) ||
      !allowed.includes(message?.type) ||
      (message.type !== 'learners' && !learnerKey.test(message.key))) return;

  const { key } = message;
  const operation = pending.catch(() => {}).then(async () => {
    if (message.type === 'learners') {
      const all = await chrome.storage.local.get(null);
      const names = all[learnerNamesKey] ?? {};
      const keys = [...new Set([...Object.keys(names), ...Object.keys(all)])]
        .filter(key => learnerKey.test(key) && !all['legacy-owner:' + key] &&
          (Object.hasOwn(names, key) || Array.isArray(all[key])));
      const learners = keys.map((key, index) => ({
        key, name: names[key] || 'Сохранённый ученик ' + (index + 1), hasName: Boolean(names[key])
      }));
      return { learners, selectedKey: all[selectedLearnerKey] };
    }

    const stored = (await chrome.storage.local.get(key))[key];
    if (message.type === 'list') {
      const metadata = await chrome.storage.local.get([learnerNamesKey, selectedLearnerKey]);
      const changes = {};
      const name = popup ? '' : clean(message.name).slice(0, 140);
      if (name && metadata[learnerNamesKey]?.[key] !== name) {
        changes[learnerNamesKey] = { ...metadata[learnerNamesKey], [key]: name };
      }
      if (metadata[selectedLearnerKey] !== key) changes[selectedLearnerKey] = key;
      if (Object.keys(changes).length) await chrome.storage.local.set(changes);
      const { legacyKey } = message;
      if (popup || stored || !learnerKey.test(legacyKey) || legacyKey === key) return taskList(stored ?? []);
      const claim = `legacy-owner:${legacyKey}`;
      const previous = await chrome.storage.local.get([legacyKey, claim, 'deleted:' + legacyKey]);
      if (!previous[legacyKey]?.length || previous[claim]) return taskList([]);
      await chrome.storage.local.set({
        [key]: previous[legacyKey],
        [claim]: key,
        ['deleted:' + key]: previous['deleted:' + legacyKey] ?? []
      });
      return taskList(previous[legacyKey]);
    }

    const deletedKey = 'deleted:' + key;
    if (message.type === 'clear-completed') {
      const approved = new Set(message.ids ?? []);
      const completed = (stored ?? []).filter(task => task.done && !task.deleted && approved.has(task.id));
      const ids = new Set(completed.map(task => task.id));
      const tasks = (stored ?? []).map(task => ids.has(task.id) ? { ...task, deleted: true } : task);
      const deleted = (await chrome.storage.local.get(deletedKey))[deletedKey] ?? [];
      const fingerprints = await Promise.all(completed.map(taskFingerprint));
      await chrome.storage.local.set({
        [key]: tasks,
        [deletedKey]: [...new Set([...deleted, ...fingerprints])]
      });
      return { ...taskList(tasks), removed: completed.length };
    }
    if (message.type === 'restore-deleted') {
      const tasks = (stored ?? []).map(task => task.deleted ? { ...task, deleted: false } : task);
      await chrome.storage.local.set({ [key]: tasks, [deletedKey]: [] });
      return taskList(tasks);
    }

    const tasks = new Map((stored ?? []).map(task => [task.id, task]));
    if (message.type === 'import') {
      const deleted = new Set((await chrome.storage.local.get(deletedKey))[deletedKey] ?? []);
      for (const task of message.tasks) {
        const previous = tasks.get(task.id);
        if (deleted.size && deleted.has(await taskFingerprint(task))) {
          if (previous && !previous.deleted) tasks.set(task.id, { ...task, done: true, deleted: true });
          continue;
        }
        if (previous?.deleted) {
          const archivedId = 'deleted:' + await taskFingerprint(previous);
          tasks.set(archivedId, { ...previous, id: archivedId });
        }
        tasks.set(task.id, { ...task, done: previous?.deleted ? false : previous?.done ?? false });
      }
      // Recalculate all imported records before comparing their deadlines.
      const unique = new Map();
      for (const task of tasks.values()) {
        if (task.deleted) continue;
        const key = taskKey(task);
        const duplicate = unique.get(key);
        if (duplicate) {
          duplicate.done = duplicate.done || task.done;
          tasks.delete(task.id);
        } else {
          unique.set(key, task);
        }
      }
    } else {
      const task = tasks.get(message.id);
      if (!task || task.deleted) throw new Error('Задание не найдено.');
      tasks.set(task.id, { ...task, done: message.done === true });
    }

    const result = [...tasks.values()];
    await chrome.storage.local.set({ [key]: result });
    return taskList(result);
  });

  pending = operation;
  operation.then(respond, () => respond({ error: 'Не удалось сохранить или открыть список в браузере.' }));
  return true;
});
