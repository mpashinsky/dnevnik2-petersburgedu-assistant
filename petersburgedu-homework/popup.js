'use strict';

(() => {
  const learner = document.getElementById('learner');
  const learnerName = document.getElementById('learner-name');
  const learnerHint = document.getElementById('learner-hint');
  const learnerPicker = document.getElementById('learner-picker');
  const list = document.getElementById('tasks');
  const empty = document.getElementById('empty');
  const status = document.getElementById('status');
  const copy = document.getElementById('copy');
  const clearCompleted = document.getElementById('clear-completed');
  const restoreDeleted = document.getElementById('restore-deleted');
  const deleteDialog = document.getElementById('delete-dialog');
  const roundingForm = document.getElementById('rounding-form');
  const roundingFields = document.getElementById('rounding-fields');
  const roundingInput = document.getElementById('rounding-threshold');
  const roundingStatus = document.getElementById('rounding-status');
  const filters = [...document.querySelectorAll('[data-filter]')];
  let selectedKey = '';
  let tasks = [];
  let deletedCount = 0;
  let deletionTarget = null;
  let filter = 'todo';
  let loading = true;
  let saving = false;
  let generation = 0;

  async function request(type, data = {}) {
    const response = await chrome.runtime.sendMessage({ type, ...data });
    if (!response || response.error) {
      throw new Error(response?.error || 'Не удалось открыть список. Откройте окно расширения ещё раз.');
    }
    return response;
  }

  function announce(message, error = false, target = status) {
    target.textContent = message;
    target.hidden = !message;
    target.classList.toggle('error', error);
  }

  function visibleTasks() {
    return tasks.filter(task => filter === 'all' || task.done === (filter === 'done'))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.subject.localeCompare(b.subject, 'ru'));
  }

  function dateLabel(date) {
    return 'К ' + date.split('-').reverse().join('.');
  }

  function attachmentUrl(attachment) {
    try {
      const url = new URL(attachment.url);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch {
      return '';
    }
  }

  function taskElement(task, index) {
    const item = document.createElement('li');
    item.className = 'task';
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = task.done;
    input.disabled = loading || saving;
    input.addEventListener('change', () => mark(task, index, input.checked));
    const heading = document.createElement('span');
    heading.className = 'task-head';
    const subject = document.createElement('span');
    subject.className = 'subject';
    subject.textContent = task.subject;
    const date = document.createElement('time');
    date.dateTime = task.dueDate;
    date.textContent = dateLabel(task.dueDate);
    heading.append(subject, date);
    label.append(input, heading);
    item.append(label);
    if (task.description) {
      const description = document.createElement('p');
      description.className = 'description';
      description.textContent = task.description;
      item.append(description);
    }
    if (task.attachments?.length) {
      const files = document.createElement('ul');
      files.className = 'files';
      for (const attachment of task.attachments) {
        const file = document.createElement('li');
        const url = attachmentUrl(attachment);
        if (url) {
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = attachment.name;
          file.append(link);
        } else {
          file.textContent = attachment.name;
        }
        files.append(file);
      }
      item.append(files);
    }
    return item;
  }

  function render(focusIndex = null) {
    const completed = tasks.filter(task => task.done).length;
    const counts = { todo: tasks.length - completed, done: completed, all: tasks.length };
    const titles = { todo: 'К выполнению', done: 'Сделано', all: 'Все' };
    for (const button of filters) {
      button.textContent = titles[button.dataset.filter] + ' · ' + counts[button.dataset.filter];
      button.setAttribute('aria-pressed', String(filter === button.dataset.filter));
    }
    const visible = visibleTasks();
    list.replaceChildren(...visible.map(taskElement));
    list.setAttribute('aria-busy', String(loading));
    learner.disabled = loading || saving || !learner.options.length;
    copy.disabled = loading || saving || !visible.length;
    clearCompleted.disabled = loading || saving || !completed;
    clearCompleted.textContent = 'Удалить выполненные · ' + completed;
    restoreDeleted.hidden = deletedCount === 0;
    restoreDeleted.disabled = loading || saving;
    empty.hidden = visible.length > 0;
    if (loading) empty.textContent = 'Открываю сохранённый список…';
    else if (!tasks.length) empty.textContent = 'Заданий пока нет. Откройте дневник и нажмите «Обновить неделю».';
    else empty.textContent = filter === 'done' ? 'Выполненных заданий пока нет.' : 'Нет заданий к выполнению.';
    if (focusIndex !== null) {
      const inputs = list.querySelectorAll('input');
      (inputs[Math.min(focusIndex, inputs.length - 1)] || filters.find(button => button.dataset.filter === filter)).focus();
    }
  }

  async function load(preferredKey = selectedKey) {
    const current = ++generation;
    loading = true;
    render();
    try {
      const response = await request('learners');
      if (current !== generation) return;
      const profiles = response.learners;
      const next = profiles.find(profile => profile.key === preferredKey) ||
        profiles.find(profile => profile.key === response.selectedKey) || profiles[0];
      learner.replaceChildren(...profiles.map(profile => new Option(profile.name, profile.key)));
      selectedKey = next?.key || '';
      learner.value = selectedKey;
      learnerName.textContent = next?.name || '';
      learnerName.hidden = !next;
      learnerHint.hidden = !next || next.hasName;
      learnerPicker.hidden = profiles.length < 2;
      tasks = [];
      deletedCount = 0;
      render();
      if (selectedKey) {
        const saved = await request('list', { key: selectedKey });
        if (current !== generation) return;
        tasks = saved.tasks;
        deletedCount = saved.deletedCount ?? 0;
      }
    } catch (error) {
      if (current !== generation) return;
      tasks = [];
      announce(error.message, true);
    } finally {
      if (current === generation) {
        loading = false;
        render();
      }
    }
  }

  async function mark(task, index, done) {
    const owner = selectedKey;
    saving = true;
    announce('');
    render();
    try {
      await request('mark', { key: owner, id: task.id, done });
      await load(owner);
    } catch (error) {
      announce(error.message, true);
    } finally {
      saving = false;
      render(index);
    }
  }

  function copyText() {
    const lines = [];
    let date = '';
    for (const task of visibleTasks()) {
      if (date !== task.dueDate) {
        if (lines.length) lines.push('');
        lines.push(dateLabel(task.dueDate));
        date = task.dueDate;
      }
      const description = (task.description || '').replace(/\r\n?/g, '\n').split('\n');
      let firstLine = task.subject + (task.done ? ' (сделано)' : '');
      if (description[0]) firstLine += ' — ' + description[0];
      lines.push(firstLine, ...description.slice(1).map(line => '  ' + line));
      for (const attachment of task.attachments ?? []) {
        const url = attachmentUrl(attachment);
        lines.push('  ' + attachment.name + (url ? ' — ' + url : ''));
      }
    }
    return lines.join('\n');
  }

  function showRoundingThreshold(threshold) {
    roundingInput.value = threshold.toFixed(2).replace('.', ',');
  }

  async function loadRoundingThreshold() {
    let threshold = gradeRounding.defaultThreshold;
    try {
      const saved = (await chrome.storage.local.get(gradeRounding.key))[gradeRounding.key];
      if (gradeRounding.validThreshold(saved)) threshold = saved;
    } catch {
      announce('Не удалось прочитать настройку округления.', true, roundingStatus);
    }
    showRoundingThreshold(threshold);
    roundingFields.disabled = false;
  }

  roundingInput.addEventListener('input', () => {
    roundingInput.removeAttribute('aria-invalid');
    announce('', false, roundingStatus);
  });
  roundingForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (roundingFields.disabled) return;
    const text = roundingInput.value.trim();
    const threshold = Number(text.replace(',', '.'));
    if (!/^(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/.test(text) || !gradeRounding.validThreshold(threshold)) {
      roundingInput.setAttribute('aria-invalid', 'true');
      announce('Введите число от 0 до 1 с точностью до двух знаков после запятой.', true, roundingStatus);
      roundingInput.focus();
      return;
    }
    roundingInput.removeAttribute('aria-invalid');
    roundingFields.disabled = true;
    announce('', false, roundingStatus);
    try {
      await chrome.storage.local.set({ [gradeRounding.key]: threshold });
      showRoundingThreshold(threshold);
      announce('Порог сохранён.', false, roundingStatus);
    } catch {
      announce('Не удалось сохранить порог. Повторите попытку.', true, roundingStatus);
    } finally {
      roundingFields.disabled = false;
    }
  });

  learner.addEventListener('change', () => {
    announce('');
    load(learner.value);
  });
  for (const button of filters) {
    button.addEventListener('click', () => {
      filter = button.dataset.filter;
      announce('');
      render();
    });
  }
  clearCompleted.addEventListener('click', () => {
    deletionTarget = { key: selectedKey, ids: tasks.filter(task => task.done).map(task => task.id) };
    document.getElementById('delete-summary').textContent =
      learnerName.textContent + '. Заданий к удалению: ' + deletionTarget.ids.length + '.';
    deleteDialog.returnValue = '';
    deleteDialog.showModal();
  });
  deleteDialog.addEventListener('close', async () => {
    const target = deletionTarget;
    deletionTarget = null;
    if (deleteDialog.returnValue !== 'delete' || !target) return;
    saving = true;
    announce('');
    render();
    try {
      const response = await request('clear-completed', target);
      await load();
      if (target.key === selectedKey) announce('Удалено выполненных заданий: ' + response.removed);
    } catch (error) {
      announce(error.message, true);
    } finally {
      saving = false;
      render();
    }
  });
  restoreDeleted.addEventListener('click', async () => {
    const owner = selectedKey;
    saving = true;
    announce('');
    render();
    try {
      await request('restore-deleted', { key: owner });
      filter = 'done';
      await load();
      if (owner === selectedKey) announce('Задания восстановлены в «Сделано».');
    } catch (error) {
      announce(error.message, true);
    } finally {
      saving = false;
      render();
    }
  });
  copy.addEventListener('click', async () => {
    const owner = selectedKey;
    try {
      await navigator.clipboard.writeText(copyText());
      if (owner === selectedKey) announce('Скопировано');
    } catch {
      if (owner === selectedKey) announce('Не удалось скопировать список. Повторите нажатие «Скопировать список».', true);
    }
  });
  const syncStorage = (changes, area) => {
    if (area === 'local' && Object.keys(changes).some(key =>
      key === 'homework:learners' || /^homework:[a-f0-9]{64}$/.test(key) || key.startsWith('legacy-owner:'))) load();
  };
  chrome.storage.onChanged.addListener(syncStorage);
  window.addEventListener('pagehide', () => chrome.storage.onChanged.removeListener(syncStorage));
  load();
  loadRoundingThreshold();
})();
