# Техническая спецификация для разработки Chrome-расширения (Дневник «Петербургское образование»)

## 1. Общая информация о целевом ресурсе
- **Домен:** `dnevnik2.petersburgedu.ru`
- **Целевой раздел (URL):** `https://dnevnik2.petersburgedu.ru/schedule` (вкладка «Уроки» / «Расписание»)
- **Технологический стек фронтенда:** Angular (используются атрибуты инкапсуляции стилей вида `_ngcontent-axi-...`, зоны отслеживания событий `Zone.js`, кастомные веб-компоненты).
- **Архитектура страницы:** Микрофронтенд / встраиваемый модуль внутри `iframe` (или изолированного контекста). При разработке расширения в `manifest.json` для `content_scripts` рекомендуется указывать `"all_frames": true`, чтобы скрипт гарантированно запускался внутри фрейма с сеткой расписания.

---

## 2. Структура DOM и ключевые селекторы

### 2.1. Сетка расписания и колонки дней недели
- Расписание сверстано **не через стандартный HTML-тег `<table>`**, а через блочную сетку (`<div>` / CSS Grid / Flexbox).
- **Шапка дней недели:** Заголовки колонок имеют формат:
  `Понедельник 16.11.26`, `Вторник 17.11.26`, `Среда 18.11.26`, `Четверг 19.11.26`, `Пятница 20.11.26`, `Суббота 21.11.26`.
- **Сопоставление урока с днем недели:** В DOM карточки уроков могут идти не в строгой иерархии внутри колонки дня. Самый надежный способ привязать карточку урока к дню недели — сравнение горизонтальных координат `getBoundingClientRect()` (попадание центра карточки `centerX` в интервал `[header.left, header.right]` узкого блока заголовка дня недели шириной `< 350px`).

### 2.2. Карточка урока
- **Контейнер списка событий (внутри целевого фрейма):** кастомный тег `<list-events>`.
- **Внутренняя структура карточки:**
  1. **Название предмета:** Расположено в верхней части карточки до строки с номером урока. Может занимать **1 или 2 строки** (например: `Предметно-практическое обучение`, `Изобразительное искусство`, `Труд (технология)`).
  2. **Номер урока:** Отдельная строка вида `1 урок`, `2 урок` и т. д. (регулярное выражение: `/^\d+\s*урок$/i`).
  3. **Тема урока:** Расположена строками ниже номера урока до блоков `Домашнее задание:` или `Отметки:`. Может отсутствовать (пустая строка) или содержать квадратные скобки (например: `[[Народные художественные промыслы...]]`).
  4. **Блок домашнего задания:**
     - Контейнер: `<div class="schedule-event__homework ...">`
     - Текстовая метка: `Домашнее задание:`
     - **Кнопка открытия ДЗ (иконка книжки):** `<button class="schedule-event__open-button ...">` с вложенным `<svg width="12" height="12">` (иконка открытой книги). Присутствует **только** в тех карточках, где задано ДЗ.
  5. **Блок оценок (опционально):** `<div class="schedule-event__estimates ...">` с текстом вида `Отметки: 5` или `Отметки: Н`.

---

## 3. Механизм подгрузки домашнего задания (ДЗ)

### 3.1. Поведение интерфейса (UI)
- Текст домашнего задания **не присутствует в DOM страницы изначально** — он подгружается асинхронно (ленивая загрузка) только после клика по кнопке `button.schedule-event__open-button` (или по карточке события).
- После нажатия открывается модальное окно (диалог), содержащее заголовок (например, *«Домашнее задание на следующий урок»*), блок *«Описание»* с текстом задания и кнопку закрытия (`<button>` / крестик).
- **Важно для Angular:** Простой `dispatchEvent(new MouseEvent('click'))` может не сработать, если элемент вне области видимости или не прошел полный цикл событий. Перед кликом необходимо вызывать `card.scrollIntoView({ block: 'center', behavior: 'instant' })`, а клик выполнять нативным методом `hwBtn.click()` (либо полным циклом `pointerdown` → `mousedown` → `pointerup` → `mouseup` → `click`).

### 3.2. Альтернативный (рекомендуемый для расширения) способ: перехват API
Поскольку при клике на `button.schedule-event__open-button` фронтенд делает фоновый `Fetch` / `XHR` запрос за JSON-данными урока, в Chrome-расширении гораздо эффективнее и быстрее получать ДЗ **без эмуляции кликов по интерфейсу**:
1. **Перехват сетевых запросов (Page Context Injection):** Внедрить скрипт в контекст страницы (`world: "MAIN"` в Manifest V3), который оборачивает `window.fetch` и `XMLHttpRequest.prototype.open/send`.
2. **Автоматический сбор:**
   - При загрузке страницы расписания перехватывается основной API-ответ со списком всех уроков недели (содержит ID уроков, предметы, темы, оценки и флаги наличия ДЗ).
   - Зная эндпоинт подгрузки деталей урока (который дергается при клике на книжку), расширение может само выполнить параллельные `fetch()`-запросы по ID всех уроков с `credentials: 'include'` (используя текущую сессию пользователя) и получить все домашние задания за **< 1 секунды** вместо последовательного прокликивания UI.

---

## 4. Архитектура Chrome-расширения (Manifest V3)

### Рекомендуемая структура файлов
```text
petersburgedu-helper/
├── manifest.json       # Конфигурация расширения (MV3)
├── background.js       # Service Worker (обработка скачивания файлов, хранение состояния)
├── content.js          # Скрипт парсинга DOM и управления UI (запускается во всех фреймах)
├── interceptor.js      # Опционально: скрипт в world: "MAIN" для перехвата fetch/XHR API
└── popup/
    ├── popup.html      # Интерфейс всплывающего окна расширения (кнопки «Собрать неделю», «Скачать JSON/CSV»)
    └── popup.js        # Логика взаимодействия popup <-> content.js
```

### Пример `manifest.json` (Manifest V3)
```json
{
  "manifest_version": 3,
  "name": "Дневник СПб — Экспорт расписания и ДЗ",
  "version": "1.0.0",
  "description": "Сбор расписания уроков, тем и домашних заданий с портала Петербургское образование",
  "permissions": [
    "activeTab",
    "scripting",
    "downloads",
    "storage"
  ],
  "host_permissions": [
    "https://dnevnik2.petersburgedu.ru/*"
  ],
  "action": {
    "default_popup": "popup/popup.html",
    "default_title": "Собрать уроки и ДЗ"
  },
  "content_scripts": [
    {
      "matches": ["https://dnevnik2.petersburgedu.ru/*"],
      "js": ["content.js"],
      "all_frames": true,
      "run_at": "document_idle"
    }
  ]
}
```

---

## 5. Готовый модуль парсинга DOM для `content.js`

Код ниже объединяет все найденные особенности верстки (поиск карточек, привязка к колонкам дней недели, многострочные предметы, эмуляция клика по `button.schedule-event__open-button` и отслеживание нового модального окна через сравнение DOM до/после клика):

```javascript
async function collectScheduleWithHomework() {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));

    function getAllElementsDeep(root = document) {
        const elements = [];
        const traverse = (node) => {
            if (!node) return;
            if (node.nodeType === Node.ELEMENT_NODE) {
                elements.push(node);
                if (node.shadowRoot) traverse(node.shadowRoot);
            }
            for (const child of (node.children || [])) {
                traverse(child);
            }
        };
        traverse(root);
        return elements;
    }

    const allEls = getAllElementsDeep(document);

    // 1. Сбор заголовков дней недели (узкие блоки колонок)
    const rawHeaders = allEls
        .map(el => {
            const text = (el.innerText || '').split('\n').slice(0, 2).join(' ').replace(/\s+/g, ' ').trim();
            const match = text.match(/^(Понедельник|Вторник|Среда|Четверг|Пятница|Суббота)\s+\d{2}\.\d{2}\.\d{2}/i);
            if (!match) return null;
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.width > 350) return null;
            return { name: match[0], left: rect.left, right: rect.right, width: rect.width };
        })
        .filter(Boolean);

    const dayHeaders = [];
    for (const h of rawHeaders) {
        const existing = dayHeaders.find(d => d.name === h.name);
        if (!existing) dayHeaders.push(h);
        else if (h.width < existing.width) Object.assign(existing, h);
    }

    // 2. Поиск карточек уроков
    const lessonCards = allEls.filter(el => {
        const text = el.innerText?.trim() || '';
        const matches = text.match(/(?:^|\s)\d+\s*урок(?:\s|$)/gi);
        return matches && matches.length === 1 && el.offsetHeight > 35 && el.offsetHeight < 400;
    });

    const uniqueCards = lessonCards.filter(card =>
        !lessonCards.some(other => other !== card && card.contains(other))
    );

    const results = [];

    for (const card of uniqueCards) {
        card.scrollIntoView({ block: 'center', behavior: 'instant' });
        await sleep(50);

        const rect = card.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const matchedDay = dayHeaders.find(d => centerX >= d.left - 15 && centerX <= d.right + 15);
        const dayName = matchedDay ? matchedDay.name : 'Неизвестный день';

        // Подъем до родительского контейнера урока, если кнопка ДЗ вынесена в соседний блок
        let fullCard = card;
        if (fullCard.parentElement && !(fullCard.innerText || '').includes('Домашнее задание')) {
            const p1 = fullCard.parentElement;
            if ((p1.innerText || '').match(/(?:^|\s)\d+\s*урок(?:\s|$)/gi)?.length === 1) {
                fullCard = p1;
            }
        }

        const lines = fullCard.innerText.split('\n').map(l => l.trim()).filter(Boolean);
        const lessonIdx = lines.findIndex(l => /^\d+\s*урок$/i.test(l));

        const lessonNum = lessonIdx !== -1 ? lines[lessonIdx] : '';
        const subject = lessonIdx > 0 ? lines.slice(0, lessonIdx).join(' ') : (lines[0] || '');
        const topicLines = [];
        for (let i = lessonIdx + 1; i < lines.length; i++) {
            if (lines[i].startsWith('Домашнее задание') || lines[i].startsWith('Отметки')) break;
            topicLines.push(lines[i]);
        }
        const topic = topicLines.join(' ');

        let homework = '';

        // 3. Поиск и нажатие кнопки книжки
        const cardDeepEls = getAllElementsDeep(fullCard);
        const hwBtn = cardDeepEls.find(el =>
            el.tagName === 'BUTTON' &&
            (el.classList.contains('schedule-event__open-button') || el.closest('.schedule-event__homework'))
        );

        if (hwBtn) {
            const beforeSet = new Set(getAllElementsDeep(document));
            hwBtn.click();

            let modal = null;
            for (let attempt = 0; attempt < 25; attempt++) {
                await sleep(150);
                const newVisibleEls = getAllElementsDeep(document).filter(el =>
                    !beforeSet.has(el) &&
                    el.offsetHeight > 40 &&
                    el.offsetWidth > 150 &&
                    (el.innerText || '').trim().length > 5
                );
                if (newVisibleEls.length > 0) {
                    modal = newVisibleEls[0];
                    await sleep(250);
                    break;
                }
            }

            if (modal) {
                const modalLines = modal.innerText
                    .split('\n')
                    .map(l => l.trim())
                    .filter(l => l && l !== '×' && l !== 'Закрыть');

                const descIdx = modalLines.findIndex(l => /^Описание:?$/i.test(l));
                if (descIdx !== -1 && modalLines[descIdx + 1]) {
                    homework = modalLines.slice(descIdx + 1).join(' ');
                } else {
                    homework = modalLines.length > 1 ? modalLines.slice(1).join(' ') : modalLines.join(' ');
                }

                const closeBtn = getAllElementsDeep(modal).find(el => el.tagName === 'BUTTON');
                if (closeBtn) closeBtn.click();
                document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, composed: true }));
                await sleep(200);
            }
        }

        results.push({
            day: dayName,
            lesson: lessonNum,
            subject: subject,
            topic: topic,
            homework: homework || null
        });
    }

    return results;
}
```

---

## 6. Подводные камни и рекомендации при разработке
1. **Изоляция `iframe`:** Если расписание загружается внутри `iframe`, клик по кнопке внутри фрейма может открывать модальное окно в **родительском окне (`window.top`)**. В расширении это решается обменом сообщениями через `chrome.runtime.sendMessage` между фреймом расписания и `top`-фреймом (или перехватом API).
2. **Ограничения кириллицы в RegExp:** В JavaScript метасимвол `\b` не работает с кириллическими символами. Для поиска слов вроде `урок` всегда используйте `(?:^|\s)` и `(?:\s|$)`.
3. **Задержки сети:** Портал «Петербургское образование» может отвечать с задержкой 200–600 мс при открытии карточки ДЗ. Вместо фиксированных `sleep()` в расширении лучше использовать `MutationObserver` на `document.body` для мгновенного отлова появления модального окна.
4. **Перехват API (наилучший путь для v2):** Откройте вкладку **Network → Fetch/XHR** в DevTools, нажмите один раз на `button.schedule-event__open-button` и скопируйте URL запроса деталей урока — подставив его в расширение, можно получать все ДЗ без моргания модальных окон на экране.


## 7. Средние оценки на странице /estimate

Разметка подтверждена через DOM действующего сайта:
- `.date-grid` содержит три отдельные таблицы `.date-grid__table`.
- `.date-grid__container_position_left` содержит названия предметов в
  `td.date-grid__cell_type_row-name` с полным именем в атрибуте `title`.
- `.date-grid__container_position_middle` содержит строки ежедневных оценок
  в том же порядке. Оценки лежат внутри `feature-estimate-cell .estimate__value`;
  несколько оценок за день представлены отдельными элементами.
- `.date-grid__container_position_right` содержит итоговую оценку и пропуски;
  его значения не участвуют в вычислении среднего.
- Заголовки таблиц, строки `tfoot` и `.date-grid__row_footer_true` не являются предметами.
- Отдельная разметка `.date-grid__touch-cells` дублирует значения для мобильного
  представления; её нельзя прибавлять к оценкам основной таблицы.

Расширение вычисляет простое арифметическое среднее числовых значений.
Буквы и служебные символы пропускаются. Среднее показывается с двумя знаками
после запятой, рядом в скобках выводится округлённая оценка. При отсутствии
числовых оценок выводится прочерк.
Пересчёт выполняется по DOM без запросов к API и без открытия окон заданий.

Исходное среднее сравнивается с единым порогом округления вверх. Порог 0,50
используется по умолчанию и меняется в окне расширения. Цвет соответствует
оценке в скобках. Расширение берёт его из обычных `.estimate` в стилях сайта
и сохраняет атрибуты инкапсуляции Angular при определении палитры.
