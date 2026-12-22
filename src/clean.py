import sys
from pathlib import Path

import pandas as pd

DATA = Path(__file__).parent.parent / "data"
CITIES = ["Gdańsk", "Gdynia", "Sopot"]


def read_stations(path):
    df = pd.read_excel(path, sheet_name="STACJE")
    df.columns = [c.strip() for c in df.columns]
    df = df[df["Miejscowość"].isin(CITIES) & df["Data zamknięcia"].isna()]
    out = pd.DataFrame({
        "station": df["Kod stacji"].str.strip(),
        "name": df["Nazwa stacji"].str.strip(),
        "city": df["Miejscowość"].str.strip(),
        "lat": df["WGS84 φ N"].astype(float),
        "lon": df["WGS84 λ E"].astype(float),
    })
    return out.reset_index(drop=True)


def read_pm10(path, stations):
    raw = pd.read_excel(path, header=None)
    labels = raw.iloc[:, 0].tolist()
    codes = raw.iloc[labels.index("Kod stacji")]
    units = raw.iloc[labels.index("Jednostka")]
    first = labels.index("Kod stanowiska") + 1

    # the hours in the file drift by up to 44 seconds during the year, so round them
    hours = pd.to_datetime(raw.iloc[first:, 0]).dt.round("h")

    parts = []
    for col in raw.columns[1:]:
        if codes[col] not in stations:
            continue
        if units[col] != "ug/m3":
            raise ValueError(f"{codes[col]} is in {units[col]}, expected ug/m3")
        parts.append(pd.DataFrame({
            "station": codes[col],
            "hour": hours,
            "pm10": pd.to_numeric(raw.iloc[first:, col]),
        }))
    df = pd.concat(parts).dropna(subset=["pm10"])
    return df.sort_values(["hour", "station"]).reset_index(drop=True)


def main():
    if len(sys.argv) != 3:
        sys.exit("usage: python src/clean.py 2025_PM10_1g.xlsx stations.xlsx")
    stations = read_stations(sys.argv[2])
    readings = read_pm10(sys.argv[1], set(stations["station"]))
    stations = stations[stations["station"].isin(readings["station"])]

    DATA.mkdir(exist_ok=True)
    stations.to_csv(DATA / "stations.csv", index=False)
    readings.to_csv(DATA / "readings.csv", index=False, date_format="%Y-%m-%d %H:%M")
    print(f"{len(stations)} stations, {len(readings)} readings")


if __name__ == "__main__":
    main()
