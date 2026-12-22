import sys
from pathlib import Path

import pandas as pd

DATA = Path(__file__).parent.parent / "data"


def find_problems(readings, stations, year=2025):
    problems = []
    hours = readings["hour"]

    if readings.isna().any().any():
        problems.append("empty values")
    if readings.duplicated(["station", "hour"]).any():
        problems.append("same station and hour twice")
    if (hours != hours.dt.floor("h")).any():
        problems.append("hours that are not full hours")

    # an hour is named after its end, so the year goes from 1 Jan 01:00 to 1 Jan 00:00
    start, end = pd.Timestamp(year, 1, 1, 1), pd.Timestamp(year + 1, 1, 1)
    if (hours < start).any() or (hours > end).any():
        problems.append("hours outside the year")

    if (readings["pm10"] <= 0).any() or (readings["pm10"] > 1000).any():
        problems.append("pm10 outside 0 to 1000")
    if set(readings["station"]) != set(stations["station"]):
        problems.append("stations do not match")
    if not stations["lat"].between(54.2, 54.7).all() or not stations["lon"].between(18.3, 19.0).all():
        problems.append("station outside the Tricity")

    expected = len(pd.date_range(start, end, freq="h"))
    coverage = readings.groupby("station")["hour"].nunique() / expected
    for station, share in coverage.items():
        if share < 0.9:
            problems.append(f"{station} has only {share:.0%} of the hours")
    return problems


def main():
    readings = pd.read_csv(DATA / "readings.csv", parse_dates=["hour"])
    stations = pd.read_csv(DATA / "stations.csv")
    problems = find_problems(readings, stations)
    for p in problems:
        print("problem:", p)
    if problems:
        sys.exit(1)
    print(f"{len(readings)} readings from {len(stations)} stations, no problems")


if __name__ == "__main__":
    main()
