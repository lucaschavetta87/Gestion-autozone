-- =============================================================================
-- Unidades por bulto
-- -----------------------------------------------------------------------------
-- Guarda cuántas unidades trae el bulto de cada producto (listas de precios).
-- El "precio por bulto" no se guarda: se calcula como precio_mayorista ×
-- unidades_por_bulto para que nunca quede desactualizado si cambia el precio.
--
-- Ejecutar una sola vez sobre la base `autozone`:
--   docker exec -i antartida-pg psql -U postgres -d autozone < unidades_por_bulto.sql
-- =============================================================================

alter table stock
  add column if not exists unidades_por_bulto numeric not null default 1;

notify pgrst, 'reload schema';
