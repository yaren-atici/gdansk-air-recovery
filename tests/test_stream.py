import json

import pytest

pytest.importorskip("pyspark")

from pyspark.sql import SparkSession  # noqa: E402

from stream import parse  # noqa: E402

GOOD = {"station": "PmGdaLeczkow", "hour": "2025-03-10 19:00", "pm10": 123.2}


@pytest.fixture(scope="module")
def spark():
    session = SparkSession.builder.master("local[1]").config("spark.ui.enabled", "false").getOrCreate()
    yield session
    session.stop()


def check(spark, values):
    rows = [(0, i, None if v is None else bytearray(v)) for i, v in enumerate(values)]
    df = spark.createDataFrame(rows, "partition int, offset long, value binary")
    return parse(df).collect()


def test_good_message(spark):
    row = check(spark, [json.dumps(GOOD).encode()])[0]
    assert row.ok
    assert (row.r.station, row.r.hour, row.r.pm10) == ("PmGdaLeczkow", "2025-03-10 19:00", 123.2)


def test_broken_messages_are_rejected_and_do_not_stop_the_stream(spark):
    changes = [
        {"station": "X"}, {"station": None}, {"station": "PmGdaLeczkow\t"},
        {"pm10": None}, {"pm10": 0}, {"pm10": -3}, {"pm10": 1000.1}, {"pm10": "abc"},
        {"pm10": float("nan")}, {"pm10": float("inf")},
        {"hour": None}, {"hour": "2025-02-30 10:00"}, {"hour": "2025-03-10 24:00"},
        {"hour": "2025-03-10 19:30"}, {"hour": "'; drop table saved_key; --"},
    ]
    values = [json.dumps({**GOOD, **c}).encode() for c in changes]
    values += [None, b"", b"not json", b"{}", b"null", b"[1]", b'{"station":', b"\xff\xfe", b"a\x00b"]
    rows = check(spark, values)
    assert len(rows) == len(values)
    assert not any(r.ok for r in rows)
    assert not any("\x00" in (r.message or "") for r in rows)
