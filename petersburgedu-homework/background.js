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

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const popup = sender.url === chrome.runtime.getURL('popup.html');
  const allowed = popup ? ['learners', 'list', 'mark'] : ['list', 'import', 'mark'];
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
        key, name: names[key] || 'Сохранённый ученик ' + (index + 1)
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
      if (popup || stored || !learnerKey.test(legacyKey) || legacyKey === key) return { tasks: stored ?? [] };
      const claim = `legacy-owner:${legacyKey}`;
      const previous = await chrome.storage.local.get([legacyKey, claim]);
      if (!previous[legacyKey]?.length || previous[claim]) return { tasks: [] };
      await chrome.storage.local.set({ [key]: previous[legacyKey], [claim]: key });
      return { tasks: previous[legacyKey] };
    }

    const tasks = new Map((stored ?? []).map(task => [task.id, task]));
    if (message.type === 'import') {
      for (const task of message.tasks) {
        const previous = tasks.get(task.id);
        tasks.set(task.id, { ...task, done: previous?.done ?? false });
      }
      // Recalculate all imported records before comparing their deadlines.
      const unique = new Map();
      for (const task of tasks.values()) {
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
      if (!task) throw new Error('Задание не найдено.');
      tasks.set(task.id, { ...task, done: message.done === true });
    }

    const result = [...tasks.values()];
    await chrome.storage.local.set({ [key]: result });
    return { tasks: result };
  });

  pending = operation;
  operation.then(respond, () => respond({ error: 'Не удалось сохранить или открыть список в браузере.' }));
  return true;
});
