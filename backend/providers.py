"""Provider pricing: separate published-rate scenarios from operator quotes."""
import asyncio
import math
import os
import re
import time
from datetime import date, datetime, timezone
from html.parser import HTMLParser
import httpx

UKLON_SOURCE = "https://uz.uklon.eu/ru/legal/aktualnye-tarify-na-passazhirskie-perevozki/"
YANDEX_SOURCE = "https://yandex.com/support/taxi-distr/ru/api/trip-info"
SNAPSHOT = {"lite": (7500, 2000), "standard": (8000, 1900),
            "comfort": (8500, 2500), "business": (13000, 3200)}
SNAPSHOT_DATE = date(2026, 11, 16)
VERIFIED_DATE = date(2026, 11, 30)
_cache = None
_retry_at = 0.0
_lock = asyncio.Lock()


class PageText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def parse_uklon(html):
    parser = PageText()
    parser.feed(html)
    text = " ".join(" ".join(parser.parts).split())
    headings = list(re.finditer(r'Тариф\s*[«“"„]?\s*(Lite|Standart|Standard|Comfort|Business)\b', text, re.I))
    rates = {}
    for i, heading in enumerate(headings):
        name = heading[1].lower().replace("standart", "standard")
        block = text[heading.end():headings[i+1].start() if i+1 < len(headings) else len(text)]
        minimum = re.search(r"Минимальная стоимость\s*Не более\s*([\d ]+)\s*сум", block, re.I)
        per_km = re.search(r"Далее по городу\s*Не более\s*([\d ]+)\s*сум\s*/\s*км", block, re.I)
        if name in rates or not minimum or not per_km:
            raise ValueError("Unexpected tariff layout")
        values = tuple(int(m[1].replace(" ", "")) for m in (minimum, per_km))
        if not all(0 < v <= 1000000 for v in values):
            raise ValueError("Unexpected tariff values")
        rates[name] = values
    effective = re.search(r"Тарифы действительны по состоянию на\s*(\d{2}\.\d{2}\.\d{4})", text, re.I)
    if set(rates) != set(SNAPSHOT) or not effective:
        raise ValueError("Incomplete tariff page")
    day = datetime.strptime(effective[1], "%d.%m.%Y").date()
    if day > datetime.now(timezone.utc).date():
        raise ValueError("Future tariff")
    return rates, day


async def uklon_rates():
    global _cache, _retry_at
    today = datetime.now(timezone.utc).date()
    if os.getenv("UKLON_PUBLIC_FETCH_ENABLED") == "1":
        async with _lock:
            if time.monotonic() >= _retry_at:
                _retry_at = time.monotonic() + 300
                try:
                    async with httpx.AsyncClient(timeout=5, follow_redirects=False,
                        headers={"User-Agent": "TaxiCompareUZ/0.2 (https://github.com/kamronone/TaxiCompare)"}) as client:
                        response = await client.get(UKLON_SOURCE)
                        response.raise_for_status()
                        if len(response.content) > 2000000:
                            raise ValueError("Unexpected page size")
                        rates, effective = parse_uklon(response.text)
                    _cache = (rates, effective, today)
                    _retry_at = time.monotonic() + 3600
                except (httpx.HTTPError, ValueError):
                    pass
    if _cache and (today - _cache[2]).days <= 1:
        return _cache
    if 0 <= (today - VERIFIED_DATE).days <= 7:
        return SNAPSHOT, SNAPSHOT_DATE, VERIFIED_DATE
    return None


def scenario_price(distance_km, minimum, per_km):
    # Deliberately a simplified urban scenario, NOT the operator's fare formula.
    if not math.isfinite(distance_km) or distance_km <= 0:
        raise ValueError("Invalid distance")
    return math.ceil((minimum + distance_km * per_km) / 100) * 100


async def uklon_scenario(distance_km):
    result = await uklon_rates()
    if not result:
        return {}
    rates, effective, checked = result
    minimum, per_km = rates["lite"]
    return {"price": scenario_price(distance_km, minimum, per_km),
            "type": "estimate", "tariff": "Lite", "currency": "UZS",
            "source": UKLON_SOURCE, "effectiveDate": effective.isoformat(),
            "checkedDate": checked.isoformat(), "minimum": minimum, "perKm": per_km}


def parse_yandex(data):
    if not isinstance(data, dict) or data.get("currency") != "UZS":
        return {}
    for option in data.get("options") or []:
        if not isinstance(option, dict) or option.get("class_name") != "econom":
            continue
        price, wait = option.get("price"), option.get("waiting_time")
        if type(price) not in (int, float) or not math.isfinite(price) or price <= 0:
            continue
        eta = math.ceil(wait / 60) if type(wait) in (int, float) and math.isfinite(wait) and wait >= 0 else None
        return {"price": round(price), "eta": eta, "type": "operator_quote",
                "tariff": "Econom", "currency": "UZS", "source": YANDEX_SOURCE}
    return {}


async def yandex_quote(a, b):
    key = os.getenv("YANDEX_TAXI_API_KEY")
    clid = os.getenv("YANDEX_TAXI_CLID")
    # Enable only after operator approval for this comparison use case.
    if os.getenv("YANDEX_COMPARISON_APPROVED") != "1" or not key or not clid:
        return {}
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.get("https://taxi-routeinfo.taxi.yandex.net/taxi_info",
                params={"clid": clid, "rll": f"{a.lon},{a.lat}~{b.lon},{b.lat}", "class": "econom", "lang": "ru"},
                headers={"YaTaxi-Api-Key": key, "Accept": "application/json"})
            if response.status_code != 200:
                return {}
            return parse_yandex(response.json())
    except (httpx.HTTPError, ValueError, TypeError):
        return {}
