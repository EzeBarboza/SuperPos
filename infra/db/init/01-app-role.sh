#!/bin/sh
# Se ejecuta una sola vez, al crear el volumen de Postgres.
# Crea el usuario de la aplicación: sin superusuario, sin BYPASSRLS y sin ser
# dueño de las tablas (así Row-Level Security sí le aplica).
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-SQL
  CREATE ROLE pos_app LOGIN PASSWORD '${DB_APP_PASSWORD}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  GRANT CONNECT ON DATABASE "$POSTGRES_DB" TO pos_app;
SQL
