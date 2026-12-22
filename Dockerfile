FROM python:3.12-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends default-jre-headless procps \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements-spark.txt .
RUN pip install --no-cache-dir -r requirements-spark.txt

# the kafka jars are downloaded here once, so a restart does not wait for them
ENV PYSPARK_SUBMIT_ARGS="--packages org.apache.spark:spark-sql-kafka-0-10_2.13:4.0.5 pyspark-shell"
RUN python -c "from pyspark.sql import SparkSession; SparkSession.builder.master('local[1]').getOrCreate().stop()"

COPY src src
COPY data/stations.csv data/stations.csv

ENV PYTHONUNBUFFERED=1
CMD ["python", "src/stream.py"]
