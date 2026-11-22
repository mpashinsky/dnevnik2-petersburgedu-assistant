'use strict';

const homeworkDiary = (() => {
  const weekDays = /^(?:понедельник|вторник|среда|четверг|пятница|суббота|воскресенье) (\d{2})\.(\d{2})\.(\d{4}|\d{2})$/iu;
  const lessonNumber = /^(\d+)\s*урок$/iu;
  const homeworkButton = 'button.schedule-event__open-button, .schedule-event__homework button';
  const dialogSelector = 'dialog, [role="dialog"], [aria-modal="true"], mat-dialog-container, mat-mdc-dialog-container, .modal, .modal-content';
  const dialogTitle = /^домашнее задание(?: на | по |:?$)/iu;
  const scheduleSelector = 'list-events';
  const learnerTitle = /^(?:обучающ(?:ийся|аяся|егося|иеся)|ученик|ученица|реб[её]нок):?$/iu;
  const learnerPrefix = /^(?:обучающ(?:ийся|аяся|егося|иеся)|ученик|ученица|реб[её]нок):?\s+/iu;
  const learnerId = ['data-learner-id', 'data-student-id', 'data-pupil-id'];
  const learnerControl = 'select, [role="combobox"]';

  const clean = value => (value ?? '').replace(/\s+/gu, ' ').trim();
  const lines = element => (element.innerText ?? element.textContent ?? '').split('\n').map(clean).filter(Boolean);
  const normalize = value => clean(value).toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
  const visible = element => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 &&
      element.ownerDocument.defaultView.getComputedStyle(element).visibility === 'visible';
  };

  function* elements(root) {
    for (const element of root.querySelectorAll('*')) {
      yield element;
      if (element.shadowRoot) yield* elements(element.shadowRoot);
    }
  }

  function parent(element) {
    return element.parentElement ?? element.getRootNode().host ?? null;
  }

  function* ancestors(element) {
    for (let node = element; node; node = parent(node)) yield node;
  }

  function documents() {
    const result = [document];
    for (let frame = window; frame !== frame.parent;) {
      try {
        frame = frame.parent;
        result.push(frame.document);
      } catch {
        break;
      }
    }
    return result;
  }

  function onSchedule() {
    return documents().some(doc => /^\/schedule\/?$/.test(doc.location.pathname));
  }

  function schedule() {
    if (!onSchedule()) return null;
    const shown = el => visible(el) || (getComputedStyle(el).display === 'contents' && visible(parent(el)));
    const light = [...document.querySelectorAll(scheduleSelector)].find(shown);
    return light ?? [...elements(document)].find(el => el.matches(scheduleSelector) && shown(el)) ?? null;
  }

  function learnerFromField(box, control) {
    const native = control?.tagName === 'SELECT';
    const selected = native ? control.selectedOptions[0] : control?.querySelector('[role="option"][aria-selected="true"]');
    if (native && (!selected?.value || selected.disabled)) return null;
    const fieldText = clean(control?.innerText ?? box.innerText);
    const name = clean(selected?.label || selected?.textContent || control?.value ||
      control?.querySelector('.mat-mdc-select-value-text, .mat-select-value-text')?.innerText || fieldText.replace(learnerPrefix, ''));
    if (!name || name.length > 140 || learnerTitle.test(name) || /^(?:выберите|загрузка|не выбран|[-—]+$)/iu.test(name)) return null;

    const legacyName = normalize(name);
    const displayed = !control && [...box.querySelectorAll(learnerId.map(attr => `[${attr}]`).join(', '))]
      .find(el => !el.closest('option, [role="option"]') && clean(el.innerText) === name && visible(el));
    const idElement = [selected, control, box, displayed].find(el =>
      el && learnerId.some(attr => clean(el.getAttribute(attr))));
    const id = idElement && learnerId.map(attr => clean(idElement.getAttribute(attr))).find(Boolean);
    const optionValue = native && selected.getAttribute('value');
    const identity = id ? `learner:${id}` : optionValue ? `choice:${JSON.stringify([legacyName, optionValue])}` : legacyName;
    const duplicateName = native && [...control.options].filter(option => normalize(option.label) === legacyName).length > 1;
    return { name, identity, legacyName: duplicateName ? '' : legacyName };
  }

  function learner() {
    for (const doc of documents()) {
      if (!doc.body) continue;
      const roots = [doc.body];
      for (const root of roots) {
        const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const label = node.parentElement;
          if (!learnerTitle.test(clean(node.textContent)) || !label || label.closest('a[href], nav, [role="navigation"], option, [role="option"]')) continue;
          const linked = label.closest('label')?.control;
          if (linked && visible(linked)) {
            const chosen = learnerFromField(linked, linked);
            if (chosen) return chosen;
            continue;
          }
          for (const box of ancestors(label)) {
            const text = clean(box.innerText);
            if (box === doc.body) break;
            const controls = box.querySelectorAll(learnerControl);
            const control = controls.length === 1 ? controls[0] : null;
            if (!control && text.length > 175) break;
            if (visible(box) && (control || learnerPrefix.test(text))) {
              const chosen = learnerFromField(box, control);
              if (chosen) return chosen;
              break;
            }
          }
        }
        for (const control of root.querySelectorAll('select[aria-label], [role="combobox"][aria-label]')) {
          if (visible(control) && learnerTitle.test(clean(control.getAttribute('aria-label')))) {
            const chosen = learnerFromField(control, control);
            if (chosen) return chosen;
          }
        }
        for (const element of root.querySelectorAll('*')) {
          if (element.shadowRoot) roots.push(element.shadowRoot);
        }
      }
    }
    return null;
  }

  function dateFromHeader(element) {
    const match = weekDays.exec(lines(element).join(' '));
    if (!match) return null;
    const [, day, month, year] = match;
    const fullYear = Number(year.length === 2 ? `20${year}` : year);
    const date = new Date(Date.UTC(fullYear, Number(month) - 1, Number(day)));
    return date.getUTCFullYear() === fullYear && date.getUTCMonth() + 1 === Number(month) &&
      date.getUTCDate() === Number(day) ? date.toISOString().slice(0, 10) : null;
  }

  function dateColumns(grid) {
    const columns = new Map();
    for (const element of elements(grid.ownerDocument)) {
      // A date header is a small block containing the weekday and its date.
      if (element.textContent.length > 110) continue;
      const date = dateFromHeader(element);
      if (!date || !visible(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width > 350) continue;
      if (!columns.has(date) || rect.width > columns.get(date).rect.width) {
        columns.set(date, { date, element, rect });
      }
    }
    return [...columns.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  function columnFor(card, columns) {
    const rect = card.getBoundingClientRect();
    const center = (rect.left + rect.right) / 2;
    const distance = ({ rect: header }) => Math.abs((header.left + header.right) / 2 - center);
    const overlap = columns.filter(({ rect: header }) => center >= header.left - 10 && center <= header.right + 10);
    const nearest = [...(overlap.length ? overlap : columns)].sort((a, b) => distance(a) - distance(b))[0];
    return nearest && (overlap.length || distance(nearest) <= Math.max(32, rect.width / 2)) ? nearest.date : null;
  }

  function lessonInfo(element, number) {
    const content = lines(element);
    const numberIndex = content.findIndex(line => Number(lessonNumber.exec(line)?.[1]) === number);
    if (numberIndex > 0) return content.slice(0, numberIndex).join(' ');
    const named = element.querySelector('.schedule-event__subject, .schedule-event__name, [data-subject]');
    const name = clean(named?.getAttribute('data-subject') || named?.innerText);
    if (name) return name;
    const inline = new RegExp(`^(.+?)\\s+${number}\\s*урок$`, 'iu');
    const inlineIndex = content.findIndex(line => inline.test(line));
    return inlineIndex < 0 ? '' : [...content.slice(0, inlineIndex), inline.exec(content[inlineIndex])[1]].join(' ');
  }

  function findLessons(grid, columns) {
    const entries = [...elements(grid)];
    if (grid.shadowRoot) entries.push(...elements(grid.shadowRoot));
    const markers = entries.filter(element => {
      const mark = lessonNumber.test(clean(element.textContent));
      return mark && ![...element.children].some(child => lessonNumber.test(clean(child.textContent))) && visible(element);
    });
    const counts = new Map();
    for (const marker of markers) {
      for (const element of ancestors(marker)) {
        if (element === grid) break;
        counts.set(element, (counts.get(element) ?? 0) + 1);
      }
    }
    const books = new Map();
    for (const button of entries.filter(element => element.matches(homeworkButton) && visible(element))) {
      for (const container of ancestors(button)) {
        if (container === grid || (counts.get(container) ?? 0) > 1) break;
        const chosen = books.get(container);
        if (!chosen || (!chosen.matches('button.schedule-event__open-button') && button.matches('button.schedule-event__open-button'))) {
          books.set(container, button);
        }
      }
    }

    const lessons = [];
    for (const marker of markers) {
      const number = Number(lessonNumber.exec(clean(marker.textContent))[1]);
      let card = null;
      let subject = '';
      let button = null;
      let identity = '';
      for (const candidate of ancestors(marker)) {
        if (counts.get(candidate) !== 1) break;
        if (candidate.matches('[data-lesson-id], [data-event-id]')) {
          identity ||= candidate.getAttribute('data-lesson-id') || candidate.getAttribute('data-event-id');
        }
        const name = lessonInfo(candidate, number);
        if (!name || !visible(candidate)) continue;
        const withBook = books.get(candidate);
        if (!card || (!button && withBook) || (!button && candidate.matches('schedule-event, .schedule-event'))) {
          card = candidate;
          subject = name;
          button = withBook;
        }
      }
      if (!card) continue;
      const date = columnFor(card, columns);
      const slug = normalize(subject);
      const homeworkId = button?.getAttribute('data-homework-id') || button?.closest('[data-homework-id]')?.getAttribute('data-homework-id');
      const id = homeworkId ? `homework:${homeworkId}` : identity ? `lesson:${identity}` : `${date}|${number}|${slug}`;
      lessons.push({ id, subject, slug, number, date, button });
    }
    return lessons;
  }

  function snapshot(grid) {
    const columns = dateColumns(grid);
    const lessons = findLessons(grid, columns);
    const buttons = [...new Set(lessons.map(lesson => lesson.button).filter(Boolean))];
    const visibleBooks = [...elements(grid), ...(grid.shadowRoot ? elements(grid.shadowRoot) : [])]
      .filter(element => element.matches('button.schedule-event__open-button') && visible(element));
    const unmatched = new Set(visibleBooks.filter(button => !buttons.includes(button))).size;
    return { columns, lessons, unmatched };
  }

  function dueDate(lesson, lessons) {
    const matching = lessons.filter(candidate => candidate.date && candidate.slug === lesson.slug)
      .sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number);
    const next = matching.find(candidate => candidate.date > lesson.date ||
      (candidate.date === lesson.date && candidate.number > lesson.number));
    if (next) return next.date;
    const date = new Date(`${matching[0].date}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 7);
    return date.toISOString().slice(0, 10);
  }

  function findDialog() {
    for (const doc of documents()) {
      const candidates = [...elements(doc)];
      const roleDialog = candidates.find(el => el.matches(dialogSelector) && visible(el) && lines(el).some(line => dialogTitle.test(line)));
      if (roleDialog) return roleDialog;
      const titles = candidates.filter(el => el.textContent.length < 220 && /^домашнее задание/iu.test(clean(el.textContent)) &&
        dialogTitle.test(lines(el)[0] ?? '') &&
        !el.closest('.schedule-event__homework') && visible(el));
      let fallback = null;
      for (const title of titles.reverse()) {
        for (const container of ancestors(title)) {
          if (container === doc.body) break;
          if (!lines(container).some(line => /^(?:описание|вложения):?$/iu.test(line))) continue;
          fallback ??= container;
          if (closeButton(container)) return container;
        }
      }
      if (fallback) return fallback;
    }
    return null;
  }

  function closeButton(dialog) {
    const buttons = [...elements(dialog)].filter(el => el.matches('button, [role="button"]') && visible(el));
    const labelled = buttons.find(el => el.matches('[mat-dialog-close], [data-dismiss="modal"], [data-bs-dismiss="modal"]') ||
      /закрыть|close|^[×✕✖]$/iu.test(clean(`${el.getAttribute('aria-label') || ''} ${el.title || ''} ${el.innerText || ''}`)) ||
      /(?:^|[-_\s])(?:close|dismiss)(?:$|[-_\s])/iu.test(el.getAttribute('class') || ''));
    if (labelled) return labelled;
    const bounds = dialog.getBoundingClientRect();
    return buttons.find(el => {
      const rect = el.getBoundingClientRect();
      return el.querySelector('svg') && rect.top < bounds.top + 85 && rect.right > bounds.right - 100;
    });
  }

  function details(dialog) {
    const text = lines(dialog);
    const descriptionStart = text.findIndex(line => /^описание:?$/iu.test(line));
    const attachmentsStart = text.findIndex(line => /^вложения:?$/iu.test(line));
    const description = descriptionStart < 0 ? '' : text.slice(descriptionStart + 1, attachmentsStart < 0 ? undefined : attachmentsStart)
      .filter(line => !/^(?:×|✕|закрыть)$/iu.test(line)).join('\n');
    const attachments = [];
    const attachmentNames = attachmentsStart < 0 ? [] : text.slice(attachmentsStart + 1)
      .filter(line => !/^(?:×|✕|закрыть)$/iu.test(line));
    if (attachmentNames.length) {
      for (const link of [...elements(dialog)].filter(el => el.matches('a[href]'))) {
        const name = clean(link.innerText || link.getAttribute('aria-label'));
        if (!name || !attachmentNames.join(' ').includes(name)) continue;
        try {
          const url = new URL(link.href, dialog.ownerDocument.baseURI);
          if (url.protocol === 'https:' && !url.username && !url.password) attachments.push({ name, url: url.href });
        } catch {
          // Keep the attachment name below when the page has no usable URL.
        }
      }
      for (const name of attachmentNames) {
        if (!attachments.some(attachment => attachment.name === name)) attachments.push({ name, url: '' });
      }
    }
    return description || attachments.length ? { description, attachments } : null;
  }

  async function until(check, milliseconds) {
    const deadline = Date.now() + milliseconds;
    do {
      const result = check();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 125));
    } while (Date.now() < deadline);
    return null;
  }

  async function readHomework(button) {
    if (!button.isConnected || !visible(button)) return null;
    if (findDialog()) throw new Error('Закройте открытое окно дневника и нажмите «Обновить неделю».');
    button.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    button.click();
    let dialog = null;
    const result = await until(() => {
      dialog = findDialog();
      return dialog && details(dialog);
    }, 6500);
    if (!dialog) throw new Error('Дневник не открыл задание вовремя. Нажмите «Обновить неделю», чтобы повторить.');
    const close = closeButton(dialog);
    if (close) close.click();
    else {
      const doc = dialog.ownerDocument;
      const event = new doc.defaultView.KeyboardEvent('keydown', {
        key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true, composed: true
      });
      (doc.activeElement || doc.body).dispatchEvent(event);
    }
    if (!await until(() => !findDialog(), 2400)) {
      throw new Error('Закройте окно задания в дневнике и нажмите «Обновить неделю».');
    }
    return result;
  }

  return { documents, onSchedule, schedule, learner, snapshot, dateFromHeader, dueDate, readHomework };
})();
