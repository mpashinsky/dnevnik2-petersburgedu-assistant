import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const extension = new URL('petersburgedu-homework/', root);
const store = new URL('store/', root);
mkdirSync(new URL('screenshots/', store), { recursive: true });
const read = file => readFileSync(new URL(file, extension), 'utf8');
const key = 'homework:' + createHash('sha256').update('learner:demo').digest('hex');
const tasks = [
  { id: 'demo-russian', subject: 'Русский язык', dueDate: '2026-12-11',
    description: 'Упражнение 45. Выделить орфограммы.', attachments: [{ name: 'Задание.pdf', url: '' }], done: false },
  { id: 'demo-math', subject: 'Математика', dueDate: '2026-12-10',
    description: 'Решить задания № 12 и 13.', attachments: [], done: true },
  { id: 'demo-history', subject: 'История', dueDate: '2026-12-09',
    description: 'Повторить определения.', attachments: [], done: true, deleted: true }
];
const saved = {
  [key]: tasks,
  'homework:learners': { [key]: 'Иванов Алексей Сергеевич' },
  'homework:selection': key
};
// Use the production popup and background with local demonstration data.
const setup = [
  'const listeners = new Set();',
  'let handler;',
  'window.chrome = {',
  '  runtime: {',
  '    id: "store-preview",',
  '    getURL(path) { return "chrome-extension://store-preview/" + path; },',
  '    onMessage: { addListener(fn) { handler = fn; } },',
  '    sendMessage(message) {',
  '      return new Promise(resolve => handler(message,',
  '        {id:"store-preview", url:chrome.runtime.getURL("popup.html")}, resolve));',
  '    }',
  '  },',
  '  storage: {',
  '    onChanged: { addListener(fn) { listeners.add(fn); }, removeListener(fn) { listeners.delete(fn); } },',
  '    local: {',
  '      async get(keys) {',
  '        if (keys === null) return structuredClone(saved);',
  '        return structuredClone(Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(key => [key, saved[key]])));',
  '      },',
  '      async set(values) {',
  '        const changes = {};',
  '        for (const [key, value] of Object.entries(values)) {',
  '          changes[key] = {oldValue:saved[key], newValue:structuredClone(value)};',
  '          saved[key] = structuredClone(value);',
  '        }',
  '        for (const fn of listeners) fn(changes, "local");',
  '      }',
  '    }',
  '  }',
  '};',
  'Object.defineProperty(navigator, "clipboard", {value:{async writeText(text) { window.copiedText = text; }}});',
  read('background.js')
].join('\n');

const previewCss = [
  '* { box-sizing: border-box; }',
  'body { margin: 0; width: 640px; height: 400px; overflow: hidden; color: #19313a; background: #eaf3ef; font: 14px/1.45 system-ui, sans-serif; }',
  '.preview { display: grid; grid-template-columns: 220px 420px; height: 400px; }',
  'aside { padding: 22px 18px; display: flex; flex-direction: column; }',
  '.brand { display: flex; align-items: center; gap: 8px; margin-bottom: 30px; font-size: 15px; font-weight: 650; }',
  '.brand img { width: 30px; height: 30px; }',
  'aside h1 { margin: 0 0 18px; font-size: 27px; line-height: 1.15; letter-spacing: -.5px; }',
  'aside p { margin: 0; font-size: 15px; color: #405d56; }',
  '.demo { margin-top: auto; font-size: 11px; color: #536e65; }',
  '.popup-frame { display: block; width: 420px; height: 400px; border: 0; background: white; box-shadow: -2px 0 18px #19313a14; }',
  '.copy-page { padding: 20px 24px; }',
  '.copy-page h1, .grades-page h1 { margin: 0 0 5px; font-size: 23px; line-height: 1.2; }',
  '.copy-page > p { margin: 0 0 18px; color: #405d56; }',
  '.copy-page pre { margin: 0; padding: 20px; border: 1px solid #bfd5cd; border-radius: 9px; background: white; font: 14px/1.65 system-ui, sans-serif; white-space: pre-wrap; overflow-wrap: anywhere; }',
  '.copy-page .demo { margin-top: 15px; }',
  '.copy-page iframe { position: absolute; left: -1000px; top: 0; width: 420px; height: 600px; border: 0; }',
  '.grades-page { padding: 20px 24px; background: #fff; }',
  '.grades-page > p { margin: 5px 0 18px; color: #52666b; }',
  '.date-grid { display: grid; grid-template-columns: 224px 1fr; border: 1px solid #e1e9e5; border-radius: 6px; overflow: hidden; }',
  '.date-grid__table { width: 100%; table-layout: fixed; border-collapse: collapse; }',
  '.date-grid__table th { height: 42px; padding: 8px; background: #f1f7f4; color: #52666b; font-size: 12px; font-weight: 500; border-bottom: 1px solid #e1e9e5; }',
  '.date-grid__table td { height: 54px; padding: 10px 12px; border-bottom: 1px solid #e8efeb; font-size: 16px; }',
  '.date-grid__table tr:last-child td { border-bottom: 0; }',
  '.date-grid__container_position_left th { text-align: left; padding-left: 12px; }',
  '.date-grid__cell_type_row-name { color: #4759da; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
  '.date-grid__container_position_middle td { text-align: center; border-left: 1px solid #e8efeb; }',
  '.estimate-cell { display: flex; justify-content: center; align-items: center; gap: 8px; }',
  '.estimate_view_danger { color: #d52d3a; }',
  '.estimate_view_severe-warning { color: #ce6500; }',
  '.estimate_view_warning { color: #b39308; }',
  '.estimate_view_success { color: #19903a; }',
  '.estimate_view_default { color: #52666b; }',
  '.grades-page .demo { margin-top: 14px; }'
].join('\n');

const screenshots = [
  { route: '/preview/homework', file: 'screenshots/01-homework.png',
    title: 'ДЗ по значку расширения', caption: 'ФИО, задания и галочки — даже при закрытом дневнике.' },
  { route: '/estimate', file: 'screenshots/02-averages.png' },
  { route: '/preview/copy', file: 'screenshots/03-copy.png' },
  { route: '/preview/delete', file: 'screenshots/04-delete-confirmation.png',
    title: 'Удаление заданий', caption: 'Подтверждение с ФИО и количеством выполненных заданий.' },
  { route: '/preview/restore', file: 'screenshots/05-restore.png',
    title: 'Можно восстановить', caption: 'Удалённые задания возвращаются в «Сделано» с галочками.' }
];

function popupPreview(entry) {
  return '<div class="preview"><aside><div class="brand"><img src="/icon.svg" alt="">Дневник СПб</div>' +
    '<h1>' + entry.title + '</h1><p>' + entry.caption + '</p>' +
    '<div class="demo">Демонстрационные данные</div></aside>' +
    '<iframe class="popup-frame" src="/extension/popup.html?view=' + entry.route.split('/').pop() +
    '" title="Окно расширения"></iframe></div>';
}

function copyPreview() {
  return '<main class="copy-page"><h1>Скопировать и отправить</h1>' +
    '<p>Задания с датами и отметками выполнения</p><pre id="copied-list"></pre>' +
    '<div class="demo">Текст из кнопки «Скопировать список» · Демонстрационные данные</div>' +
    '<iframe src="/extension/popup.html" title="Окно расширения"></iframe></main>';
}

function gradeCell(values) {
  const views = { 1: 'danger', 2: 'danger', 3: 'severe-warning', 4: 'warning', 5: 'success' };
  return '<td class="date-grid__cell_type_estimate"><feature-estimate-cell><div class="estimate-cell">' +
    values.map(value => '<feature-estimate><div class="estimate estimate_theme_colour estimate_view_' +
      (views[value] || 'default') + '"><span class="estimate__value">' + value +
      '</span></div></feature-estimate>').join('') + '</div></feature-estimate-cell></td>';
}

function gradesPreview() {
  const names = ['Биология', 'Математика', 'Русский язык', 'История'];
  const grades = [
    [[5], [4], [5], [4]],
    [[3], [4, 2], [4], [3]],
    [[4], [5], [4], [5]],
    [[4], [5], [4], [4]]
  ];
  return '<main class="grades-page"><h1>Средние оценки рядом с предметом</h1>' +
    '<p>Фрагмент страницы «Отметки» · II четверть</p><div class="date-grid">' +
    '<div class="date-grid__container_position_left"><table class="date-grid__table"><thead><tr><th>Предметы / среднее</th></tr></thead><tbody>' +
    names.map(name => '<tr><td class="date-grid__cell_type_row-name" title="' + name + '">' + name + '</td></tr>').join('') +
    '</tbody></table></div><div class="date-grid__container_position_middle"><table class="date-grid__table"><thead><tr>' +
    ['01 дек', '02 дек', '03 дек', '04 дек'].map(day => '<th>' + day + '</th>').join('') +
    '</tr></thead><tbody>' + grades.map(row => '<tr>' + row.map(gradeCell).join('') + '</tr>').join('') +
    '</tbody></table></div></div><div class="demo">Демонстрационные данные · Расчёт по числовым оценкам за период</div></main>';
}

function promoPreview() {
  return '<style>body{width:440px;height:280px;background:radial-gradient(circle at 75% 30%,#237f6c,#0c433c)}' +
    '.book{position:absolute;width:252px;height:252px;left:94px;top:14px}' +
    '.mark{position:absolute;right:38px;top:55px;background:white;color:#22a447;padding:10px 16px;border-radius:13px;font-size:30px;font-weight:750;box-shadow:0 8px 24px #052b342c}' +
    '.task{position:absolute;left:30px;bottom:50px;border:1px solid #8bb7a9;background:#fcfffe;border-radius:9px;padding:9px 13px;color:#12584e;box-shadow:0 8px 24px #052b342c;font-size:25px}' +
    '.line{display:inline-block;width:45px;border-top:4px solid #8fb9ab;vertical-align:middle;margin-left:8px}</style>' +
    '<img class="book" src="/icon.svg" alt=""><div class="mark">4,67</div><div class="task">✓<span class="line"></span></div>';
}

const server = createServer((req, res) => {
  const requestURL = new URL(req.url, 'http://localhost');
  const path = requestURL.pathname;
  if (path === '/icon.svg') {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end(readFileSync(new URL('icon.svg', store)));
    return;
  }
  if (path === '/extension/popup.css' || path === '/extension/popup.js') {
    res.setHeader('Content-Type', path.endsWith('.css') ? 'text/css' : 'text/javascript');
    res.end(read(path.split('/').pop()));
    return;
  }
  res.setHeader('Content-Type', 'text/html;charset=utf-8');
  if (path === '/extension/popup.html') {
    const data = structuredClone(saved);
    if (requestURL.searchParams.get('view') === 'restore') {
      data[key].find(task => task.id === 'demo-math').done = false;
    }
    const bootstrap = 'const saved = ' + JSON.stringify(data) + ';\n' + setup;
    res.end(read('popup.html').replace('<head>', '<head><script>' + bootstrap + '</script>'));
    return;
  }
  const entry = screenshots.find(entry => entry.route === path);
  if (!entry && path !== '/promo') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  let content = promoPreview();
  let extra = '';
  if (path === '/estimate') {
    content = gradesPreview();
    extra = '<style>' + read('grades.css') + '</style><script>' + read('grades.js') + '</script>';
  } else if (path === '/preview/copy') content = copyPreview();
  else if (entry) content = popupPreview(entry);
  res.end('<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>' + previewCss +
    '</style></head><body>' + content + extra + '</body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

let sequence = 0;
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  return socket;
}

function rpc(socket, method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => {
      socket.removeEventListener('message', listener);
      reject(new Error('CDP timeout: ' + method));
    }, 15000);
    function listener(event) {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      clearTimeout(timer);
      socket.removeEventListener('message', listener);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    }
    socket.addEventListener('message', listener);
    socket.send(JSON.stringify({ id, method, params }));
  });
}

const profile = mkdtempSync(join(tmpdir(), 'petedu-store-'));
let browser;
let control;
const sockets = [];
try {
  browser = spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start')), 15000);
    browser.once('error', error => { clearTimeout(timer); reject(error); });
    browser.stderr.on('data', chunk => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
  });
  control = await connect(address);
  const entries = [...screenshots, { route: '/promo', file: 'promo-440x280.png' }];
  for (const entry of entries) {
    const { targetId } = await rpc(control, 'Target.createTarget', { url: 'about:blank' });
    const targets = await (await fetch('http://' + new URL(address).host + '/json/list')).json();
    const socket = await connect(targets.find(target => target.id === targetId).webSocketDebuggerUrl);
    sockets.push(socket);
    const promo = entry.route === '/promo';
    // At 640x400 in the store, one CSS pixel remains one displayed pixel.
    await rpc(socket, 'Emulation.setDeviceMetricsOverride', {
      width: promo ? 440 : 640, height: promo ? 280 : 400, deviceScaleFactor: promo ? 1 : 2, mobile: false
    });
    await rpc(socket, 'Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + entry.route });
    async function evaluate(expression) {
      const result = await rpc(socket, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    }
    async function until(expression) {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (await evaluate(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error('Preview did not become ready: ' + entry.route);
    }
    await until('document.readyState === "complete"');
    if (entry.route === '/estimate') {
      await until('document.querySelectorAll("[data-petedu-average]").length === 4');
      const averages = await evaluate('[...document.querySelectorAll("[data-petedu-average]")].map(cell => cell.getAttribute("data-petedu-average"))');
      if (averages.join(',') !== '4,50,3,20,4,50,4,25') throw new Error('Unexpected demonstration averages');
    } else if (!promo) {
      await until('!!document.querySelector("iframe").contentDocument?.querySelector("#learner-name")?.textContent && document.querySelector("iframe").contentDocument.querySelector("#tasks").getAttribute("aria-busy") === "false"');
      await evaluate('window.popup = document.querySelector("iframe").contentWindow; true');
      if (entry.route === '/preview/copy') {
        await evaluate('popup.document.querySelector("[data-filter=all]").click(); popup.document.getElementById("copy").click()');
        await until('!!popup.copiedText');
        await evaluate('document.getElementById("copied-list").textContent = popup.copiedText; true');
      } else if (entry.route === '/preview/delete') {
        await evaluate('popup.document.getElementById("clear-completed").click()');
        await until('popup.document.getElementById("delete-dialog").open');
      } else if (entry.route === '/preview/restore') {
        await evaluate('popup.document.getElementById("restore-deleted").click()');
        await until('popup.document.getElementById("status").textContent.includes("восстановлены") && popup.document.querySelectorAll("#tasks .task").length === 1');
      }
      await evaluate('popup.document.fonts.ready.then(() => true)');
      const clipped = await evaluate('document.querySelector("aside h1") && document.querySelector("aside h1").scrollWidth > document.querySelector("aside h1").clientWidth');
      if (clipped) throw new Error('Screenshot heading is clipped: ' + entry.route);
    }
    await evaluate('document.fonts.ready.then(() => true)');
    await new Promise(resolve => setTimeout(resolve, 150));
    const shot = await rpc(socket, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(new URL(entry.file, store), Buffer.from(shot.data, 'base64'));
    console.log('Created store/' + entry.file);
    socket.close();
    sockets.pop();
    await rpc(control, 'Target.closeTarget', { targetId });
  }
} finally {
  for (const socket of sockets) socket.close();
  control?.close();
  if (browser && browser.exitCode === null) {
    const ended = new Promise(resolve => browser.once('exit', resolve));
    browser.kill();
    await ended;
  }
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
