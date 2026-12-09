'use strict';

(() => {
  const theme = `
    :host { all: initial; color-scheme: light; }
    *, *::before, *::after { box-sizing: border-box; }
    .surface {
      position: fixed; z-index: 2147483647; right: 18px; bottom: 18px;
      display: grid; justify-items: end; gap: 10px;
      color: #19313a; font: 14px/1.45 system-ui, sans-serif;
    }
    [hidden] { display: none !important; }
    button { font: inherit; cursor: pointer; }
    button:disabled { cursor: wait; opacity: .65; }
    button:focus-visible, input:focus-visible, a:focus-visible { outline: 2px solid #146a5c; outline-offset: 3px; }
    .launch, .refresh { background: #12584e; color: #fff; border: 1px solid #12584e; border-radius: 8px; font-weight: 650; }
    .launch { padding: 10px 16px; min-height: 44px; box-shadow: 0 3px 13px #223e4630; }
    .launch:hover:not(:disabled), .refresh:hover:not(:disabled) { background: #0e453e; }
    .panel {
      width: min(420px, calc(100vw - 36px)); max-height: min(600px, calc(100vh - 86px));
      display: flex; flex-direction: column; background: #fff; border: 1px solid #c9d9d4;
      border-radius: 13px; box-shadow: 0 10px 34px #183b4433; overflow: hidden;
    }
    .head { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 13px 14px 8px 16px; }
    h2 { margin: 0; font-size: 18px; line-height: 1.25; }
    .close { display: grid; place-items: center; width: 32px; height: 32px; padding: 0 0 3px; border: 0; border-radius: 6px; background: transparent; color: #36535b; font-size: 24px; }
    .close:hover { background: #e9f3ef; }
    .tools { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 7px; padding: 0 16px 10px; }
    .learner { max-width: 100%; color: #4e656b; overflow-wrap: anywhere; font-size: 13px; }
    .refresh { padding: 6px 10px; font-size: 13px; }
    .filters { display: flex; gap: 6px; background: #f1f7f4; padding: 6px; margin: 0 16px; border-radius: 8px; }
    .filter { flex: 1; padding: 6px 4px; border: 1px solid transparent; border-radius: 5px; background: none; color: #314d55; white-space: nowrap; }
    .filter[aria-pressed="true"] { border-color: #bfd5cd; background: #fff; color: #12584e; font-weight: 650; }
    .status { margin: 0; padding: 7px 16px 1px; color: #4e656b; font-size: 12px; }
    .status.error { color: #963c22; }
    .list { margin: 5px 0 0; padding: 0 16px; overflow-y: auto; min-height: 0; overscroll-behavior: contain; list-style: none; }
    .task { padding: 11px 0 12px; border-bottom: 1px solid #e4ece9; }
    .task:last-child { border: 0; }
    .task label { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; }
    .task input { width: 17px; height: 17px; margin: 2px 0 0; accent-color: #12584e; flex: 0 0 auto; }
    .task-head { display: flex; justify-content: space-between; align-items: baseline; gap: 4px 10px; flex-wrap: wrap; flex: 1; min-width: 0; }
    .subject { font-weight: 700; overflow-wrap: anywhere; }
    time { color: #53676b; white-space: nowrap; font-size: 12px; }
    .description { margin: 4px 0 0 25px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .files { margin: 4px 0 0 25px; padding: 0 0 0 15px; color: #52666b; font-size: 12px; overflow-wrap: anywhere; }
    .files a { color: #12584e; }
    .empty { margin: 0; padding: 16px; color: #52666b; }
  `;

  function createPanel() {
    const host = document.createElement('div');
    host.id = 'petersburgedu-homework-checklist';
    const shadow = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(theme);
    shadow.adoptedStyleSheets = [sheet];
    shadow.innerHTML = `
      <div class="surface">
        <section class="panel" id="homework-panel" aria-labelledby="homework-title" hidden>
          <div class="head">
            <h2 id="homework-title">Домашние задания</h2>
            <button class="close" type="button" aria-label="Закрыть список">×</button>
          </div>
          <div class="tools">
            <span class="learner" hidden></span>
            <button class="refresh" type="button">Обновить неделю</button>
          </div>
          <div class="filters" role="group" aria-label="Статус заданий">
            <button class="filter todo" type="button" aria-pressed="true">К выполнению</button>
            <button class="filter done" type="button" aria-pressed="false">Сделано</button>
          </div>
          <p class="status" role="status" hidden></p>
          <ul class="list" aria-label="Список заданий"></ul>
          <p class="empty" hidden></p>
        </section>
        <button class="launch" type="button" aria-expanded="false" aria-controls="homework-panel">Домашние задания</button>
      </div>`;

    const panel = shadow.querySelector('.panel');
    const launch = shadow.querySelector('.launch');
    const close = shadow.querySelector('.close');
    const refresh = shadow.querySelector('.refresh');
    const todo = shadow.querySelector('.todo');
    const done = shadow.querySelector('.done');
    const learnerLabel = shadow.querySelector('.learner');
    const status = shadow.querySelector('.status');
    const list = shadow.querySelector('.list');
    const empty = shadow.querySelector('.empty');

    let scope = null;
    let tasks = [];
    let showDone = false;
    let importing = false;

    async function request(type, key, data = {}) {
      const response = await chrome.runtime.sendMessage({ type, key, ...data });
      if (response?.tasks) return response.tasks;
      throw new Error(response?.error || 'Не удалось открыть список. Перезагрузите страницу дневника.');
    }

    function announce(message, error = false) {
      status.textContent = message;
      status.hidden = !message;
      status.classList.toggle('error', error);
    }

    function render(focusIndex = null) {
      const completed = tasks.filter(task => task.done).length;
      todo.textContent = `К выполнению · ${tasks.length - completed}`;
      done.textContent = `Сделано · ${completed}`;
      todo.setAttribute('aria-pressed', String(!showDone));
      done.setAttribute('aria-pressed', String(showDone));
      const filtered = tasks.filter(task => task.done === showDone).sort((a, b) =>
        a.dueDate.localeCompare(b.dueDate) || a.subject.localeCompare(b.subject, 'ru'));
      list.replaceChildren(...filtered.map((task, index) => taskElement(task, index)));
      empty.hidden = filtered.length > 0 || importing || !scope?.key;
      empty.textContent = showDone ? 'Выполненных заданий пока нет.' : 'Нет заданий к выполнению. Чтобы загрузить задания, нажмите «Обновить неделю».';
      if (focusIndex !== null) {
        (list.querySelectorAll('input')[Math.min(focusIndex, filtered.length - 1)] ?? (showDone ? done : todo)).focus();
      }
    }

    async function mark(input, task, index) {
      const owner = scope;
      if (syncLearner() !== owner) return;
      input.disabled = true;
      try {
        const updated = await request('mark', owner.key, { id: task.id, done: input.checked });
        if (owner !== scope || panel.hidden) return;
        tasks = updated;
        render(index);
      } catch (error) {
        input.checked = task.done;
        if (owner === scope) announce(error.message, true);
      } finally {
        input.disabled = false;
      }
    }

    function taskElement(task, index) {
      const item = document.createElement('li');
      item.className = 'task';
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = task.done;
      input.addEventListener('change', () => mark(input, task, index));
      const heading = document.createElement('span');
      heading.className = 'task-head';
      const subject = document.createElement('span');
      subject.className = 'subject';
      subject.textContent = task.subject;
      const date = document.createElement('time');
      date.dateTime = task.dueDate;
      date.textContent = `К ${task.dueDate.split('-').reverse().join('.')}`;
      heading.append(subject, date);
      label.append(input, heading);
      item.append(label);
      if (task.description) {
        const description = document.createElement('p');
        description.className = 'description';
        description.textContent = task.description;
        item.append(description);
      }
      if (task.attachments.length) {
        const files = document.createElement('ul');
        files.className = 'files';
        for (const attachment of task.attachments) {
          const file = document.createElement('li');
          if (attachment.url.startsWith('https://')) {
            const link = document.createElement('a');
            link.href = attachment.url;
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

    async function keyFor(identity) {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
      return `homework:${Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')}`;
    }

    async function loadSaved(owner, legacyName, name) {
      try {
        const key = await keyFor(owner.identity);
        const legacyKey = legacyName && legacyName !== owner.identity ? await keyFor(legacyName) : undefined;
        if (owner !== scope) return;
        const saved = await request('list', key, { legacyKey, name });
        if (owner !== scope) return;
        owner.key = key;
        tasks = saved;
        if (!importing) announce(owner.notice);
        render();
      } catch (error) {
        owner.failed = true;
        if (owner === scope) announce(error.message, true);
      }
    }

    function syncLearner(retry = false) {
      const learner = homeworkDiary.learner();
      learnerLabel.textContent = learner?.name ?? '';
      learnerLabel.hidden = !learner;
      if (scope?.identity === learner?.identity && scope?.name === learner?.name && !(retry && scope?.failed)) return scope;

      scope = learner ? {
        identity: learner.identity,
        name: learner.name,
        key: null,
        notice: importing ? 'Ученик изменился. Можно обновить неделю.' : ''
      } : null;
      tasks = [];
      showDone = false;
      refresh.disabled = !scope || importing;
      announce(scope ? 'Открываю сохранённый список…' : 'Выберите ученика в дневнике.');
      render();
      if (scope) scope.ready = loadSaved(scope, learner.legacyName, learner.name);
      return scope;
    }

    async function importWeek() {
      if (importing) return;
      const owner = syncLearner(true);
      if (!owner) {
        refresh.disabled = true;
        announce('Выберите ученика в дневнике.');
        return;
      }
      importing = true;
      refresh.disabled = true;
      try {
        await owner.ready;
        if (!owner.key || syncLearner() !== owner) return;
        announce('Читаю расписание…');
        const grid = homeworkDiary.schedule();
        if (!grid) {
          throw new Error('Не найдены карточки уроков. Откройте неделю с расписанием и повторите обновление.');
        }
        if (grid.closest('[aria-busy="true"]')) {
          throw new Error('Дневник сообщает, что расписание ещё загружается. Дождитесь окончания загрузки и повторите обновление.');
        }
        const { columns, lessons, unmatched } = homeworkDiary.snapshot(grid);
        if (!columns.length || !lessons.length) {
          throw new Error('Не удалось распознать расписание. Дождитесь его загрузки и обновите неделю.');
        }
        const withHomework = lessons.filter(lesson => lesson.button);
        const imports = [];
        let skipped = unmatched;
        let failure = '';
        const stillSameWeek = () => grid.isConnected && columns.every(({ date, element }) =>
          element.isConnected && homeworkDiary.dateFromHeader(element) === date);
        for (const [index, lesson] of withHomework.entries()) {
          if (syncLearner() !== owner || !stillSameWeek()) break;
          if (!lesson.date || !lesson.button.isConnected) {
            skipped++;
            continue;
          }
          announce(`Читаю задания · ${index + 1} из ${withHomework.length}`);
          try {
            const detail = await homeworkDiary.readHomework(lesson.button);
            if (detail) imports.push({ id: lesson.id, subject: lesson.subject, dueDate: homeworkDiary.dueDate(lesson, lessons), ...detail });
            else skipped++;
          } catch (error) {
            failure = error.message;
            skipped += withHomework.length - index;
            break;
          }
        }
        if (syncLearner() !== owner) return;
        if (!stillSameWeek()) {
          throw new Error('Расписание изменилось во время чтения. Нажмите «Обновить неделю».');
        }
        if (imports.length) {
          const updated = await request('import', owner.key, { tasks: imports });
          if (owner !== scope) return;
          tasks = updated;
        }
        if (skipped) {
          announce(`Считано заданий: ${imports.length}. Пропущено: ${skipped}. ${failure || 'Можно повторить загрузку.'}`, true);
        } else {
          announce(imports.length ? `Считано заданий за неделю: ${imports.length}.` : 'В этой неделе нет домашних заданий.');
        }
      } catch (error) {
        if (owner === scope) announce(error.message, true);
      } finally {
        importing = false;
        refresh.disabled = !scope;
        if (scope?.key && scope !== owner) announce(scope.notice);
        render();
      }
    }

    function setOpen(open) {
      panel.hidden = !open;
      launch.setAttribute('aria-expanded', String(open));
      if (open) {
        close.focus();
        // Opening the panel only loads the learner's saved local list.
        // Reading the diary requires an explicit click on Refresh.
        if (!syncLearner(true)) {
          refresh.disabled = true;
          announce('Выберите ученика в дневнике.');
          render();
        }
      } else {
        launch.focus();
      }
    }

    launch.addEventListener('click', () => setOpen(panel.hidden));
    close.addEventListener('click', () => setOpen(false));
    refresh.addEventListener('click', importWeek);
    shadow.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) {
        event.stopPropagation();
        setOpen(false);
      }
    });
    todo.addEventListener('click', () => { showDone = false; render(); });
    done.addEventListener('click', () => { showDone = true; render(); });

    const syncStorage = (changes, area) => {
      const key = scope?.key;
      if (area === 'local' && key && changes[key]) {
        tasks = (changes[key].newValue ?? []).filter(task => !task.deleted);
        if (panel.hidden) return;
        const focused = shadow.activeElement;
        if (focused?.matches('input')) {
          const index = [...list.querySelectorAll('input')].indexOf(focused);
          render(index);
        } else {
          render();
        }
      }
    };

    let checkFrame = null;
    function queueLearnerCheck() {
      if (checkFrame !== null) return;
      checkFrame = requestAnimationFrame(() => {
        checkFrame = null;
        syncLearner();
      });
    }
    const sources = homeworkDiary.documents();
    const learnerObserver = new MutationObserver(queueLearnerCheck);
    for (const source of sources) {
      learnerObserver.observe(source.documentElement, {
        subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ['value', 'selected', 'aria-selected', 'data-learner-id', 'data-student-id', 'data-pupil-id', 'hidden']
      });
      source.addEventListener('change', queueLearnerCheck, true);
    }
    const pollLearner = window.setInterval(queueLearnerCheck, 1200);
    chrome.storage.onChanged.addListener(syncStorage);
    document.documentElement.append(host);
    queueLearnerCheck();
    return () => {
      scope = null;
      learnerObserver.disconnect();
      if (checkFrame !== null) cancelAnimationFrame(checkFrame);
      window.clearInterval(pollLearner);
      for (const source of sources) source.removeEventListener('change', queueLearnerCheck, true);
      chrome.storage.onChanged.removeListener(syncStorage);
      host.remove();
    };
  }

  let remove = null;
  let queued = false;
  function checkView() {
    queued = false;
    const show = homeworkDiary.onSchedule() && homeworkDiary.ownsPanel();
    if (remove && !show) {
      remove();
      remove = null;
    } else if (!remove && show && document.body) {
      remove = createPanel();
    }
  }

  function queueCheck() {
    if (!queued) {
      queued = true;
      requestAnimationFrame(checkView);
    }
  }

  new MutationObserver(queueCheck).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('popstate', queueCheck);
  window.addEventListener('resize', queueCheck);
  window.setInterval(queueCheck, 1800);
  queueCheck();
})();
