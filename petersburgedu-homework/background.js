'use strict';

// Serialize edits and the migration of legacy lists across tabs.
let pending = Promise.resolve();
const learnerKey = /^homework:[a-f0-9]{64}$/;

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.tab ||
      !learnerKey.test(message?.key) ||
      !['list', 'import', 'mark'].includes(message.type)) return;

  const { key } = message;
  const operation = pending.catch(() => {}).then(async () => {
    const stored = (await chrome.storage.local.get(key))[key];
    if (message.type === 'list') {
      const { legacyKey } = message;
      if (stored || !learnerKey.test(legacyKey) || legacyKey === key) return stored ?? [];
      const claim = `legacy-owner:${legacyKey}`;
      const previous = await chrome.storage.local.get([legacyKey, claim]);
      if (!previous[legacyKey]?.length || previous[claim]) return [];
      await chrome.storage.local.set({ [key]: previous[legacyKey], [claim]: key });
      return previous[legacyKey];
    }

    const tasks = new Map((stored ?? []).map(task => [task.id, task]));
    if (message.type === 'import') {
      for (const task of message.tasks) {
        const previous = tasks.get(task.id);
        tasks.set(task.id, { ...task, done: previous?.done ?? false });
      }
    } else {
      const task = tasks.get(message.id);
      if (!task) throw new Error('Задание не найдено.');
      tasks.set(task.id, { ...task, done: message.done === true });
    }

    const result = [...tasks.values()];
    await chrome.storage.local.set({ [key]: result });
    return result;
  });

  pending = operation;
  operation.then(tasks => respond({ tasks }), () => respond({ error: 'Не удалось сохранить или открыть список в браузере.' }));
  return true;
});
