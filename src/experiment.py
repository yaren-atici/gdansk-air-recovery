import argparse
import json
import os
import random
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import psycopg
from confluent_kafka import Producer
from confluent_kafka.admin import AdminClient, NewTopic

from setups import table_for

ROOT = Path(__file__).parent.parent
KAFKA = {"bootstrap.servers": "127.0.0.1:19092", "broker.address.family": "v4"}
DB = "postgresql://air:air@127.0.0.1:15432/air"
TICK = 0.25
CASES = [
    ("latest", "stream"),
    ("earliest", "stream"),
    ("checkpoint", "stream"),
    ("checkpoint_key", "stream"),
    ("checkpoint", "worst"),
    ("checkpoint_key", "worst"),
    ("checkpoint_key", "worker"),
]


class Docker:
    def __init__(self):
        self.producer = Producer({**KAFKA, "enable.idempotence": True})

    def compose(self, *args, **env):
        env = {**os.environ, "COMPOSE_PROFILES": "stream", **env}
        done = subprocess.run(["docker", "compose", *args], cwd=ROOT, env=env, capture_output=True, text=True)
        if done.returncode != 0:
            raise RuntimeError(done.stderr)
        return done.stdout.strip()

    def make_topic(self, topic):
        admin = AdminClient(KAFKA)
        admin.create_topics([NewTopic(topic, num_partitions=2)])[topic].result(30)

    def send(self, topic, key, message):
        self.producer.produce(topic, key=key, value=message)

    def flush(self):
        if self.producer.flush(30) > 0:
            raise RuntimeError("kafka did not confirm all messages")

    def start(self, run, setup, crash_at=-1):
        self.compose("up", "-d", "--no-deps", "stream", RUN=run, SETUP=setup, CRASH_AT_BATCH=str(crash_at))

    def running(self):
        return self.compose("ps", "-q", "--status", "running", "stream") != ""

    def kill(self, service):
        self.compose("kill", service)

    def back(self, service):
        self.compose("up", "-d", "--no-deps", service)

    def stop(self):
        self.compose("rm", "-sf", "stream")


def load_window(start, end):
    df = pd.read_csv(ROOT / "data" / "readings.csv")
    df = df[(df["hour"] >= start) & (df["hour"] <= end)]
    return [group.to_dict("records") for _, group in df.groupby("hour")]


def count(db, run, setup):
    sql = f"""select count(*), count(distinct (station, hour)), to_char(max(hour), 'YYYY-MM-DD HH24:MI')
              from {table_for(setup)} where run = %s"""
    return db.execute(sql, (run,)).fetchone()


def find_gaps(db, run, setup, hours):
    sql = f"""select station, to_char(hour, 'YYYY-MM-DD HH24:MI'), count(*)
              from {table_for(setup)} where run = %s group by station, hour"""
    saved = {(station, hour): times for station, hour, times in db.execute(sql, (run,))}
    missing, repeated = {}, {}
    for i, readings in enumerate(hours):
        for r in readings:
            times = saved.get((r["station"], r["hour"]), 0)
            if times != 1:
                (repeated if times else missing).setdefault(r["station"], []).append(i)
    return {"missing": missing, "repeated": repeated}


def starts(db, run):
    return db.execute("select count(*) from starts where run = %s", (run,)).fetchone()[0]


def wait_for_start(machine, db, run, timeout=180):
    end = time.time() + timeout
    while time.time() < end:
        if starts(db, run) > 0:
            return
        if not machine.running():
            raise RuntimeError(f"{run}: the stream stopped by itself, see docker compose logs stream")
        time.sleep(0.5)
    raise TimeoutError(f"{run}: the stream did not start")


def run_one(machine, *args, **options):
    try:
        return play(machine, *args, **options)
    finally:
        machine.stop()


def play(machine, db_url, setup, crash, hours, number=1, down=8, on_tick=None, button=None):
    run = f"{setup}-{crash}-{number}-{int(time.time())}"
    machine.make_topic(run)
    with psycopg.connect(db_url, autocommit=True) as db:
        crash_hour = len(hours) * 3 // 4 if button else random.randint(len(hours) // 3, len(hours) // 2)
        machine.start(run, setup, crash_at=random.randint(4, 8) if crash == "worst" else -1)
        wait_for_start(machine, db, run)

        sent = i = 0
        crashed = restarted = caught_up = waiting = None
        timeline = []
        quiet_since = time.time()
        begin = time.time()

        while True:
            now = time.time() - begin
            if i < len(hours):
                for r in hours[i]:
                    machine.send(run, r["station"], json.dumps(r))
                machine.flush()
                sent += len(hours[i])
                i += 1

            if crashed is None:
                if crash == "worst" and not machine.running():
                    crashed = now
                elif crash != "worst" and (i >= crash_hour or (button and button.is_set())):
                    machine.kill("worker-1" if crash == "worker" else "stream")
                    crashed = now
                    waiting = sent if crash == "worker" else None
            elif restarted is None and now - crashed >= down:
                restarted = time.time() - begin
                if crash == "worker":
                    machine.back("worker-1")
                else:
                    machine.start(run, setup)
                    waiting = sent

            rows, unique, saved_hour = count(db, run, setup)
            if not timeline or timeline[-1]["rows"] != rows:
                quiet_since = time.time()
            if waiting and caught_up is None and unique >= waiting:
                caught_up = now
            state = {"t": round(now, 2), "sent": sent, "rows": rows, "unique": unique,
                     "hour": hours[i - 1][0]["hour"], "saved_hour": saved_hour,
                     "down": crashed is not None and restarted is None}
            timeline.append(state)
            if on_tick:
                on_tick(state, find_gaps(db, run, setup, hours))

            needed = 1 if crash == "worker" else 2
            if i == len(hours) and restarted and starts(db, run) >= needed and time.time() - quiet_since > 10:
                if not machine.running():
                    raise RuntimeError(f"{run}: the stream stopped by itself, see docker compose logs stream")
                break
            if now > 600:
                raise TimeoutError(f"{run}: never got quiet")
            time.sleep(max(0, TICK - (time.time() - begin - now)))
        gaps = find_gaps(db, run, setup, hours)

    # a lost worker is replaced right away, a lost stream only after it was started again
    since = crashed if crash == "worker" else restarted
    lost = sent - unique
    return {
        "run": run, "setup": setup, "crash": crash,
        "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sent": sent, "lost": lost, "duplicates": rows - unique,
        "crashed": round(crashed, 2), "restarted": round(restarted, 2),
        "recovery": round(caught_up - since, 2) if lost == 0 else None,
        **gaps,
        "timeline": timeline,
    }


def save_window(hours):
    stations = pd.read_csv(ROOT / "data" / "stations.csv").to_dict("records")
    readings = {h[0]["hour"]: {r["station"]: r["pm10"] for r in h} for h in hours}
    data = json.dumps({"stations": stations, "readings": readings}, ensure_ascii=False)
    (ROOT / "docs" / "window.json").write_text(data, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repeat", type=int, default=3)
    parser.add_argument("--start", default="2025-03-06 01:00")
    parser.add_argument("--end", default="2025-03-12 00:00")
    args = parser.parse_args()

    hours = load_window(args.start, args.end)
    save_window(hours)
    machine = Docker()
    results = []
    for number in range(1, args.repeat + 1):
        for setup, crash in CASES:
            r = run_one(machine, DB, setup, crash, hours, number)
            print(f"{setup:15} {crash:7} lost {r['lost']:4} duplicates {r['duplicates']:4} recovery {r['recovery']}")
            results.append(r)
            (ROOT / "docs" / "results.json").write_text(json.dumps(results), encoding="utf-8")

    broken = [r["run"] for r in results if r["setup"] == "checkpoint_key" and (r["lost"] or r["duplicates"])]
    if broken:
        sys.exit(f"checkpoint_key should never lose or repeat a reading: {broken}")


if __name__ == "__main__":
    main()
