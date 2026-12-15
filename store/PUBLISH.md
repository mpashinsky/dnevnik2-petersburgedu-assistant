# Публикация в Chrome Web Store

Пакет подготовлен локально; в Chrome Web Store он ещё не загружен и на проверку не отправлен.

Контакт: mpashinsky@gmail.com. Аккаунт разработчика уже зарегистрирован — по подтверждению владельца.

## Материалы

- `dist/petersburgedu-homework-1.0.2.zip` содержит пакет расширения с manifest.json в корне.
- `petersburgedu-homework/icons/icon-128.png`: иконка магазина 128×128.
- `store/screenshots/01-homework.png`: крупное окно ДЗ с ФИО, галочками, вложением и кнопками управления.
- `store/screenshots/02-averages.png`: фрагмент таблицы со средними и округлёнными оценками и указанием порога округления.
- `store/screenshots/03-copy.png`: текст из кнопки «Скопировать список» с датами и пометками «(сделано)».
- `store/screenshots/04-delete-confirmation.png`: подтверждение удаления с ФИО и количеством заданий.
- `store/screenshots/05-diary.png`: общий вид дневника с расписанием и открытой панелью ДЗ на демонстрационных данных.
- `store/promo-440x280.png`: дополнительный рекламный блок.
- `store/listing-ru.txt`: название, описание и контакт.
- `store/privacy-practices.txt`: назначение, обоснование разрешений, обработка данных.
- `store/review-instructions.txt`: инструкция для проверяющих.
- `PRIVACY.md`: читаемая политика конфиденциальности в публичном репозитории.
- `docs/privacy-policy.html`: HTML-версия политики для отдельного хостинга.

## Порядок

1. После push проверить политику без входа в аккаунт: https://github.com/mpashinsky/dnevnik2-petersburgedu-assistant/blob/main/PRIVACY.md. Этот адрес можно указать в кабинете. GitHub Pages для читаемой Markdown-страницы не требуется.
2. Открыть https://chrome.google.com/webstore/devconsole и выбрать нужного издателя.
3. Нажать Add new item / Новый элемент и загрузить ZIP из `dist`.
4. В Store listing вставить подробное описание, выбрать русский язык и подходящую образовательную категорию, загрузить иконку и скриншоты.
5. В Privacy practices указать назначение, разрешение storage и обработку данных по подготовленному файлу. Не заявлять отсутствие обработки: имя ученика и содержимое сайта используются локально. Вставить публичный URL политики.
6. В Test instructions вставить инструкцию; при наличии выделенного демонстрационного аккаунта указать его только в закрытом поле кабинета. Функции требуют входа в дневник; тестовый доступ пока не подготовлен.
7. В Distribution выбрать желаемую видимость и страны. Для общей доступности используется Public. Проверить настройки в кабинете перед отправкой.
8. Нажать Submit for review. Google проверяет расширение; загрузка ZIP сама по себе не публикует его. Можно выбрать ручную публикацию после проверки.

## Обновление существующего расширения

1. Повысить версию в `petersburgedu-homework/manifest.json`, обновить номер версии и список изменений в README.
2. Собрать ZIP командой `python3 tools/build-store-package.py`.
3. Открыть существующую карточку расширения в кабинете разработчика. На вкладке Package нажать Upload New Package и загрузить новый ZIP из `dist`.
4. Нажать Submit for Review. Для публикации сразу после одобрения оставить включённой автоматическую публикацию.

Порядок обновления описан в [документации Chrome Web Store](https://developer.chrome.com/docs/webstore/update).

## Повторная сборка

ZIP, скриншоты и промоизображение генерируются локально и исключены из Git. После клонирования репозитория создайте их командами ниже. Иконки расширения остаются в Git, поскольку указаны в manifest.json.

Пять скриншотов имеют размер 1280×800. Четыре крупных плана рендерятся в окне 640×400 с двойной плотностью пикселей для читаемости текста в магазине. Общий вид дневника снимается в окне 1280×800 и показывает расположение панели рядом с расписанием. Используются текущие файлы окна расширения, панели ДЗ и расчёта средних оценок с демонстрационными данными.

```sh
python3 tools/build-store-package.py
node tools/render-store-assets.mjs
```

Проверка поведения: `node tests/extension-smoke.mjs`.

## Источники требований

- [Подготовка и ZIP](https://developer.chrome.com/docs/webstore/prepare)
- [Публикация](https://developer.chrome.com/docs/webstore/publish)
- [Изображения](https://developer.chrome.com/docs/webstore/images)
- [Privacy practices](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)
- [Даже локальная обработка должна быть раскрыта](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
- [Инструкции для проверки](https://developer.chrome.com/docs/webstore/cws-dashboard-test-instructions)
