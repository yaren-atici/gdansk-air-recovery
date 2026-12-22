import os
import time
from pathlib import Path

import pandas as pd
import psycopg
from pyspark.sql import SparkSession
from pyspark.sql import functions as F

from setups import SETUPS, table_for

STATIONS = pd.read_csv(Path(__file__).parent.parent / "data" / "stations.csv")["station"].tolist()
SCHEMA = "station string, hour string, pm10 double"


def get_spark():
    return (
        SparkSession.builder.master(os.environ.get("SPARK_MASTER", "local[2]"))
        .appName("gdansk-air")
        .config("spark.sql.shuffle.partitions", "2")
        .config("spark.executor.memory", "512m")
        .getOrCreate()
    )


def read_topic(spark, topic, start):
    return (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", os.environ["KAFKA"])
        .option("subscribe", topic)
        .option("startingOffsets", start)
        .load()
    )


def parse(messages):
    # postgres can not store the zero character, one bad message would stop everything
    text = F.translate(F.col("value").cast("string"), "\0", "")
    r = F.from_json(text, SCHEMA)
    df = messages.select("partition", "offset", text.alias("message"), r.alias("r"))
    good = (
        F.col("r.station").isin(STATIONS)
        & F.col("r.hour").rlike(r"^\d{4}-\d\d-\d\d \d\d:00$")
        & F.try_to_timestamp("r.hour", F.lit("yyyy-MM-dd HH:mm")).isNotNull()
        & (F.col("r.pm10") > 0)
        & (F.col("r.pm10") <= 1000)
    )
    return df.withColumn("ok", F.coalesce(good, F.lit(False)))


def save(rows, run, setup, db_url):
    good = [(run, r.r.station, r.r.hour, r.r.pm10) for r in rows if r.ok]
    bad = [(run, r.partition, r.offset, r.message) for r in rows if not r.ok]

    table = table_for(setup)
    insert = f"insert into {table} values (%s, %s, %s, %s)"
    if SETUPS[setup]["key"]:
        insert += " on conflict (run, station, hour) do update set pm10 = excluded.pm10"

    with psycopg.connect(db_url) as db, db.cursor() as cur:
        cur.executemany(insert, good)
        cur.executemany("insert into rejected values (%s, %s, %s, %s) on conflict do nothing", bad)


def main():
    run, setup = os.environ["RUN"], os.environ["SETUP"]
    crash_at = int(os.environ.get("CRASH_AT_BATCH") or -1)
    db_url = os.environ["DB"]

    spark = get_spark()
    spark.sparkContext.setLogLevel("WARN")

    def on_batch(df, batch_id):
        save(df.collect(), run, setup, db_url)
        if batch_id == crash_at:
            os._exit(1)

    writer = (
        parse(read_topic(spark, run, SETUPS[setup]["start"]))
        .writeStream.foreachBatch(on_batch)
        .trigger(processingTime="1 second")
    )
    if SETUPS[setup]["checkpoint"]:
        writer = writer.option("checkpointLocation", f"{os.environ['CHECKPOINTS']}/{run}")
    query = writer.start()

    while query.isActive and not query.status["message"].startswith("Waiting"):
        time.sleep(0.2)
    if query.isActive:
        with psycopg.connect(db_url) as db:
            db.execute("insert into starts (run) values (%s)", (run,))
    query.awaitTermination()


if __name__ == "__main__":
    main()
