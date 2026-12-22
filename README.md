

https://github.com/user-attachments/assets/a4239c7e-ca71-48be-b651-a0800acac668


# Gdańsk Air Recovery

[![Seven towers made of air quality readings](docs/preview.png)](https://yaren-atici.github.io/gdansk-air-recovery/)

What happens to the data when Spark crashes? I send real air quality readings from Gdańsk, Gdynia and Sopot through
Kafka and Spark, crash the stream on purpose and count how many readings are lost or saved twice.

You can crash it yourself on the [project page](https://yaren-atici.github.io/gdansk-air-recovery/). It replays the runs
I recorded on my laptop.

The idea came from a lecture about fault tolerance in my Distributed Processing class. We talked about checkpoints, and
I wanted to see for myself what they protect from and what they do not.

```mermaid
flowchart LR
    A[GIOŚ readings<br/>PM10, every hour] --> B[replay]
    B --> C[(Redpanda<br/>Kafka API)]
    C --> D[Spark Structured<br/>Streaming]
    D --> E[(PostgreSQL)]
    D -. checkpoint .-> F[(progress)]
    X[crash] -.-> D
    E --> G[count lost<br/>and repeated]
```

## The setups

| Setup | After the crash Spark starts from | Rows are saved |
| --- | --- | --- |
| `latest` | the newest message | with a plain insert |
| `earliest` | the first message | with a plain insert |
| `checkpoint` | the place in the checkpoint | with a plain insert |
| `checkpoint_key` | the place in the checkpoint | with a unique key on station and hour |

There are three kinds of crashes:

- `stream`: the Spark driver is killed at a random moment and started again after 8 seconds
- `worst`: the driver stops right after the rows are saved, but before Spark writes the checkpoint
- `worker`: one of the two Spark workers disappears while the stream is running

Every run sends 1008 readings: 7 stations, 144 hours, from 6 to 11 March 2025. I picked these days because in the
evening of 10 March the air got much worse at six of the seven stations.

## What I learned

Without a checkpoint the data is always wrong. Spark either skips what arrived while it was down, or reads everything
again and saves it twice. The stream looks healthy in both cases, only counting shows the problem.

A checkpoint alone was also not enough. Spark saves the batch first and writes the checkpoint after that, so a crash
between these two steps repeats the batch. With a unique key the second copy overwrites the first one.

The results of every run are in `docs/results.json` and on the page. There every station is a tower and every hour is a
ring, the more dust the wider the ring. Lost hours stay empty in the tower.

## Data

The readings are the hourly PM10 file for 2025 from GIOŚ. Only the stations in the Tricity are in this repo. Things I
had to take care of:

- the time stamps drift, at the end of the year they are almost 44 seconds late, so I round them to full hours
- an hour is named after its end, so `00:00` belongs to the day before
- missing readings are left out, they are not filled with zeros

As a second check I compared the hourly data with the daily values that GIOŚ measures separately with a manual method.
Two of the stations have both. The correlation of the daily averages is 0.93 for both of them, for about 350 days each.

`src/checks.py` looks for duplicates, gaps, wrong units, impossible values and stations outside the Tricity. Messages
that are broken or not possible go to a separate table, so one bad message does not stop the stream.

## Limits

- One laptop is not a real cluster. The two workers are containers on the same machine.
- The readings are replayed much faster than real time.
- Kafka and PostgreSQL do not crash in these tests, only Spark does.
- All rows of a batch go through the driver before they are saved. This is fine for seven stations, but not for big data.
- The passwords in `docker-compose.yml` are only for local use, the ports are open only on my own computer.
  Spark and Kafka have no login here, so this setup is not made for a server on the internet.

## Source

Źródło danych: GIOŚ - EKOINFONET, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), downloaded on
22 December 2026. I selected the Tricity stations, rounded the time stamps and removed empty values. GIOŚ is not
responsible for the changed data.

The map uses [MapLibre](https://maplibre.org) and [OpenFreeMap](https://openfreemap.org) with data from OpenStreetMap.
The towers are drawn with [three.js](https://threejs.org), the fonts are Brygada 1918 and Atkinson
Hyperlegible Next. Their licenses are next to the files in `docs`.
