#!/bin/bash
# AUTOZONE - backup diario (base de datos + imagenes referenciadas)
#
# Destino: /mnt/storage/backups/autozone (HDD de 3TB).
# Guarda:
#   - dump completo de la base `autozone` (formato custom de pg_dump)
#   - copia de todas las imagenes referenciadas por el catalogo/configuracion
#     (se descargan a traves del proxy interno, porque el storage real esta
#     alojado en Supabase)
#   - retencion de 14 dias
set -euo pipefail

TS=$(date +%F_%H%M)
DEST=/mnt/storage/backups/autozone
LOG=/var/log/autozone-backup.log
PG=antartida-pg
PROXY=http://127.0.0.1:8012

if ! mountpoint -q /mnt/storage; then
    echo "[$(date -Is)] ERROR /mnt/storage no esta montado, se cancela el backup" >>"$LOG" 2>/dev/null || true
    exit 1
fi

mkdir -p "$DEST"
exec >>"$LOG" 2>&1

echo "[$(date -Is)] ===== backup start $TS ====="

# ---------------------------------------------------------------------------
# 1) Base de datos
# ---------------------------------------------------------------------------
DUMP="$DEST/autozone_${TS}.dump"
docker exec "$PG" pg_dump -U postgres -d autozone -Fc -f /tmp/autozone_backup.dump
docker cp "$PG":/tmp/autozone_backup.dump "$DUMP"
docker exec "$PG" rm -f /tmp/autozone_backup.dump
pg_restore --list "$DUMP" >/dev/null
echo "[$(date -Is)] dump BD OK $(du -h "$DUMP" | cut -f1)"

# ---------------------------------------------------------------------------
# 2) Imagenes referenciadas
# ---------------------------------------------------------------------------
FOTOS="$DEST/fotos_${TS}"
mkdir -p "$FOTOS"

URLS=$(docker exec -i "$PG" psql -U postgres -d autozone -At <<'SQL'
SELECT DISTINCT url FROM (
    SELECT btrim(imagen_url) AS url FROM stock
    UNION ALL SELECT btrim(imagen_url) FROM categorias
    UNION ALL SELECT btrim(imagen_url) FROM portada_web
    UNION ALL SELECT btrim(imagen_banner) FROM configuracion_web
    UNION ALL SELECT btrim(imagen_fondo) FROM configuracion_web
    UNION ALL
    SELECT btrim(v->>'imagen_url')
    FROM stock,
         jsonb_array_elements(
             CASE WHEN jsonb_typeof(variedades) = 'array' THEN variedades ELSE '[]'::jsonb END
         ) AS v
) AS t
WHERE url IS NOT NULL AND url <> '';
SQL
) || echo ""

: >"$FOTOS/_manifest.txt"
i=0
fallidas=0
while IFS= read -r url; do
    [ -z "$url" ] && continue
    case "$url" in
        /storage/*) origen="${PROXY}${url}" ;;
        http://*|https://*) origen="$url" ;;
        *) continue ;;
    esac

    i=$((i + 1))
    base=$(basename "${url%%\?*}" | tr -c 'A-Za-z0-9._-' '_' | cut -c1-80)
    [ -z "$base" ] && base="imagen"
    archivo=$(printf '%03d_%s' "$i" "$base")

    if curl -fsSL --max-time 30 "$origen" -o "$FOTOS/$archivo"; then
        echo "$url -> $archivo" >>"$FOTOS/_manifest.txt"
    else
        rm -f "$FOTOS/$archivo"
        echo "$url -> ERROR" >>"$FOTOS/_manifest.txt"
        fallidas=$((fallidas + 1))
        echo "[$(date -Is)] WARN no se pudo descargar $url"
    fi
done <<<"$URLS"

if [ "$i" -gt 0 ]; then
    tar -czf "$DEST/imagenes_${TS}.tar.gz" -C "$FOTOS" .
    gzip -t "$DEST/imagenes_${TS}.tar.gz"
    echo "[$(date -Is)] imagenes OK: $((i - fallidas))/$i ($(du -h "$DEST/imagenes_${TS}.tar.gz" | cut -f1))"
else
    echo "[$(date -Is)] sin imagenes referenciadas"
fi
rm -rf "$FOTOS"

# ---------------------------------------------------------------------------
# 3) Retencion
# ---------------------------------------------------------------------------
find "$DEST" -name 'autozone_*.dump' -mtime +14 -delete
find "$DEST" -name 'imagenes_*.tar.gz' -mtime +14 -delete

echo "[$(date -Is)] ===== backup OK $TS ($(ls "$DEST" | wc -l) archivos) ====="
