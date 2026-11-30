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
