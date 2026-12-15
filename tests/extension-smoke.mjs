import { createServer } from 'node:http';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const root = new URL('../petersburgedu-homework/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root)));
for (const file of [manifest.background.service_worker, ...manifest.content_scripts.flatMap(entry => [...entry.js, ...(entry.css ?? [])])]) {
  readFileSync(new URL(file, root));
}
const scripts = manifest.content_scripts.flatMap(entry => entry.js).map(file => readFileSync(new URL(file, root), 'utf8'));
const styles = manifest.content_scripts.flatMap(entry => entry.css ?? []).map(file => readFileSync(new URL(file, root), 'utf8')).join('\n');
// Expose only the lifecycle check in the test copy; production code stays private.
scripts[1] = scripts[1].replace('  let remove = null;', '  window.checkViewForTest = checkView;\n  let remove = null;');
const setup = `
const storedForTest = {};
const storageListeners = new Set();
let backgroundListener;
let failStorageWriteForTest = false;
window.popupRequestForTest = message => new Promise(resolve =>
  backgroundListener(message, {id:'test-extension', url:chrome.runtime.getURL('popup.html')}, resolve));
window.chrome = {
  runtime: {
    id: 'test-extension',
    getURL(path) { return 'chrome-extension://test-extension/' + path; },
    onMessage: { addListener(fn) { backgroundListener = fn; } },
    sendMessage(message) {
      return new Promise(resolve => backgroundListener(message, {id:'test-extension', tab:{id:1}}, resolve));
    }
  },
  storage: {
    onChanged: { addListener(fn) { storageListeners.add(fn); }, removeListener(fn) { storageListeners.delete(fn); } },
    local: {
      async get(keys) {
        if (keys === null) return {...storedForTest};
        return Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(key => [key, storedForTest[key]]));
      },
      async set(values) {
        if (failStorageWriteForTest) {
          failStorageWriteForTest = false;
          throw new Error('Storage unavailable');
        }
        const changes = {};
        for (const [key, newValue] of Object.entries(values)) {
          changes[key] = {oldValue: storedForTest[key], newValue};
          storedForTest[key] = newValue;
        }
        for (const listener of storageListeners) listener(changes, 'local');
      }
    }
  }
};
` + readFileSync(new URL('background.js', root), 'utf8');
const suite = `
(async () => {
  const checks = [];
  function check(condition, name) {
    if (!condition) throw new Error(name);
    checks.push(name);
  }
  const panel = () => document.getElementById('petersburgedu-homework-checklist');
  checkViewForTest();
  check(panel()?.shadowRoot.querySelector('.launch'), 'Button before schedule data arrives');
  const grid = document.createElement('list-events');
  grid.style.cssText = 'display:block;width:0;height:0;overflow:visible';
  grid.innerHTML = '<div style="width:200px;height:100px">Математика<br>1 урок</div>';
  document.body.append(grid);
  check(grid.getBoundingClientRect().width === 0, 'Fixture has zero-size component host');
  check(homeworkDiary.schedule() === grid, 'Visible children of zero-size Angular host');
  grid.style.display = 'none';
  check(homeworkDiary.schedule() === null, 'Hidden grid is ignored');
  grid.remove();
  const host = document.createElement('div');
  document.body.append(host);
  host.attachShadow({mode:'open'}).append(grid);
  grid.style.display = 'block';
  check(homeworkDiary.schedule() === grid, 'Grid inside open Shadow DOM');
  host.remove();
  const iframe = document.createElement('iframe');
  const loaded = new Promise(resolve => iframe.onload = resolve);
  iframe.src = '/frame';
  document.body.append(iframe);
  await loaded;
  const frameGrid = iframe.contentDocument.querySelector('list-events');
  check(homeworkDiary.schedule() === frameGrid, 'Grid in same-origin iframe');
  iframe.contentWindow.checkViewForTest();
  check(!iframe.contentDocument.getElementById('petersburgedu-homework-checklist'), 'No duplicate panel inside iframe');
  check(iframe.contentWindow.homeworkDiaryForTest.ownsPanel() === false, 'Outer schedule owns the panel');
  const oldBody = document.body;
  document.documentElement.replaceChild(document.createElement('body'), oldBody);
  check(panel()?.isConnected, 'Panel survives replacement of app body');
  history.pushState({}, '', '/profile');
  checkViewForTest();
  check(!panel(), 'Panel removed after SPA navigation away');
  history.pushState({}, '', '/schedule/');
  checkViewForTest();
  check(!!panel(), 'Panel returns after SPA navigation to schedule');
  history.pushState({}, '', '/#/schedule');
  checkViewForTest();
  check(!!panel(), 'Hash route supported');
  checkViewForTest();
  check(document.querySelectorAll('#petersburgedu-homework-checklist').length === 1, 'Repeated checks keep a single panel');

  history.pushState({}, '', '/schedule');
  const fixture = document.createElement('main');
  fixture.innerHTML = '<div><div>Обучающийся</div><strong>Тестовый Ученик</strong></div>' +
    '<div style="position:absolute;left:20px;top:100px;width:180px">Понедельник<br>16.11.26</div>' +
    '<div style="position:absolute;left:220px;top:100px;width:180px">Вторник<br>17.11.26</div>' +
    '<div style="position:absolute;left:20px;top:150px;width:180px" class="schedule-event">' +
      '<div>Математика</div><div>1 урок</div><div>Тема урока</div>' +
      '<div class="schedule-event__homework">Домашнее задание:<button class="schedule-event__icon-button"><feature-icon width="12" height="12"><div class="icon" style="width:12px;height:12px"><svg width="12" height="13" viewBox="0 0 12 13"><path d="M1 2H4C4.53 2 5.04 2.21 5.41 2.59C5.79 2.96 6 3.47 6 4V11"/><path d="M11 2H8C7.47 2 6.96 2.21 6.59 2.59C6.21 2.96 6 3.47 6 4V11"/></svg></div></feature-icon></button></div></div>' +
    '<div style="position:absolute;left:220px;top:150px;width:180px" class="schedule-event">' +
      '<div>Математика</div><div>1 урок</div><div>Следующий урок</div></div>';
  document.body.append(fixture);
  let capturedBookClicks = 0;
  let openedHomework = 0;
  const fixtureButton = fixture.querySelector('button');
  const fixtureIcon = fixtureButton.querySelector('feature-icon');
  // Match the real page: capture on BUTTON, opening handler on FEATURE-ICON.
  fixtureButton.addEventListener('click', () => capturedBookClicks++, true);
  fixtureIcon.onclick = () => {
    openedHomework++;
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.style.cssText = 'position:fixed;left:20px;top:300px;width:300px;background:white';
    modal.innerHTML = '<h2>Домашнее задание на следующий урок</h2><div>Описание</div><p>Решить задачу 42</p><button aria-label="Закрыть"><feature-icon>×</feature-icon></button>';
    modal.querySelector('feature-icon').onclick = () => modal.remove();
    // Simulate lazy network loading of the modal.
    setTimeout(() => document.body.append(modal), 150);
  };
  fixtureButton.click();
  check(capturedBookClicks === 1 && openedHomework === 0,
    'Real-page event layout: button click reaches capture but misses child handler');
  const fallbackGrid = homeworkDiary.schedule();
  check(fallbackGrid === document.body, 'Find lessons without list-events wrapper');
  const snapshot = homeworkDiary.snapshot(fallbackGrid);
  check(snapshot.columns.length === 2, 'Parse weekday and date on separate lines');
  check(snapshot.lessons.length === 2 && snapshot.unmatched === 0, 'Parse lessons and match homework book');
  check(snapshot.lessons[0].date === '2026-11-16', 'Match lesson to its date column');
  check(homeworkDiary.dueDate(snapshot.lessons[0], snapshot.lessons) === '2026-11-17', 'Deadline is next lesson of same subject');
  async function waitFor(predicate, name) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(name + ': ' + panel()?.shadowRoot.querySelector('.status').textContent);
  }
  await waitFor(() => Object.values(storedForTest['homework:learners'] ?? {}).includes('Тестовый Ученик'),
    'Save learner name while diary panel is closed');
  check(panel().shadowRoot.querySelector('.panel').hidden && openedHomework === 0,
    'Saving learner name does not open panel or import homework');
  panel().shadowRoot.querySelector('.launch').click();
  await waitFor(() => !panel().shadowRoot.querySelector('.empty').hidden, 'Open saved empty list');
  check(openedHomework === 0 && capturedBookClicks === 1,
    'Opening panel does not click homework or start synchronization');
  panel().shadowRoot.querySelector('.refresh').click();
  await waitFor(() => panel().shadowRoot.querySelectorAll('.task').length === 1, 'Import task after explicit Refresh click');
  await waitFor(() => !panel().shadowRoot.querySelector('.refresh').disabled, 'Finish explicit import');
  panel().shadowRoot.querySelector('.close').click();
  panel().shadowRoot.querySelector('.launch').click();
  check(openedHomework === 1 && panel().shadowRoot.querySelectorAll('.task').length === 1,
    'Reopening panel shows saved task without another import');
  check(panel().shadowRoot.querySelector('.description').textContent === 'Решить задачу 42', 'Collect homework through delayed dialog and background storage');
  const checkbox = panel().shadowRoot.querySelector('input');
  checkbox.click();
  await waitFor(() => panel().shadowRoot.querySelector('.done').textContent.includes('1'), 'Mark task complete');
  panel().shadowRoot.querySelector('.refresh').click();
  await waitFor(() => panel().shadowRoot.querySelector('.status').textContent === 'Считано заданий за неделю: 1.' && !panel().shadowRoot.querySelector('.refresh').disabled, 'Refresh week');
  panel().shadowRoot.querySelector('.done').click();
  check(panel().shadowRoot.querySelector('input')?.checked, 'Repeated import preserves completion');
  check(Object.values(storedForTest).some(tasks => Array.isArray(tasks) && tasks.length === 1 && tasks[0].done), 'Background persists one task without duplicates');


  check(openedHomework === 2 && capturedBookClicks === 3,
    'Import and refresh invoke icon and button capture exactly once each');
  check(!document.querySelector('[role="dialog"]'), 'Close dialog using nested feature-icon');
  const learnerName = fixture.querySelector('strong');
  learnerName.textContent = 'Другой Ученик';
  await waitFor(() => panel().shadowRoot.querySelector('.learner').textContent === 'Другой Ученик' &&
    !panel().shadowRoot.querySelector('.empty').hidden, 'Load saved list for another learner');
  check(openedHomework === 2 && panel().shadowRoot.querySelectorAll('.task').length === 0,
    'Changing learner does not start synchronization');
  learnerName.textContent = 'Тестовый Ученик';
  await waitFor(() => panel().shadowRoot.querySelector('.learner').textContent === 'Тестовый Ученик' &&
    panel().shadowRoot.querySelector('.done').textContent.includes('1'), 'Restore original saved learner list');
  check(openedHomework === 2, 'Returning to learner loads saved completion without import');
  fixtureIcon.onclick = null;

  // Portal overlays need not have role=dialog, a homework title, or Description.
  const book = fixture.querySelector('button');
  book.onclick = () => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;left:20px;top:300px;width:300px;min-height:100px;background:white';
    overlay.innerHTML = '<h3>Задание к уроку</h3><div>Загрузка…</div><button>×</button>';
    overlay.querySelector('button').onclick = () => overlay.remove();
    document.body.append(overlay);
    setTimeout(() => overlay.querySelector('div').textContent = 'Прочитать параграф 12', 400);
  };
  const plain = await homeworkDiary.readHomework(book);
  check(plain?.description === 'Прочитать параграф 12', 'Read new plain overlay without dialog role or Description heading');
  check(!document.body.innerText.includes('Задание к уроку'), 'Close plain overlay before next lesson');
  const reusable = document.createElement('div');
  reusable.style.cssText = 'position:fixed;left:20px;top:300px;width:300px;min-height:100px;background:white;display:none';
  reusable.innerHTML = '<h3>Математика</h3><div>Описание</div><p>Повторить правило</p><button>×</button>';
  reusable.querySelector('button').onclick = () => reusable.style.display = 'none';
  document.body.append(reusable);
  book.onclick = () => reusable.style.display = 'block';
  const reused = await homeworkDiary.readHomework(book);
  check(reused?.description === 'Повторить правило', 'Read pre-existing hidden overlay without homework title');
  check(reusable.style.display === 'none', 'Close reused overlay');
  reusable.remove();
  const child = document.createElement('iframe');
  const childLoaded = new Promise(resolve => child.onload = resolve);
  child.srcdoc = '<button>Книжка</button>';
  document.body.append(child);
  await childLoaded;
  child.contentDocument.querySelector('button').onclick = () => book.onclick();
  book.onclick = () => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;left:20px;top:300px;width:300px;min-height:100px;background:white';
    overlay.innerHTML = '<h3>Детали урока</h3><div>Описание</div><p>Задание из фрейма</p><button>×</button>';
    overlay.querySelector('button').onclick = () => overlay.remove();
    document.body.append(overlay);
  };
  const fromFrame = await homeworkDiary.readHomework(child.contentDocument.querySelector('button'));
  check(fromFrame?.description === 'Задание из фрейма', 'Read parent overlay after click inside iframe');
  child.remove();

  fixture.remove();
  const russianFixture = document.createElement('main');
  russianFixture.innerHTML = '<div><div>Обучающийся</div><strong>Ученик Дублей</strong></div>' +
    '<div style="position:absolute;left:20px;top:100px;width:180px">Понедельник<br>07.12.26</div>' +
    '<div style="position:absolute;left:220px;top:100px;width:180px">Среда<br>09.12.26</div>' +
    '<div style="position:absolute;left:20px;top:150px;width:180px" class="schedule-event" data-lesson-id="russian-first">' +
      '<div>Русский язык</div><div>2 урок</div><div class="schedule-event__homework">Домашнее задание:<button><feature-icon>ДЗ</feature-icon></button></div></div>' +
    '<div style="position:absolute;left:20px;top:230px;width:180px" class="schedule-event" data-lesson-id="russian-second">' +
      '<div>Русский язык</div><div>3 урок</div><div class="schedule-event__homework">Домашнее задание:<button><feature-icon>ДЗ</feature-icon></button></div></div>' +
    '<div style="position:absolute;left:220px;top:150px;width:180px" class="schedule-event">' +
      '<div>Русский язык</div><div>1 урок</div></div>';
  const russianDescriptions = ['Упражнение 42', 'Упражнение 42'];
  for (const [index, icon] of [...russianFixture.querySelectorAll('feature-icon')].entries()) {
    icon.onclick = () => {
      const modal = document.createElement('div');
      modal.setAttribute('role', 'dialog');
      modal.style.cssText = 'position:fixed;left:20px;top:350px;width:300px;background:white';
      modal.innerHTML = '<h2>Домашнее задание на следующий урок</h2><div>Описание</div><p></p><button aria-label="Закрыть">×</button>';
      modal.querySelector('p').textContent = russianDescriptions[index];
      modal.querySelector('button').onclick = () => modal.remove();
      document.body.append(modal);
    };
  }
  document.body.append(russianFixture);
  await waitFor(() => panel().shadowRoot.querySelector('.learner').textContent === 'Ученик Дублей' &&
    !panel().shadowRoot.querySelector('.empty').hidden, 'Load learner for paired Russian lessons');
  const russianSnapshot = homeworkDiary.snapshot(homeworkDiary.schedule());
  const russianHomework = russianSnapshot.lessons.filter(lesson => lesson.button);
  check(russianHomework.length === 2 && russianHomework.every(lesson =>
    homeworkDiary.dueDate(lesson, russianSnapshot.lessons) === '2026-12-09'),
    'Both paired lessons have a deadline after their source day');
  const russianHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(homeworkDiary.learner().identity));
  const russianKey = 'homework:' + Array.from(new Uint8Array(russianHash), byte => byte.toString(16).padStart(2, '0')).join('');
  await chrome.storage.local.set({[russianKey]: russianHomework.map((lesson, index) => ({
    id: lesson.id, subject: lesson.subject, description: russianDescriptions[index], attachments: [],
    dueDate: index === 0 ? '2026-12-07' : '2026-12-09', done: index === 1
  }))});
  async function refreshRussian() {
    panel().shadowRoot.querySelector('.refresh').click();
    await waitFor(() => !panel().shadowRoot.querySelector('.refresh').disabled, 'Refresh paired Russian lessons');
    check(!panel().shadowRoot.querySelector('.status').classList.contains('error'), 'Paired Russian import succeeds');
  }
  await refreshRussian();
  panel().shadowRoot.querySelector('.done').click();
  check(storedForTest[russianKey].length === 1 && storedForTest[russianKey][0].id === russianHomework[0].id &&
    panel().shadowRoot.querySelectorAll('.task').length === 1 &&
    panel().shadowRoot.querySelector('time').dateTime === '2026-12-09' &&
    panel().shadowRoot.querySelector('input').checked,
    'Refresh fixes old deadline, removes saved duplicate, and preserves completion from second copy');
  await refreshRussian();
  check(storedForTest[russianKey].length === 1 && panel().shadowRoot.querySelector('input').checked,
    'Repeated paired import keeps one completed task');
  panel().shadowRoot.querySelector('input').click();
  await waitFor(() => panel().shadowRoot.querySelector('.todo').textContent.includes('1'), 'Unmark deduplicated task');
  panel().shadowRoot.querySelector('.todo').click();
  await refreshRussian();
  check(storedForTest[russianKey].length === 1 && !panel().shadowRoot.querySelector('input').checked,
    'Reimport does not restore completion from discarded duplicate');
  russianDescriptions[1] = 'Упражнение 43';
  await refreshRussian();
  check(panel().shadowRoot.querySelectorAll('.task').length === 2 && storedForTest[russianKey].every(task =>
    task.dueDate === '2026-12-09') && storedForTest[russianKey].some(task => task.description === 'Упражнение 43'),
    'Changed homework from discarded source becomes a separate task with the same future deadline');
  russianDescriptions[1] = 'Упражнение 42';
  await refreshRussian();
  check(storedForTest[russianKey].length === 1, 'Existing records that become identical are saved once');
  russianDescriptions[0] = 'Упражнение 44';
  await refreshRussian();
  check(storedForTest[russianKey].length === 2 && storedForTest[russianKey].some(task => task.description === 'Упражнение 44'),
    'Changed homework from retained source updates its existing record');
  russianFixture.remove();

  const yearEndLessons = [
    {slug: 'русский язык', date: '2026-12-28', number: 1},
    {slug: 'русский язык', date: '2026-12-31', number: 2},
    {slug: 'русский язык', date: '2026-12-31', number: 3},
    {slug: 'математика', date: '2027-01-01', number: 1}
  ];
  check(yearEndLessons.slice(1, 3).every(lesson => homeworkDiary.dueDate(lesson, yearEndLessons) === '2027-01-04'),
    'Paired final lessons use first matching lesson next week across year boundary');
  check(homeworkDiary.dueDate(yearEndLessons[1], yearEndLessons.slice(1, 3)) === '2027-01-07',
    'Subject taught only on paired source day has a deadline seven days later');

  const attachmentKey = 'homework:' + 'd'.repeat(64);
  async function importAttachments(tasks) {
    const response = await chrome.runtime.sendMessage({type: 'import', key: attachmentKey, tasks});
    if (response.error) throw new Error(response.error);
    return response.tasks;
  }
  const attachmentTask = {
    id: 'files-first', subject: 'Русский язык', dueDate: '2026-12-09', description: 'Упражнение 42',
    attachments: [{name: 'Правило.pdf', url: 'https://example.com/rule.pdf'}, {name: 'Задание.pdf', url: ''}]
  };
  const attachmentDuplicate = {...attachmentTask, id: 'files-second', subject: ' русский  язык ',
    description: ' Упражнение   42 ', attachments: [...attachmentTask.attachments].reverse()};
  let attachmentTasks = await importAttachments([attachmentTask, attachmentDuplicate]);
  check(attachmentTasks.length === 1, 'Duplicate comparison ignores whitespace, subject case, and attachment order');
  const distinctTasks = [
    {...attachmentTask, id: 'other-text', description: 'Упражнение 43'},
    {...attachmentTask, id: 'other-subject', subject: 'Литература'},
    {...attachmentTask, id: 'other-deadline', dueDate: '2026-12-10'},
    {...attachmentTask, id: 'other-file-name', attachments: [{name: 'Другое.pdf', url: 'https://example.com/rule.pdf'}, attachmentTask.attachments[1]]},
    {...attachmentTask, id: 'other-file-url', attachments: [{name: 'Правило.pdf', url: 'https://example.com/other.pdf'}, attachmentTask.attachments[1]]}
  ];
  attachmentTasks = await importAttachments(distinctTasks);
  check(attachmentTasks.length === 6, 'Different text, subject, deadline, attachment name or URL remain separate');
  attachmentTasks = await importAttachments([attachmentTask, attachmentDuplicate, ...distinctTasks]);
  check(attachmentTasks.length === 6 && storedForTest[attachmentKey].length === 6,
    'Repeated import persists only unique records while keeping previously imported tasks');

  // Match the separate subject / daily marks / totals tables from the real DOM.
  fixture.remove();
  history.pushState({}, '', '/estimate');
  checkViewForTest();
  const gradeFixture = document.createElement('section');
  const gradeStyle = document.createElement('style');
  gradeStyle.textContent = '.date-grid {display:grid;grid-template-columns:200px 400px 120px;width:720px} .date-grid__table {border-collapse:collapse;table-layout:fixed;width:100%} .date-grid__table td {height:50px;border:1px solid #e8ecee;padding:10px 16px} .date-grid__cell_type_row-name {width:200px;max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#4759da;font-weight:bold}';
  document.head.append(gradeStyle);
  const siteGradeColors = document.createElement('style');
  // Deliberately chosen fixture colors verify reuse of site styles, not hex constants.
  siteGradeColors.textContent = '.estimate_theme_colour.estimate_view_danger[data-grade-scope] {color:#cb2537} .estimate_theme_colour.estimate_view_severe-warning[data-grade-scope] {color:#da7106} .estimate_theme_colour.estimate_view_warning[data-grade-scope] {color:#c3a811} .estimate_theme_colour.estimate_view_success[data-grade-scope] {color:#24933a}';
  document.head.append(siteGradeColors);
  const gradeViews = { 1:'danger', 2:'danger', 3:'severe-warning', 4:'warning', 5:'success' };
  function gradeCell(values) {
    return '<td class="date-grid__cell date-grid__cell_type_estimate"><feature-estimate-cell><div class="estimate-cell">' +
      values.map(value => '<feature-estimate><div data-grade-scope class="estimate estimate_theme_colour estimate_view_' + (gradeViews[value] || 'default') + '"><span class="estimate__value"> ' + value + ' </span></div><v-tooltip><span class="estimate__value">100</span></v-tooltip></feature-estimate>').join('') +
      '</div></feature-estimate-cell></td>';
  }
  function gradeGrid(subjects, grades) {
    return '<div class="date-grid">' +
      '<div class="date-grid__container date-grid__container_type_fixed date-grid__container_position_left"><table class="date-grid__table"><thead><tr><th>Предметы:</th></tr></thead>' +
      subjects.map(name => '<tr class="date-grid__row"><td class="date-grid__cell date-grid__cell_type_row-name" title="' + name + '">' + name + '</td><td></td></tr>').join('') +
      '<tr class="date-grid__row_footer_true"><td class="date-grid__cell_type_footer">Пропущено дней</td></tr></table></div>' +
      '<div class="date-grid__container date-grid__container_type_scrollable date-grid__container_position_middle"><table class="date-grid__table"><thead><tr><th>сентябрь 2026</th></tr><tr><th>01 вт</th></tr></thead>' +
      grades.map(cells => '<tr class="date-grid__row">' + cells.map(gradeCell).join('') + '</tr>').join('') +
      '<tfoot><tr class="date-grid__row ng-star-inserted">' + gradeCell([999]) + '</tr></tfoot></table></div>' +
      '<div class="date-grid__container date-grid__container_type_fixed date-grid__container_position_right"><table class="date-grid__table"><thead><tr><th>Итог:</th><th>Пропуски:</th></tr></thead>' +
      subjects.map(() => '<tr>' + gradeCell([2]) + '<td><feature-missed-day-cell>3 - 30</feature-missed-day-cell></td></tr>').join('') +
      '<tr><td><feature-total-cell>Пропущено 3 дней из 39</feature-total-cell></td></tr></table></div></div>' +
      '<div class="date-grid__touch-cells"><span class="estimate__value">1</span><span class="estimate__value">1</span></div>';
  }
  const subjects = ['Биология', 'Математика', 'История', 'Предметно-практическое обучение'];
  gradeFixture.innerHTML = gradeGrid(subjects, [
    [[1], [5, 3], ['Н', '!', '•'], [5, 3]],
    [[5, 4, 4], []],
    [['Н', '!', '•', 'Н', 'Зачёт']],
    [[5], [5]]
  ]);
  document.body.append(gradeFixture);
  const subjectCells = () => [...gradeFixture.querySelectorAll('.date-grid__cell_type_row-name')];
  await waitFor(() => subjectCells().every(cell => cell.hasAttribute('data-petedu-average')), 'Show averages after grade page loads');
  check(subjectCells()[0].getAttribute('data-petedu-average') === '3,40 (3)' &&
    subjectCells()[0].getAttribute('data-petedu-average-count') === '5',
    'Average includes grade 1 and both grades per day, excludes letters, punctuation, totals, absences, footers and tooltip duplicates');
  check(subjectCells()[1].getAttribute('data-petedu-average') === '4,33 (4)', 'Show repeating average to two decimal places');
  check(subjectCells()[2].getAttribute('data-petedu-average') === '—', 'No numeric grades displays dash');
  check(subjectCells()[3].getAttribute('data-petedu-average') === '5,00 (5)', 'Whole-number average keeps two decimal places');
  check(getComputedStyle(subjectCells()[0], '::after').content.includes('3,40') &&
    getComputedStyle(subjectCells()[0], '::after').position === 'absolute', 'Average badge is styled beside subject text');
  check(getComputedStyle(subjectCells()[0], '::after').content === '"3,40 (3)"', 'Display rounded grade in parentheses');
  const meanColor = cell => getComputedStyle(cell, '::after').color;
  const nativeGrade = grade => [...gradeFixture.querySelectorAll('.date-grid__container_position_middle .estimate__value')]
    .find(value => !value.closest('v-tooltip') && value.textContent.trim() === String(grade));
  check(meanColor(subjectCells()[0]) === getComputedStyle(nativeGrade(3)).color &&
    meanColor(subjectCells()[1]) === getComputedStyle(nativeGrade(4)).color &&
    meanColor(subjectCells()[3]) === getComputedStyle(nativeGrade(5)).color,
    'Average colors match rendered marks of nearest integer grade');
  check(meanColor(subjectCells()[2]) === 'rgb(99, 115, 122)', 'No-grade dash uses neutral color');
  check(subjectCells().every((cell, index) => cell.textContent === subjects[index] && cell.title === subjects[index]),
    'Preserve subject text and native title tooltip');
  check(gradeFixture.querySelectorAll('[data-petedu-average]').length === 4, 'Annotate subjects only, not summary or mobile duplicates');
  const firstGrade = gradeFixture.querySelector('.date-grid__container_position_middle .estimate__value');
  firstGrade.textContent = '5';
  await waitFor(() => subjectCells()[0].getAttribute('data-petedu-average') === '4,20 (4)', 'Recalculate when an existing grade changes');
  check(true, 'Average updates automatically when grade text changes');
  const savedRow = gradeFixture.querySelector('.date-grid__container_position_middle table').rows[5];
  const parentOfRow = savedRow.parentNode;
  savedRow.remove();
  await waitFor(() => subjectCells().every(cell => !cell.hasAttribute('data-petedu-average')), 'Hide averages while subject and grade rows do not match');
  parentOfRow.append(savedRow);
  await waitFor(() => subjectCells().every(cell => cell.hasAttribute('data-petedu-average')), 'Restore averages after table reload');
  check(true, 'Wait for matching row counts during asynchronous table reload');
  gradeFixture.innerHTML = gradeGrid(['Математика', 'Биология'], [[[2, 4]], [[5]]]);
  await waitFor(() => subjectCells()[0].getAttribute('data-petedu-average') === '3,00 (3)' &&
    subjectCells()[1].getAttribute('data-petedu-average') === '5,00 (5)', 'Recalculate after period or learner replaces table');
  check(true, 'Recalculate after table replacement and changed subject order');
  check(meanColor(subjectCells()[0]) === 'rgb(218, 113, 6)',
    'Use site color for rounded grade 3 even when only grades 2 and 4 are present');
  const changedPalette = siteGradeColors.textContent.replace('#da7106', '#bf681a');
  siteGradeColors.textContent = changedPalette;
  await waitFor(() => meanColor(subjectCells()[0]) === 'rgb(191, 104, 26)', 'Update palette after site color change');
  check(true, 'Follow site color changes without changing the mean');

  history.pushState({}, '', '/profile');
  await waitFor(() => !gradeFixture.querySelector('[data-petedu-average]'), 'Remove averages outside grade page');
  history.pushState({}, '', '/#/estimate');
  await waitFor(() => subjectCells()[0].getAttribute('data-petedu-average') === '3,00 (3)', 'Show averages after hash-route navigation');
  check(true, 'Handle SPA navigation away and return to grade page');
  check(openedHomework === 2, 'Grade calculations do not start homework synchronization');

  history.pushState({}, '', '/profile');
  checkViewForTest();
  const offlineHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ученик офлайн'));
  const offlineKey = 'homework:' + Array.from(new Uint8Array(offlineHash), byte => byte.toString(16).padStart(2, '0')).join('');
  const claimedKey = 'homework:' + 'f'.repeat(64);
  const offlineTasks = [
    {id:'offline-russian', subject:'Русский язык', dueDate:'2026-12-10', done:false,
      description:'Упражнение 42\\nПовторить правило', attachments:[
        {name:'Правило.pdf', url:'https://example.com/rule.pdf'}, {name:'Листок.pdf', url:''}
      ]},
    {id:'offline-math', subject:'Математика', dueDate:'2026-12-11', done:true,
      description:'Решить задачу 123', attachments:[]}
  ];
  await chrome.storage.local.set({
    [offlineKey]: offlineTasks,
    [claimedKey]: offlineTasks,
    ['legacy-owner:' + claimedKey]: offlineKey
  });
  let popup;
  async function openPopup() {
    popup = document.createElement('iframe');
    popup.style.cssText = 'width:420px;height:600px;border:0;display:block';
    const loaded = new Promise(resolve => popup.onload = resolve);
    popup.src = '/popup.html';
    document.body.append(popup);
    await loaded;
    await waitFor(() => popup.contentDocument.getElementById('tasks').getAttribute('aria-busy') === 'false',
      'Load popup');
    return popup.contentDocument;
  }
  let popupDoc = await openPopup();
  const roundingInput = () => popupDoc.getElementById('rounding-threshold');
  const roundingStatus = () => popupDoc.getElementById('rounding-status');
  function saveThreshold(value) {
    roundingInput().value = value;
    popupDoc.getElementById('rounding-form').requestSubmit();
  }
  await waitFor(() => !roundingInput().matches(':disabled'), 'Read rounding setting when popup opens');
  check(roundingInput().value === '0,50', 'Classic threshold is the default in the popup');
  history.pushState({}, '', '/estimate');
  const boundaryGrades = [2.69, 2.7, 3.69, 3.7, 4.49, 4.499, 4.5, 4.62, 4.699, 4.7, 4.56];
  gradeFixture.innerHTML = gradeGrid(boundaryGrades.map(String), boundaryGrades.map(grade => [[grade]]));
  const displayedAverages = () => subjectCells().map(cell => cell.getAttribute('data-petedu-average')).join('|');
  const classicAverages = '2,69 (3)|2,70 (3)|3,69 (4)|3,70 (4)|4,49 (4)|4,50 (4)|4,50 (5)|4,62 (5)|4,70 (5)|4,70 (5)|4,56 (5)';
  await waitFor(() => displayedAverages() === classicAverages, 'Display classic rounding boundaries');
  check(true, 'Classic rounding uses the original average and rounds a half up');
  const classicColor = meanColor(subjectCells()[7]);
  saveThreshold('1,10');
  check(roundingInput().getAttribute('aria-invalid') === 'true' && roundingStatus().classList.contains('error') &&
    storedForTest[gradeRounding.key] === undefined && displayedAverages() === classicAverages,
    'Invalid shared threshold leaves the classic setting unchanged');
  failStorageWriteForTest = true;
  saveThreshold('0,70');
  await waitFor(() => roundingStatus().classList.contains('error'), 'Report a failed save of the threshold');
  check(storedForTest[gradeRounding.key] === undefined && displayedAverages() === classicAverages,
    'Failed setting save leaves the open diary unchanged');
  saveThreshold('0,70');
  const schoolAverages = '2,69 (2)|2,70 (3)|3,69 (3)|3,70 (4)|4,49 (4)|4,50 (4)|4,50 (4)|4,62 (4)|4,70 (4)|4,70 (5)|4,56 (4)';
  await waitFor(() => displayedAverages() === schoolAverages, 'Apply threshold to the open diary');
  check(storedForTest[gradeRounding.key] === 0.7 && roundingStatus().textContent === 'Порог сохранён.',
    'One saved threshold applies immediately to all grades');
  check(classicColor === 'rgb(36, 147, 58)' && meanColor(subjectCells()[7]) === 'rgb(195, 168, 17)',
    'Changing threshold updates the label color to the newly rounded grade');
  saveThreshold('0.56');
  await waitFor(() => subjectCells().at(-1).getAttribute('data-petedu-average') === '4,56 (5)',
    'An exact threshold with a non-exact binary representation rounds up');
  check(roundingInput().value === '0,56', 'Decimal points and commas are both accepted');
  saveThreshold('0,70');
  await waitFor(() => displayedAverages() === schoolAverages, 'Restore shared threshold for the popup reopen check');
  history.pushState({}, '', '/profile');
  const selection = () => popupDoc.getElementById('learner');
  check([...selection().options].some(option => option.textContent === 'Тестовый Ученик'),
    'Popup lists names registered by the diary');
  check([...selection().options].some(option => option.value === offlineKey && option.textContent.startsWith('Сохранённый ученик ')) &&
    ![...selection().options].some(option => option.value === claimedKey),
    'Popup discovers old unnamed lists and excludes migrated copies');
  selection().value = offlineKey;
  selection().dispatchEvent(new Event('change'));
  await waitFor(() => !selection().disabled && popupDoc.querySelectorAll('.task').length === 1,
    'Select old saved learner');
  check(popupDoc.getElementById('learner-name').textContent.startsWith('Сохранённый ученик ') &&
    !popupDoc.getElementById('learner-hint').hidden, 'Unnamed saved list explains how to load learner full name');
  check(!homeworkDiary.onSchedule() && popupDoc.querySelector('.description').textContent === offlineTasks[0].description &&
    popupDoc.querySelector('.files a').href === 'https://example.com/rule.pdf',
    'Popup reads saved homework and attachments without the diary page');
  popupDoc.getElementById('copy').click();
  const todoCopy = 'К 10.12.2026\\nРусский язык — Упражнение 42\\n  Повторить правило\\n  Правило.pdf — https://example.com/rule.pdf\\n  Листок.pdf';
  await waitFor(() => popup.contentWindow.copiedForTest === todoCopy, 'Copy visible homework with multiline description and attachments');
  popupDoc.querySelector('[data-filter="done"]').click();
  check(popupDoc.querySelectorAll('.task').length === 1 && popupDoc.querySelector('input').checked,
    'Done filter shows completed tasks');
  const doneCopy = 'К 11.12.2026\\nМатематика (сделано) — Решить задачу 123';
  popupDoc.getElementById('copy').click();
  await waitFor(() => popup.contentWindow.copiedForTest === doneCopy, 'Copy completed task with a plain-text status');
  popupDoc.querySelector('[data-filter="all"]').click();
  popupDoc.getElementById('copy').click();
  await waitFor(() => popup.contentWindow.copiedForTest === todoCopy + '\\n\\n' + doneCopy,
    'Copy all filter with plain-text date groups');
  check(popupDoc.getElementById('status').textContent === 'Скопировано', 'Copy reports success');
  popup.contentWindow.copyFailsForTest = true;
  popupDoc.getElementById('copy').click();
  await waitFor(() => popupDoc.getElementById('status').classList.contains('error'), 'Show clipboard error');
  popup.contentWindow.copyFailsForTest = false;
  popupDoc.querySelector('input').click();
  await waitFor(() => !selection().disabled && storedForTest[offlineKey][0].done === true,
    'Popup saves completion through background without sender.tab');
  popup.remove();
  popupDoc = await openPopup();
  await waitFor(() => !roundingInput().matches(':disabled'), 'Reload saved grade setting in a fresh popup');
  check(roundingInput().value === '0,70', 'Shared threshold persists after popup reopening');
  check(selection().value === offlineKey && popupDoc.querySelectorAll('.task').length === 0 &&
    popupDoc.getElementById('copy').disabled, 'Reopening popup remembers learner, defaults to todo, and disables empty copy');
  popupDoc.querySelector('[data-filter="all"]').click();
  check(popupDoc.querySelectorAll('input:checked').length === 2, 'Completion survives popup reopening');
  check(popupDoc.querySelector('footer a').href === 'https://dnevnik2.petersburgedu.ru/schedule' &&
    popupDoc.querySelector('footer a').target === '_blank', 'Popup links to diary for new homework');

  learnerName.textContent = 'Ученик Офлайн';
  document.body.append(fixture);
  history.pushState({}, '', '/schedule');
  checkViewForTest();
  await waitFor(() => popupDoc.getElementById('learner-name').textContent === 'Ученик Офлайн' &&
    popupDoc.getElementById('learner-hint').hidden, 'Load full name without opening diary panel');
  check(panel().shadowRoot.querySelector('.panel').hidden,
    'Full name is captured with diary panel closed');
  panel().shadowRoot.querySelector('.launch').click();
  await waitFor(() => panel().shadowRoot.querySelector('.done').textContent.includes('2') &&
    selection().selectedOptions[0].textContent === 'Ученик Офлайн', 'Register real name for existing unnamed list');
  panel().shadowRoot.querySelector('.done').click();
  check(panel().shadowRoot.querySelectorAll('.task').length === 2, 'Site panel sees tasks marked in popup');
  panel().shadowRoot.querySelector('input').click();
  await waitFor(() => !selection().disabled && popupDoc.querySelectorAll('input:checked').length === 1,
    'Site completion changes update open popup');
  popupDoc.querySelector('input').click();
  await waitFor(() => panel().shadowRoot.querySelector('.done').textContent.includes('2') &&
    !selection().disabled, 'Popup completion changes update open site panel');
  selection().value = [...selection().options].find(option => option.textContent === 'Другой Ученик').value;
  selection().dispatchEvent(new Event('change'));
  await waitFor(() => !selection().disabled && popupDoc.getElementById('copy').disabled, 'Switch to empty learner');
  check(popupDoc.querySelectorAll('.task').length === 0 && storedForTest[offlineKey].every(task => task.done),
    'Learner selection keeps saved lists separate');
  const otherLearnerKey = [...selection().options].find(option => option.textContent === 'Тестовый Ученик').value;
  const otherLearnerTasks = JSON.stringify(storedForTest[otherLearnerKey]);
  check(popupDoc.getElementById('clear-completed').disabled, 'Empty learner cannot clear completed tasks');
  selection().value = offlineKey;
  selection().dispatchEvent(new Event('change'));
  await waitFor(() => !selection().disabled && popupDoc.querySelectorAll('.task').length === 2, 'Return to learner before clearing');
  popupDoc.querySelector('input').click();
  await waitFor(() => !selection().disabled && !storedForTest[offlineKey][0].done, 'Keep one pending task before clearing');
  popupDoc.getElementById('clear-completed').click();
  check(popupDoc.getElementById('delete-dialog').open &&
    popupDoc.getElementById('delete-summary').textContent.includes('Ученик Офлайн') &&
    popupDoc.getElementById('delete-summary').textContent.includes('1') &&
    popupDoc.getElementById('delete-warning').textContent.includes('недоступны'),
    'Deletion confirmation identifies learner and count and warns about unavailable data');
  popupDoc.querySelector('#delete-dialog button[value="cancel"]').click();
  await waitFor(() => !popupDoc.getElementById('delete-dialog').open, 'Cancel deletion');
  check(storedForTest[offlineKey].every(task => !task.deleted), 'Cancel keeps completed homework available');
  function confirmDeletion() {
    popupDoc.getElementById('clear-completed').click();
    popupDoc.getElementById('confirm-delete').click();
  }
  failStorageWriteForTest = true;
  confirmDeletion();
  await waitFor(() => !selection().disabled && popupDoc.getElementById('status').classList.contains('error'), 'Report failed deletion');
  check(storedForTest[offlineKey].length === 2 && storedForTest[offlineKey].every(task => !task.deleted) &&
    !storedForTest['deleted:' + offlineKey],
    'Failed deletion preserves tasks and does not record fingerprints');
  confirmDeletion();
  await waitFor(() => !selection().disabled && storedForTest[offlineKey].some(task => task.deleted), 'Delete completed tasks from popup');
  check(storedForTest[offlineKey][0].id === 'offline-russian' && !storedForTest[offlineKey][0].done &&
    storedForTest[offlineKey].length === 2 && storedForTest[offlineKey][1].deleted &&
    JSON.stringify(storedForTest[otherLearnerKey]) === otherLearnerTasks &&
    popupDoc.getElementById('clear-completed').disabled,
    'Clearing marks completed records deleted and keeps pending tasks and other learners intact');
  popupDoc.getElementById('copy').click();
  await waitFor(() => popup.contentWindow.copiedForTest === todoCopy, 'Deleted tasks are excluded from copied text');
  const deletedMark = await window.popupRequestForTest({type:'mark', key:offlineKey, id:'offline-math', done:false});
  check(Boolean(deletedMark.error), 'Deleted task cannot be marked through the visible-list API');
  check(storedForTest['deleted:' + offlineKey].length === 1 &&
    /^[a-f0-9]{64}$/.test(storedForTest['deleted:' + offlineKey][0]),
    'Deleted homework is remembered by a local SHA-256 fingerprint');
  await waitFor(() => panel().shadowRoot.querySelector('.done').textContent.includes('0'),
    'Deletion updates site panel');
  await chrome.runtime.sendMessage({type:'import', key:offlineKey,
    tasks:[offlineTasks[1], {...offlineTasks[1], id:'offline-math-duplicate'}]});
  await waitFor(() => !selection().disabled, 'Finish repeated import after deletion');
  check(storedForTest[offlineKey].length === 2 && popupDoc.querySelectorAll('.task').length === 1,
    'Deleted homework stays hidden even with a different source lesson ID');
  await chrome.runtime.sendMessage({type:'import', key:offlineKey,
    tasks:[{...offlineTasks[1], description:'Решить задачу 124'}]});
  await waitFor(() => !selection().disabled && popupDoc.querySelectorAll('.task').length === 2, 'Load teacher change after deletion');
  check(storedForTest[offlineKey].some(task => task.description === 'Решить задачу 124' && !task.done),
    'Changed homework is imported as a new pending task');
  check(storedForTest[offlineKey].some(task => task.deleted && task.description === 'Решить задачу 123'),
    'Teacher edit preserves deleted original for restoration');
  for (const task of storedForTest[offlineKey].filter(task => !task.deleted)) {
    await chrome.runtime.sendMessage({type:'mark', key:offlineKey, id:task.id, done:true});
  }
  await waitFor(() => !selection().disabled && popupDoc.querySelectorAll('input:checked').length === 2, 'Complete remaining tasks');
  confirmDeletion();
  await waitFor(() => !selection().disabled && storedForTest[offlineKey].every(task => task.deleted), 'Clear all completed tasks');
  popup.remove();
  popupDoc = await openPopup();
  check(selection().value === offlineKey && popupDoc.querySelectorAll('.task').length === 0 &&
    popupDoc.getElementById('copy').disabled && popupDoc.getElementById('clear-completed').disabled &&
    !popupDoc.getElementById('restore-deleted').hidden &&
    popupDoc.getElementById('learner-name').textContent === 'Ученик Офлайн',
    'Reopening hides deleted tasks and offers restoration');
  popupDoc.getElementById('restore-deleted').click();
  await waitFor(() => !selection().disabled && popupDoc.querySelectorAll('.task').length === 3, 'Restore deleted homework');
  check(storedForTest[offlineKey].every(task => !task.deleted && task.done) &&
    storedForTest['deleted:' + offlineKey].length === 0 && popupDoc.getElementById('restore-deleted').hidden &&
    popupDoc.querySelector('[data-filter="done"]').getAttribute('aria-pressed') === 'true',
    'Restoration returns original and edited homework to Done and clears suppression fingerprints');
  confirmDeletion();
  await waitFor(() => !selection().disabled && storedForTest[offlineKey].every(task => task.deleted),
    'Hide homework before learner identity migration');
  learnerName.setAttribute('data-learner-id', 'stable-full-name-test');
  await waitFor(() => selection().options.length > 0 && [...selection().options].some(option =>
    option.textContent === 'Ученик Офлайн' && option.value !== offlineKey), 'Register stable learner identifier');
  selection().value = [...selection().options].find(option =>
    option.textContent === 'Ученик Офлайн' && option.value !== offlineKey).value;
  selection().dispatchEvent(new Event('change'));
  await waitFor(() => !selection().disabled, 'Select learner with stable identifier');
  const fullName = 'Константинопольский-Иванов Александр Александрович-Константинович';
  learnerName.textContent = fullName;
  await waitFor(() => !selection().disabled && popupDoc.getElementById('learner-name').textContent === fullName,
    'Full name updates even when learner identifier stays the same');
  const nameElement = popupDoc.getElementById('learner-name');
  check(nameElement.getBoundingClientRect().height > parseFloat(popup.contentWindow.getComputedStyle(nameElement).lineHeight),
    'Long learner full name wraps instead of being clipped');
  const migratedKey = selection().value;
  await chrome.runtime.sendMessage({type:'import', key:migratedKey, tasks:[offlineTasks[0]]});
  await waitFor(() => !selection().disabled, 'Refresh migrated learner after deletion');
  check(storedForTest[migratedKey].every(task => task.deleted) &&
    storedForTest['deleted:' + migratedKey].length === 3 && popupDoc.querySelectorAll('.task').length === 0,
    'Learner identity migration preserves deletion flags and suppression fingerprints');
  check(backgroundListener({type:'learners'}, {id:'test-extension', url:'https://example.com'}, () => {}) !== true,
    'Reject messages from untrusted pages without a tab');
  check(backgroundListener({type:'import', key:offlineKey, tasks:[]},
    {id:'test-extension', url:chrome.runtime.getURL('popup.html')}, () => {}) !== true,
    'Popup cannot import diary tasks');
  popup.remove();
  fixture.remove();
  history.pushState({}, '', '/profile');
  checkViewForTest();

  const result = document.createElement('pre');
  result.id = 'test-result';
  result.textContent = JSON.stringify({passed: checks});
  document.body.append(result);
})().catch(error => {
  const result = document.createElement('pre');
  result.id = 'test-result';
  result.textContent = JSON.stringify({error: error.stack});
  document.body.append(result);
});`;
const server = createServer((req, res) => {
  if (['/popup.js', '/popup.css', '/grade-rounding.js'].includes(req.url)) {
    res.setHeader('Content-Type', req.url.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8');
    res.end(readFileSync(new URL(req.url.slice(1), root)));
    return;
  }
  if (req.url === '/popup.html') {
    const mock = '<script>' +
      'window.chrome = {runtime:{sendMessage:message => parent.popupRequestForTest(message)},storage:parent.chrome.storage};' +
      'window.copiedForTest = "";' +
      'Object.defineProperty(navigator, "clipboard", {value:{async writeText(text) {' +
      'if (window.copyFailsForTest) throw new Error("Clipboard unavailable");' +
      'window.copiedForTest = text;}}});' +
      '</script>';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(readFileSync(new URL('popup.html', root), 'utf8').replace('<script src="popup.js" defer></script>',
      mock + '<script src="popup.js" defer></script>'));
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const frame = req.url === '/frame';
  const script = code => '<script>' + code + '</script>';
  res.end('<!doctype html><html><head><style>' + styles + '</style></head><body>' + (frame ? '<list-events><div style="width:200px;height:100px">Урок</div></list-events>' : '') +
    script(setup) + scripts.map(script).join('') +
    script('window.homeworkDiaryForTest = homeworkDiary;') + (frame ? '' : script(suite)) + '</body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const profile = mkdtempSync(join(tmpdir(), 'petedu-chrome-'));
let browser;
let connection;
let browserConnection;
function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.addEventListener('open', () => resolve(socket), {once:true});
    socket.addEventListener('error', reject, {once:true});
  });
}
let nextId = 0;
function rpc(socket, method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => { socket.removeEventListener('message', listener); reject(new Error('CDP timeout: ' + method)); }, 10000);
    function listener(event) {
      const response = JSON.parse(event.data);
      if (response.id !== id) return;
      clearTimeout(timeout);
      socket.removeEventListener('message', listener);
      if (response.error) reject(new Error(JSON.stringify(response.error)));
      else resolve(response.result);
    }
    socket.addEventListener('message', listener);
    socket.send(JSON.stringify({id, method, params}));
  });
}
try {
  const executable = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = spawn(executable, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank'
  ], {stdio:['ignore','ignore','pipe']});
  const address = await new Promise((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error('Chrome did not start')), 15000);
    browser.once('error', error => {clearTimeout(timeout); reject(error);});
    browser.stderr.on('data', chunk => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {clearTimeout(timeout); resolve(match[1]);}
    });
  });
  browserConnection = await connect(address);
  const {targetId} = await rpc(browserConnection, 'Target.createTarget', {
    url:'http://127.0.0.1:' + server.address().port + '/schedule'
  });
  const targets = await (await fetch('http://' + new URL(address).host + '/json/list')).json();
  connection = await connect(targets.find(target => target.id === targetId).webSocketDebuggerUrl);
  let result;
  for (let attempt = 0; attempt < 300; attempt++) {
    const response = await rpc(connection, 'Runtime.evaluate', {
      expression: 'document.getElementById("test-result")?.textContent', returnByValue:true
    });
    result = response.result.value;
    if (result) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!result) throw new Error('Browser did not finish the checks');
  const parsed = JSON.parse(result);
  if (parsed.error) throw new Error(parsed.error);
  console.log(JSON.stringify(parsed));
} finally {
  connection?.close();
  browserConnection?.close();
  if (browser && browser.exitCode === null) {
    const ended = new Promise(resolve => browser.once('exit', resolve));
    browser.kill();
    await ended;
  }
  server.close();
  rmSync(profile, {recursive:true, force:true, maxRetries:5, retryDelay:200});
}
