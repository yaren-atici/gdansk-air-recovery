from experiment import CASES, find_gaps, load_window
from setups import SETUPS, table_for


def test_window_has_every_hour_of_every_station():
    hours = load_window("2025-03-06 01:00", "2025-03-12 00:00")
    assert len(hours) == 144
    assert all(len(h) == 7 for h in hours)
    assert hours[0][0]["hour"] == "2025-03-06 01:00"
    assert hours[-1][0]["hour"] == "2025-03-12 00:00"


def test_every_case_uses_a_known_setup():
    assert {setup for setup, _ in CASES} == set(SETUPS)


def test_only_the_safe_setup_uses_the_key():
    assert [s for s in SETUPS if table_for(s) == "saved_key"] == ["checkpoint_key"]


class FakeDatabase:
    def __init__(self, rows):
        self.rows = rows

    def execute(self, sql, values):
        return self.rows


def test_lost_and_repeated_hours_are_found():
    hours = [[{"station": s, "hour": f"2025-03-06 0{i}:00"} for s in "AB"] for i in range(3)]
    db = FakeDatabase([("A", "2025-03-06 00:00", 1), ("A", "2025-03-06 01:00", 2), ("B", "2025-03-06 02:00", 1)])
    assert find_gaps(db, "run", "checkpoint", hours) == {"missing": {"A": [2], "B": [0, 1]}, "repeated": {"A": [1]}}
