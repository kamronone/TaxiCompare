"""Provider pricing: separate published-rate scenarios from operator quotes."""
import asyncio
import math
import os
import re
import time
from datetime import date, datetime, timezone, timedelta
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


def tashkent_today():
    return datetime.now(timezone(timedelta(hours=5))).date()


class PageText(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.ignored = set()

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "template"):
            self.ignored.add(tag)

    def handle_endtag(self, tag):
        self.ignored.discard(tag)

    def handle_data(self, data):
        if not self.ignored:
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
    if day > tashkent_today():
        raise ValueError("Future tariff")
    return rates, day


async def uklon_rates():
    global _cache, _retry_at
    today = tashkent_today()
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
    if _cache and 0 <= (today - _cache[2]).days <= 1:
        return _cache
    if 0 <= (today - VERIFIED_DATE).days <= 7:
        return SNAPSHOT, SNAPSHOT_DATE, VERIFIED_DATE
    return None


def scenario_price(distance_km, minimum, per_km):
    # Deliberately a simplified urban scenario, NOT the operator's fare formula.
    if not math.isfinite(distance_km) or distance_km <= 0:
        raise ValueError("Invalid distance")
    return math.ceil((minimum + distance_km * per_km) / 100) * 100


async def uklon_scenario(distance_km, tariff="lite"):
    result = await uklon_rates()
    if not result:
        return {}
    rates, effective, checked = result
    if tariff not in rates:
        return {}
    minimum, per_km = rates[tariff]
    return {"price": scenario_price(distance_km, minimum, per_km),
            "type": "estimate", "tariff": tariff.title(), "currency": "UZS",
            "source": UKLON_SOURCE, "effectiveDate": effective.isoformat(),
            "checkedDate": checked.isoformat(), "minimum": minimum, "perKm": per_km}


def parse_yandex(data):
    if not isinstance(data, dict) or data.get("currency") != "UZS":
        return {}
    options = data.get("options")
    if not isinstance(options, list):
        return {}
    for option in options:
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


YANDEX_TARIFF_SOURCE = "https://taxi.yandex.uz/ru_uz/tashkent/tariff/start"
_yandex_cache = None
_yandex_retry_at = 0.0
_yandex_lock = asyncio.Lock()


def parse_yandex_tariff(html):
    parser = PageText()
    parser.feed(html)
    text = " ".join(" ".join(parser.parts).split())
    # Some public tariff pages omit included distance/time altogether.
    # Never infer the included allowance from another tariff or old snapshot.
    minimum = re.search(r"Минимальная стоимость\s*(?:\(включено\s*(\d+)\s*мин\s*и\s*(\d+)\s*км\))?\s*[—–-]\s*(?:не более\s*)?([\d ]+)\s*сум", text, re.I)
    rates = re.search(r"Далее по городу\s*[—–-]\s*не более\s*([\d ]+)\s*сум\s*/\s*км\s*,\s*не более\s*([\d ]+)\s*сум\s*/\s*мин", text, re.I)
    expiry = re.search(r"Тариф действителен до\s*(\d{2}\.\d{2}\.\d{4})", text, re.I)
    if not (minimum and rates and expiry):
        raise ValueError("Unexpected Yandex tariff page")
    minutes, km = (int(v) if v is not None else None for v in minimum.groups()[:2])
    amounts = tuple(int(s.replace(" ", "")) for s in (minimum[3], *rates.groups()))
    if not all(0 < v <= 1000000 for v in amounts):
        raise ValueError("Invalid rates")
    if any(v is not None and not 0 <= v <= 100 for v in (minutes, km)):
        raise ValueError("Invalid included allowance")
    return (minutes, km, *amounts), datetime.strptime(expiry[1], "%d.%m.%Y").date()


async def yandex_rates():
    global _yandex_cache, _yandex_retry_at
    today = tashkent_today()
    if os.getenv("YANDEX_PUBLIC_FETCH_ENABLED") == "1":
        async with _yandex_lock:
            if time.monotonic() >= _yandex_retry_at:
                _yandex_retry_at = time.monotonic() + 300
                try:
                    async with httpx.AsyncClient(timeout=4, follow_redirects=False,
                        headers={"User-Agent": "TaxiCompareUZ/0.3 (https://github.com/kamronone/TaxiCompare)"}) as client:
                        response = await client.get(YANDEX_TARIFF_SOURCE)
                        response.raise_for_status()
                        if len(response.content) > 2000000:
                            raise ValueError("Unexpected page size")
                        values, expiry = parse_yandex_tariff(response.text)
                    if expiry > today:
                        _yandex_cache = (values, expiry, today)
                        _yandex_retry_at = time.monotonic() + 3600
                except (ValueError, httpx.HTTPError):
                    pass
    if _yandex_cache and today < _yandex_cache[1] and 0 <= (today - _yandex_cache[2]).days <= 1:
        return _yandex_cache
    return None


def yandex_scenario_price(distance, duration, rates):
    if not all(math.isfinite(v) and v > 0 for v in (distance, duration)):
        raise ValueError("Invalid route metrics")
    minutes, km, minimum, per_km, per_minute = rates
    if minutes is None or km is None:
        raise ValueError("Included allowance unknown")
    return math.ceil((minimum + max(0, distance - km)*per_km +
                      max(0, duration - minutes)*per_minute) / 100)*100


async def yandex_public_scenario(distance, duration):
    result = await yandex_rates()
    if not result:
        return {}
    rates, expiry, checked = result
    complete = rates[0] is not None and rates[1] is not None
    return {"price": yandex_scenario_price(distance, duration, rates) if complete else None,
            "type": "estimate" if complete else "tariff_only", "tariff": "Start", "currency": "UZS",
            "minimum": rates[2], "perKm": rates[3], "perMinute": rates[4],
            "source": YANDEX_TARIFF_SOURCE, "checkedDate": checked.isoformat(),
            "validBefore": expiry.isoformat()}
