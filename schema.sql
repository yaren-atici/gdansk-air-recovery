create table if not exists saved_plain (
    run text, station text, hour timestamp, pm10 double precision
);

create table if not exists saved_key (
    run text, station text, hour timestamp, pm10 double precision,
    primary key (run, station, hour)
);

create table if not exists rejected (
    run text, part int, pos bigint, message text,
    primary key (run, part, pos)
);

create table if not exists starts (
    run text, at timestamptz default now()
);

create index if not exists saved_plain_run on saved_plain (run);
