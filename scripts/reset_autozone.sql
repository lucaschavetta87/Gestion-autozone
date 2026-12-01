truncate table stock, categorias, subcategorias, subsubcategorias, clientes, ventas, ordenes, pedidos_web, portada_web, ml_productos_sync, ml_ventas restart identity cascade;
truncate table configuracion_web, ml_tokens restart identity cascade;

insert into configuracion_web (id, tema_activo, mensaje_tema, color_primario, color_secundario)
values ('config', null, '', '#dc2626', '#111827')
on conflict (id) do nothing;
