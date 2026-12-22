import openpyxl
import pandas as pd
import pytest

from checks import DATA, find_problems
from clean import read_pm10


@pytest.fixture
def data():
    readings = pd.read_csv(DATA / "readings.csv", parse_dates=["hour"])
    stations = pd.read_csv(DATA / "stations.csv")
    return readings, stations


def make_file(path, rows, unit="ug/m3"):
    sheet = openpyxl.Workbook()
    header = [["Nr", 1, 2], ["Kod stacji", "A", "B"], ["Wskaźnik", "PM10", "PM10"], ["Czas uśredniania", "1g", "1g"],
              ["Jednostka", unit, unit], ["Kod stanowiska", "A-PM10-1g", "B-PM10-1g"]]
    for row in header + rows:
        sheet.active.append(row)
    sheet.save(path)
    return path


def test_saved_data_has_no_problems(data):
    assert find_problems(*data) == []


def test_drifted_hours_are_rounded(tmp_path):
    rows = [[pd.Timestamp("2025-12-31 23:00:43.785").to_pydatetime(), 10, 20],
            [pd.Timestamp("2026-01-01 00:00:43.790").to_pydatetime(), 11, None]]
    df = read_pm10(make_file(tmp_path / "a.xlsx", rows), {"A", "B"})
    assert df["hour"].astype(str).tolist() == ["2025-12-31 23:00:00"] * 2 + ["2026-01-01 00:00:00"]
    assert df["pm10"].tolist() == [10, 20, 11]


def test_only_known_stations_are_used(tmp_path):
    rows = [[pd.Timestamp("2025-01-01 01:00").to_pydatetime(), 10, 20]]
    assert set(read_pm10(make_file(tmp_path / "a.xlsx", rows), {"B"})["station"]) == {"B"}


def test_wrong_unit_stops(tmp_path):
    rows = [[pd.Timestamp("2025-01-01 01:00").to_pydatetime(), 10, 20]]
    with pytest.raises(ValueError):
        read_pm10(make_file(tmp_path / "a.xlsx", rows, unit="mg/m3"), {"A"})


def test_text_instead_of_a_number_stops(tmp_path):
    rows = [[pd.Timestamp("2025-01-01 01:00").to_pydatetime(), "12,5", 20]]
    with pytest.raises(ValueError):
        read_pm10(make_file(tmp_path / "a.xlsx", rows), {"A"})


@pytest.mark.parametrize("column, value, expected", [
    ("pm10", -1.0, "pm10 outside"),
    ("pm10", 0.0, "pm10 outside"),
    ("pm10", 1500.0, "pm10 outside"),
    ("pm10", None, "empty"),
    ("hour", pd.Timestamp("2025-05-01 10:30"), "not full hours"),
    ("hour", pd.Timestamp("2024-12-31 10:00"), "outside the year"),
    ("hour", pd.Timestamp("2025-01-01 02:00"), "twice"),
    ("station", "Unknown", "do not match"),
])
def test_checks_find_broken_data(data, column, value, expected):
    readings, stations = data
    readings.loc[0, column] = value
    assert any(expected in p for p in find_problems(readings, stations))


def test_checks_find_missing_months(data):
    readings, stations = data
    broken = readings[(readings["station"] != "PmGdaLeczkow") | (readings["hour"] < "2025-10-01")]
    assert any("PmGdaLeczkow has only" in p for p in find_problems(broken, stations))
