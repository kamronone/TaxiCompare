# TaxiCompare UZ 🚕
MVP сервиса сравнения такси в Ташкенте. **Гибридный прототип тарифов:** публичный сценарий Uklon и опциональный официальный прогноз Yandex Go. Не гарантированная цена заказа.

## Возможности
- Мобильный интерфейс React + TypeScript, карта Leaflet / OpenStreetMap
- Точки отправления и прибытия: выбор на карте, примеры, поиск адреса, GPS
- Маршрут: расстояние, продолжительность, линия на карте (демо OSRM)
- Список Yandex Go, Uklon, MyTaxi с явным типом цены и источником
- Переход в Yandex Go с координатами маршрута; ссылки на другие сервисы, требующие ручного ввода
- Переключатель русского и узбекского интерфейса

## Запуск API
```bash
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn backend.main:app --reload --port 8000
pytest backend/tests
```

## Запуск frontend
```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```
Открой http://localhost:5173 . Backend API находится на http://localhost:8000 .

## Развёртывание
Frontend: Vercel с **Root Directory** `frontend`, framework Vite, command `npm run build`, output `dist`. Установи `VITE_API_BASE` в URL отдельно развёрнутого HTTPS FastAPI. Backend: Python ASGI-хостинг, startup `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`, `CORS_ORIGINS` укажи свой frontend origin.

## Ограничения MVP
- Nominatim и публичный OSRM здесь использованы **только для прототипа**, не для массового коммерческого трафика. Нужны собственные или коммерческие маршрутизация и геокодирование.
- API агрегаторов (и реальные цены/подача) требуют разрешённых интеграций и коммерческих договорённостей.
- Для заказов переход осуществляется на сайты или в приложения операторов; редиректы и предзаполнение необходимо тестировать на реальных устройствах.
- Полный end-to-end deploy/frontend build в этой версии не подтверждён.

## Гибридные тарифы (ветка разработки)

- Uklon: Lite, условный городской расчёт по опубликованным предельным ставкам: минимум + расстояние × ставка за км, округление вверх до 100 сум. Это наша модель, не формула Uklon и не гарантированный максимум. Спрос, ожидание, скидки и загородные сегменты не учтены. Снимок тарифов от 16.11.2026, проверенный 30.11.2026, автоматически устаревает через 7 дней. При отсутствии актуальных данных цена скрывается.
- Источник: https://uz.uklon.eu/ru/legal/aktualnye-tarify-na-passazhirskie-perevozki/
- `UKLON_PUBLIC_FETCH_ENABLED=1` включает обновление публичной страницы не чаще раза в час на процесс (после ошибки повтор не ранее 5 минут). По умолчанию выключено; перед включением проверить разрешение оператора и условия автоматического доступа. Для масштабирования нужен общий кэш и контроль частоты запросов. Парсер проверяет все четыре класса и дату.
- Yandex: `YANDEX_COMPARISON_APPROVED=1`, `YANDEX_TAXI_API_KEY`, `YANDEX_TAXI_CLID` только после разрешения оператора на агрегатор. Без них запросы не выполняются. Ключ передаётся в заголовке серверного запроса, не в frontend. Прогноз эконом-класса принимается только в UZS. ETA в минутах.
- MyTaxi: ссылка на сервис, цена недоступна. Нет выдуманных данных.
- Не сравнивать условные сценарии с прогнозами операторов как эквивалентные цены. Перед публикацией проверить реальный HTML, разрешения, мобильные ссылки, API, тесты и Preview.

## Personal mode
- Yandex Start: optional published city-rate scenario, based on included 1 km / 3 minutes and subsequent distance/time rates. The previous hardcoded snapshot was removed because the available source did not substantiate its validity and included allowance. Only a validated, unexpired page or approved API can supply rates. `YANDEX_PUBLIC_FETCH_ENABLED=1` enables low-frequency refresh after verifying applicable terms. No dynamic quotes without approved API access. No automated orders.
- Uklon: previous scenario unchanged. MyTaxi: no confirmed public passenger rates.
- Enter prices seen personally in the apps for the same route and class. Prices stay in React state only; reset on route change or recalculation. Lowest entered price is highlighted separately from modeled estimates.
- No accounts or database required. The GitHub repository is public at present; personal mode is not authentication. Keep deployment protected before personal use. Route coordinates are sent to the routing service when comparing. 

## Personal mode reliability
- Tariff dates are evaluated in Tashkent local time. Yandex source points to the explicit Start tariff page; expired tariff pages are rejected. No stale snapshot is used after expiration.
- Uklon class selector supports Lite, Standard, Comfort, Business. Yandex remains Start; compare observed prices only for comparable classes.
- Local Vite proxy sends /api to 127.0.0.1:8000. Optional VITE_API_BASE can override for a separate API; configure explicit CORS_ORIGINS accordingly. Production rewrite still uses the previous API project and must be verified before deployment. No automatic scraping or partner API requests are enabled by default.

## Local observation history
- Explicitly save manually observed prices, route and class in localStorage (maximum 200). No server upload or account. Browser storage is not encrypted; clearing it deletes history. No automatic trip tracking.
- Historical median uses the same direction, rounded coordinates (~100 m), provider, class and four-hour Tashkent time group, previous 30 days, one latest observation per day, minimum three different days. It is descriptive history, not a live price or a guaranteed forecast.
- Base-class cheapest badge is limited to manually entered base classes; service classes are not guaranteed equivalent. Node 22: `cd frontend && npm run test:history`.

## Protected personal preview / PWA
- Manifest and PNG home-screen icons are available. On iPhone, use Safari Share → Add to Home Screen. No offline service worker: API, map tiles and authenticated HTML are not cached by the application.
- Preview package: copy `frontend/` contents to deployment root, `backend/` as a sibling directory, `backend/requirements.txt` to root `requirements.txt`, `deploy/preview-vercel.json` to root `vercel.json`, and `deploy/preview_api.py` as `api/health.py`, `api/places.py`, `api/compare.py`. Each endpoint imports the same ASGI app. This removes the old cross-deployment proxy in the preview package. Keep Vercel Authentication on for Preview; do not configure bypass secrets or expose personal data. Frontend build runs history tests first.
- No claims of offline route support or live operator prices; automatic tariff fetch stays opt-in.

## Source verification 2026-11-30
- The accessible indexed Yandex Start page lists expiry 04.08.2026 (the generic tariff page 11.08.2026). Neither establishes a current quote. Removed the unsupported November snapshot. Parse the minimum and subsequent rates even if included allowances are absent, but show only the published rates in that case, not a route estimate. Test fixture dates and numbers are synthetic parser inputs, not current tariffs.
- Uklon published rates remain dated 16.11.2026; automated fetch still disabled pending terms verification. MyTaxi passenger rate source remains unverified (site returned HTTP 403); do not bypass it or apply business tariffs to private passengers.

## Personal favorites / 0.7
- Save home or work from the currently selected A/B point, load either into the selected field, or load home-to-work / reverse in one tap. Save up to 12 named routes. Same names replace the previous entry. Coordinates validated to supported Tashkent bounds.
- Favorite addresses stay in browser localStorage without encryption and can be removed individually. Coordinates are sent to routing services only when calculating a route (or displayed on the map); no server favorites storage. No preselected demo route at startup. Map jump and compact mobile controls are included.
- Node tests for favorites run together with history tests via npm run test:history. Mobile behavior requires real-device verification.
