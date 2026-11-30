import asyncio
from datetime import date
from backend.providers import parse_uklon, scenario_price, parse_yandex, yandex_quote
import pytest


def test_public_tariffs():
    html = "".join(
        f'<h3>Тариф “{name}”</h3><table><tr><td>Минимальная стоимость</td><td>Не более {minimum} сум</td></tr><tr><td>Далее по городу</td><td>Не более {rate} сум/км</td></tr></table>'
        for name, minimum, rate in [('Lite','7 500','2 000'),('Standart','8 000','1 900'),('Comfort','8 500','2 500'),('Business','13 000','3 200')]
    ) + '<p>Тарифы действительны по состоянию на 16.11.2026 и до дальнейшего уведомления.</p>'
    rates, effective = parse_uklon(html)
    assert rates["lite"] == (7500, 2000)
    assert rates["standard"] == (8000, 1900)
    assert effective == date(2026,11,16)
    with pytest.raises(ValueError):
        parse_uklon("<html>blocked</html>")


def test_scenario_and_invalid_distance():
    assert scenario_price(5, 7500, 2000) == 17500
    with pytest.raises(ValueError):
        scenario_price(float("nan"), 7500, 2000)


def test_yandex_currency_and_waiting_time():
    data = {"currency":"UZS","options":[{"class_name":"econom","price":18000,"waiting_time":61}]}
    assert parse_yandex(data)["eta"] == 2
    assert parse_yandex(data)["type"] == "operator_quote"
    assert parse_yandex({**data,"currency":"RUB"}) == {}
    assert parse_yandex({"currency":"UZS","options":[]}) == {}


def test_yandex_disabled_without_permission(monkeypatch):
    monkeypatch.delenv("YANDEX_COMPARISON_APPROVED", raising=False)
    monkeypatch.setenv("YANDEX_TAXI_API_KEY","test")
    monkeypatch.setenv("YANDEX_TAXI_CLID","test")
    assert asyncio.run(yandex_quote(None,None)) == {}


def test_yandex_public_tariff():
    from backend.providers import parse_yandex_tariff, yandex_scenario_price
    html = "<p>Минимальная стоимость (включено 3 мин и 1 км) — 4600 сум</p><p>Далее по городу — не более 1050 сум/км,не более 500 сум/мин</p><p>Тариф действителен до 01.12.2026.</p>"
    rates, expires = parse_yandex_tariff(html)
    assert rates == (3, 1, 4600, 1050, 500)
    assert expires == date(2026,12,1)
    assert yandex_scenario_price(1, 2, rates) == 4600
    assert yandex_scenario_price(5, 10, rates) == 12300
    with pytest.raises(ValueError):
        parse_yandex_tariff("<html>Access denied</html>")


def test_invalid_options_and_script():
    assert parse_yandex({"currency":"UZS","options":42}) == {}
    from backend.providers import parse_yandex_tariff
    with pytest.raises(ValueError):
        parse_yandex_tariff("<script>Минимальная стоимость (включено 3 мин и 1 км) — 4600 сум; Далее по городу — не более 1050 сум/км,не более 500 сум/мин; Тариф действителен до 01.12.2026</script>")


def test_uklon_class_selection(monkeypatch):
    from backend import providers
    async def rates():
        return providers.SNAPSHOT, date(2026,11,16), date(2026,11,30)
    monkeypatch.setattr(providers,"uklon_rates",rates)
    result = asyncio.run(providers.uklon_scenario(5,"comfort"))
    assert result["price"] == 21000
    assert result["tariff"] == "Comfort"
    assert asyncio.run(providers.uklon_scenario(5,"unknown")) == {}


def test_public_yandex_missing_allowance(monkeypatch):
    from backend import providers
    html = "<p>Минимальная стоимость — не более 4600 сум</p><p>Далее по городу — не более 1050 сум/км,не более 500 сум/мин</p><p>Тариф действителен до 04.08.2026.</p>"
    rates, expiry = providers.parse_yandex_tariff(html)
    assert rates == (None,None,4600,1050,500)
    assert expiry == date(2026,8,4)
    with pytest.raises(ValueError):
        providers.yandex_scenario_price(5,10,rates)
    async def current_rates():
        return rates, date(2026,12,5), date(2026,11,30)
    monkeypatch.setattr(providers,"yandex_rates",current_rates)
    result = asyncio.run(providers.yandex_public_scenario(5,10))
    assert result["type"] == "tariff_only"
    assert result["price"] is None
    assert result["perKm"] == 1050


def test_expired_yandex_and_no_unverified_snapshot(monkeypatch):
    from backend import providers
    monkeypatch.delenv("YANDEX_PUBLIC_FETCH_ENABLED",raising=False)
    monkeypatch.setattr(providers,"tashkent_today",lambda:date(2026,11,30))
    monkeypatch.setattr(providers,"_yandex_cache",((3,1,4600,1050,500),date(2026,8,4),date(2026,11,30)))
    assert asyncio.run(providers.yandex_rates()) is None
