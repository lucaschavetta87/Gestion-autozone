-- =============================================================================
-- Clientes Web + login con Google
-- -----------------------------------------------------------------------------
-- Agrega los datos que se guardan desde la web publica a la tabla `clientes`
-- (la misma que usa Cuentas Corrientes) y los campos extra de pedidos web.
--
-- Ejecutar una sola vez sobre la base `autozone`:
--   docker exec -i antartida-pg psql -U postgres -d autozone < clientes_web.sql
-- =============================================================================

alter table clientes
  add column if not exists email text,
  add column if not exists apellido text,
  add column if not exists google_sub text,
  add column if not exists avatar_url text,
  add column if not exists acceso_web boolean not null default false,
  add column if not exists activo boolean not null default true,
  add column if not exists actualizado_at timestamptz not null default now();

-- Un email y una cuenta de Google no pueden repetirse.
create unique index if not exists clientes_email_lower_key
  on clientes (lower(email)) where email is not null;

create unique index if not exists clientes_google_sub_key
  on clientes (google_sub) where google_sub is not null;

-- Datos del cliente logueado que quedan guardados con el pedido.
alter table pedidos_web
  add column if not exists cliente_email text,
  add column if not exists descuento numeric(5,2) not null default 0;

-- Indice para buscar rapido los pedidos de un cliente web.
create index if not exists pedidos_web_cliente_id_idx
  on pedidos_web (cliente_id);
