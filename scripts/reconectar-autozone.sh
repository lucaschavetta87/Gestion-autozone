#!/bin/bash
# AUTOZONE - reconexion automatica de servicios (idempotente)
#
# Revisa la cadena que usa la web y la gestion:
#   apps Next.js  ->  autozone-rest-proxy (:8012)  ->  autozone-postgrest  ->  antartida-pg
#
# Solo inicia/reinicia contenedores de AUTOZONE. La base compartida
# `antartida-pg` NUNCA se reinicia si esta corriendo (la usan otras apps):
# unicamente se arranca si esta detenida.
set -uo pipefail

LOG=/var/log/autozone-reconnect.log
LOCK=/var/lock/autozone-reconnect.lock

exec 9>"$LOCK"
if ! flock -n 9; then
    echo "[$(date -Is)] otra ejecucion en curso, saliendo" >>"$LOG"
    exit 0
fi

exec >>"$LOG" 2>&1

log() { echo "[$(date -Is)] $*"; }

NET=antartida
PG=antartida-pg
PGRST=autozone-postgrest
PROXY=autozone-rest-proxy
PROXY_PORT=8012
APPS="e9oguqvial8yyqzntucgae1j 2lmxxo9irycfwtgqtoxspn3r"

state() { docker inspect -f '{{.State.Status}}' "$1" 2>/dev/null || echo missing; }
running() { [ "$(state "$1")" = "running" ]; }

ensure_network() {
    if docker network inspect "$NET" >/dev/null 2>&1; then
        return 0
    fi
    log "WARN red $NET no existe, creando"
    docker network create "$NET" >/dev/null 2>&1 || log "ERROR no se pudo crear la red $NET"
}

attach_network() {
    local c=$1
    if ! docker inspect "$c" >/dev/null 2>&1; then
        return 0
    fi
    if docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$c" 2>/dev/null | grep -qw "$NET"; then
        return 0
    fi
    log "conectando $c a la red $NET"
    docker network connect "$NET" "$c" >/dev/null 2>&1 || log "WARN no se pudo conectar $c a $NET"
}

wait_for_db() {
    local i
    for i in $(seq 1 30); do
        if docker exec "$PG" pg_isready -U postgres -d autozone >/dev/null 2>&1; then
            return 0
        fi
        sleep 2
    done
    return 1
}

proxy_code() {
    curl -s -o /dev/null -w '%{http_code}' --max-time 3 \
        "http://127.0.0.1:${PROXY_PORT}/rest/v1/stock?select=id&limit=1" 2>/dev/null || echo 000
}

wait_for_proxy() {
    local i
    for i in $(seq 1 20); do
        [ "$(proxy_code)" = "200" ] && return 0
        sleep 2
    done
    return 1
}

log "=== inicio reconexion (db=$(state "$PG"), postgrest=$(state "$PGRST"), proxy=$(state "$PROXY")) ==="

if ! docker info >/dev/null 2>&1; then
    log "ERROR Docker no responde, saliendo"
    exit 1
fi

ensure_network

# ---------------------------------------------------------------------------
# 1) Base de datos compartida: solo arrancar si esta detenida.
# ---------------------------------------------------------------------------
case "$(state "$PG")" in
    running)
        log "OK base $PG corriendo"
        ;;
    missing)
        log "ERROR el contenedor $PG no existe"
        ;;
    *)
        log "base $PG detenida, arrancando"
        docker start "$PG" >/dev/null 2>&1 || log "ERROR no se pudo arrancar $PG"
        ;;
esac

attach_network "$PG"

if running "$PG"; then
    if wait_for_db; then
        log "OK Postgres responde en $PG"
    else
        log "ERROR Postgres no responde (no se reinicia una base compartida)"
    fi
fi

# ---------------------------------------------------------------------------
# 2) PostgREST de AutoZone.
# ---------------------------------------------------------------------------
if ! running "$PGRST"; then
    log "postgrest $PGRST no esta corriendo ($(state "$PGRST")), arrancando"
    docker start "$PGRST" >/dev/null 2>&1 || log "ERROR no se pudo arrancar $PGRST"
fi
attach_network "$PGRST"

# ---------------------------------------------------------------------------
# 3) Proxy same-origin de AutoZone.
# ---------------------------------------------------------------------------
if ! running "$PROXY"; then
    log "proxy $PROXY no esta corriendo ($(state "$PROXY")), arrancando"
    docker start "$PROXY" >/dev/null 2>&1 || log "ERROR no se pudo arrancar $PROXY"
fi
attach_network "$PROXY"

# ---------------------------------------------------------------------------
# 4) Verificacion end-to-end y reinicio ordenado si algo quedo colgado.
# ---------------------------------------------------------------------------
if running "$PG" && running "$PGRST" && running "$PROXY"; then
    if wait_for_proxy; then
        log "OK proxy responde 200 en :$PROXY_PORT"
    else
        log "WARN el proxy no responde, reiniciando postgrest y proxy"
        docker restart "$PGRST" >/dev/null 2>&1 || log "ERROR reiniciando $PGRST"
        sleep 3
        docker restart "$PROXY" >/dev/null 2>&1 || log "ERROR reiniciando $PROXY"
        if wait_for_proxy; then
            log "OK proxy recuperado"
        else
            log "ERROR el proxy sigue sin responder (codigo $(proxy_code))"
        fi
    fi
else
    log "WARN no se pudo verificar el proxy (faltan contenedores)"
fi

# ---------------------------------------------------------------------------
# 5) Apps Next.js de Coolify (gestion y web).
# ---------------------------------------------------------------------------
for prefix in $APPS; do
    encontrados=0
    for c in $(docker ps -a --format '{{.Names}}' | grep -E "^${prefix}-" || true); do
        encontrados=1
        if ! running "$c"; then
            log "app $c detenida ($(state "$c")), arrancando"
            docker start "$c" >/dev/null 2>&1 || log "ERROR no se pudo arrancar $c"
        fi
    done
    if [ "$encontrados" -eq 0 ]; then
        log "WARN no hay contenedores para la app $prefix (Coolify deberia recrearlos)"
    fi
done

# ---------------------------------------------------------------------------
# 6) Kong de otros proyectos Supabase: solo si estan caidos o unhealthy.
#    No se tocan los que estan sanos.
# ---------------------------------------------------------------------------
for c in $(docker ps -a --format '{{.Names}}' | grep -E '^supabase-kong-' || true); do
    st=$(state "$c")
    health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$c" 2>/dev/null || echo none)
    if [ "$st" = "running" ] && [ "$health" = "unhealthy" ]; then
        log "Kong $c unhealthy, reiniciando"
        docker restart "$c" >/dev/null 2>&1 || log "ERROR reiniciando $c"
    elif [ "$st" = "exited" ] || [ "$st" = "created" ]; then
        log "Kong $c detenido ($st), arrancando"
        docker start "$c" >/dev/null 2>&1 || log "ERROR arrancando $c"
    fi
done

log "=== fin reconexion (db=$(state "$PG"), postgrest=$(state "$PGRST"), proxy=$(state "$PROXY"), http=$(proxy_code)) ==="
