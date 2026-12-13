# Kino Room 2.4.0 — release candidate validation

Проверка рабочей ветки `ux/2.4.0-refresh`. Функциональные и браузерные тесты выполнялись в изолированном Chromium; основной профиль Brave не использовался и не изменялся.

## Изменения UX/UI

- Continue — отдельная основная точка входа; History сохраняет полный список; Watch Later остаётся независимым.
- Popup повторяет три раздела библиотеки и открывается на Continue.
- Заголовок фильма получил постер, fallback и корректное отображение доступных метаданных.
- Название активного источника выводится безопасным текстом; состояния плеера различают ожидание, занятый сторонним содержимым плеер, недоступное управление и ошибку воспроизведения.
- Обычные уведомления находятся рядом с действиями просмотра и не перекрывают страницу.
- Мобильная навигация компактна на ширине 320–420 px и сохраняет доступные названия кнопок; breakpoint учитывает более широкие системные шрифты Linux Chromium.

## Локальные проверки

| Проверка | Результат |
|---|---|
| JavaScript syntax checks | PASS |
| `node tests/test-background.js` | PASS |
| `node tests/test-kinopoisk.js` | PASS |
| `node tests/test-extension.js` | PASS; 320/360/390/768/1280/1920 px, без горизонтального переполнения |
| Toast flow at 390 px | PASS; отдельная регрессия сначала воспроизвела `position: fixed`, затем прошла после исправления |
| Late `document.title` with stale `og:title` | PASS; документальный заголовок имеет приоритет над устаревшим Open Graph значением |
| Library tabs keyboard navigation | PASS; Tab enters the selected tab, Left/Right wrap, Home/End jump, `aria-selected`/roving `tabindex` stay in sync and focus outline is visible |
| `node tests/test-upgrade.js` | PASS; ZIP 2.1.0 → 2.2.0 → 2.3.0 → 2.4.0, тот же extension ID и профиль, все тестовые записи сохранены |
| `node tests/live-smoke.js` | PASS against the extracted release ZIP: Kinopoisk HTTP 200, штатная кнопка, редирект на KinoKino, три источника, библиотека и возврат с тем же iframe; next-film and recommendation cards open separate tabs while the original iframe remains identical |
| `node tests/live-playback.js` | Ограниченный результат; живое воспроизведение не подтверждено, см. ниже |

CI-equivalent setup: `npm.cmd ci` завершился успешно (2 packages, 0 vulnerabilities), `npx.cmd playwright install chromium` завершился успешно, `python -m py_compile tools/package.py tools/create-showcase.py` завершился успешно. Скрипты `npm.cmd run test:background`, `npm.cmd run test:kinopoisk`, `npm.cmd run test:extension`, `python tools/create-showcase.py` и `npm.cmd run package` прошли.

## Живой сайт и ограничения

Живой smoke-тест установленного ZIP обнаружил стороннюю ошибку `removeChild` в динамически загружаемом скрипте `beebounder.com`. Она возникла в коде внешнего сайта; оснований приписывать её Kino Room нет. Ошибка не блокировала навигацию: Kinopoisk HTTP 200, redirect на `fixtyflux.cfd`, три источника, библиотека и обе карточки правой колонки отработали. Встроенный HTML5 video-элемент присутствовал, однако smoke-тест не является доказательством длительного воспроизведения.

Live playback проверен на ZIP 2.4.0 в отдельном профиле. Kinopoisk HTTP 200, редирект на `fixtyflux.cfd`, три источника, штатная кнопка Play была нажата. Однако видео осталось на паузе (`time=0`, `readyState=4`, `decodedFrames=4`); запросы `theatre.stravers.live` завершились тайм-аутами 408 / `net::ERR_ABORTED`. Тот же источник без расширения также не начал воспроизведение: штатная кнопка оказалась перекрыта на уровне страницы, медиаданные не загрузились. Это не доказывает поломку моста Kino Room, но и не позволяет подтвердить живое воспроизведение в этой сессии.

Остальные шаги live-playback прошли: тот же iframe сохранился при открытии/закрытии библиотеки, Escape закрыл библиотеку, альтернативный источник `api.datavex.ws` был распознан как плеер без поддерживаемого внешнего управления. Скрипт live-playback обновлён под новое поведение: следующая часть открывается в новой вкладке, а исходная вкладка обязана сохранить тот же iframe. `libraryDuringPlayback` и устойчивое продвижение времени не подтверждены, поскольку исходный плеер не запустился.

Отдельный smoke-тест подтвердил ещё один UX-дефект: при переходе из правой колонки на другую рекомендацию браузер не восстанавливал прежний iframe через BFCache. Поэтому карточки рекомендаций и следующей части теперь открываются в новой вкладке с `noopener noreferrer`. Вкладка исходного фильма и её iframe остаются нетронутыми; переходы по карточкам внутри библиотеки не менялись.

После расширения компактного breakpoint до 420 px live viewport 390 px сообщает `pageWidth=390`, `viewport=390`, `overflowing=[]`. Детерминированные responsive-тесты проходят на всех шести заданных ширинах без переполнения.

## Архив и публикация

Собран `KinoRoom-2.4.0.zip`: 21 файл, manifest version `2.4.0`, `ZipFile.testzip()` вернул `None`. Архив содержит runtime-файлы, README, обновлённые showcase-изображения и этот validation report.

GitHub Actions workflow [Validate](https://github.com/afkfishka/kino-room/actions/workflows/validate.yml) успешно выполнен на release commit, на который указывает тег `v2.4.0`. Успешны установка зависимостей и Chromium, JavaScript/Python syntax checks, background tests, Kinopoisk browser tests, extension integration tests и сборка архива. Workflow использует `actions/checkout@v7`, `actions/setup-node@v7` и `actions/setup-python@v7`; отдельные шаги позволяют определить конкретный упавший тест.

Коммит `7044296` с UX/UI обновлением интегрирован в `main` через fast-forward; последующие CI, responsive fixes и документация сохранили линейную историю. Ветки `main` и `ux/2.4.0-refresh` синхронизированы; аннотированный тег `v2.4.0` указывает на release commit. Публичный GitHub Release: https://github.com/afkfishka/kino-room/releases/tag/v2.4.0. Asset `KinoRoom-2.4.0.zip` анонимно скачан и проверен; размер и SHA-256 опубликованы в описании Release. В архиве 21 файл, `manifest.json` содержит версию `2.4.0`, `ZipFile.testzip()` вернул `None`; все 21 файла побайтно совпадают с соответствующими blob в Git-теге `v2.4.0`. Проверка имён и содержимого не обнаружила секретов, персональных путей, временных файлов или ненужных артефактов. README, validation report и все пять showcase PNG доступны анонимно (HTTP 200). Размер и SHA-256 намеренно не дублируются в этом отчёте, поскольку сам отчёт входит в ZIP и его включение сделало бы контрольную сумму самоссылочной.
