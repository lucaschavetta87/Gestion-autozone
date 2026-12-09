#!/usr/bin/env node
/**
 * Importa una lista de precios mensual (Excel) al stock del sistema.
 *
 * Reglas de esta lista:
 *  - Sector       -> categoría      (ej. AUTOMOTOR -> automotor)
 *  - Categoria    -> subcategoría   (ej. FUNDAS CUBRE ASIENTOS -> fundas cubre asientos)
 *  - C.LARGO      -> código principal (si falta, usa C.CORTO)
 *  - Descripción  -> nombre del producto
 *  - Precio de Lista -> precio MAYORISTA
 *  - precio minorista = mayorista + 25% (configurable con --recargo)
 *  - Unidad Por Bulto -> stock.unidades_por_bulto
 *  - Todos los productos quedan visibles en la web.
 *
 * Si dos filas comparten la descripción, se agrega el código al nombre para
 * respetar el índice único de `stock.nombre`: "FDA NATIVA N/G (F91F)".
 *
 * Uso:
 *   node scripts/importar-lista-precios.mjs "excel/LISTA ....xlsx" --dry-run
 *   node scripts/importar-lista-precios.mjs "excel/LISTA ....xlsx" --apply
 *
 * Opciones:
 *   --recargo=25     porcentaje que se suma al mayorista para el minorista
 *   --sin-imagenes   no genera/subes las imágenes de referencia
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSXNs from 'xlsx';
import { createClient } from '@supabase/supabase-js';

// `xlsx` es CommonJS: en ESM el namespace trae la API real en `default`.
const XLSX = XLSXNs.default ?? XLSXNs;

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUCKET = 'productos-imagenes';

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------
function leerEnvLocal() {
  const vars = {};
  for (const archivo of ['.env.local', '.env']) {
    const ruta = path.join(RAIZ, archivo);
    if (!fs.existsSync(ruta)) continue;
    for (const linea of fs.readFileSync(ruta, 'utf8').split(/\r?\n/)) {
      const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return vars;
}

const args = process.argv.slice(2);
const archivoArg = args.find((a) => !a.startsWith('--'));
const aplicar = args.includes('--apply');
const sinImagenes = args.includes('--sin-imagenes');
const recargoArg = args.find((a) => a.startsWith('--recargo='));
const RECARGO = recargoArg ? Number(recargoArg.split('=')[1]) : 25;

if (!archivoArg) {
  console.error('Uso: node scripts/importar-lista-precios.mjs "<archivo.xlsx>" --dry-run|--apply');
  process.exit(1);
}
if (!Number.isFinite(RECARGO) || RECARGO < 0) {
  console.error('El recargo debe ser un número mayor o igual a 0.');
  process.exit(1);
}

const archivoExcel = path.isAbsolute(archivoArg) ? archivoArg : path.join(RAIZ, archivoArg);
if (!fs.existsSync(archivoExcel)) {
  console.error(`No existe el archivo: ${archivoExcel}`);
  process.exit(1);
}

const env = leerEnvLocal();
const SUPABASE_URL =
  process.env.SUPABASE_INTERNAL_URL ||
  env.SUPABASE_INTERNAL_URL ||
  env.NEXT_PUBLIC_SUPABASE_URL ||
  'http://192.168.100.100:8012';
const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

if (!SUPABASE_KEY) {
  console.error('Falta NEXT_PUBLIC_SUPABASE_ANON_KEY (en .env.local o en el entorno).');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
const limpiarTexto = (valor) =>
  String(valor ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const sinAcentos = (valor) =>
  limpiarTexto(valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const slug = (valor) =>
  sinAcentos(valor)
    .toLowerCase()
    .replace(/\s*\/\s*/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

// Redondeo normal a 2 decimales: desde ,5 hacia arriba.
// Se suma un epsilon chico porque en punto flotante 4922.775 puede guardarse
// como 4922.774999... y Math.round lo redondearía para abajo.
const redondear = (valor) => Math.round((Number(valor) + 1e-9) * 100) / 100;

const titulo = (valor) =>
  sinAcentos(valor)
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());

const formatearPrecio = (valor) =>
  Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------------------------------------------------------------------------
// Lectura del Excel
// ---------------------------------------------------------------------------
const libro = XLSX.readFile(archivoExcel, { cellDates: false });
const hoja = libro.Sheets[libro.SheetNames[0]];
const filas = XLSX.utils.sheet_to_json(hoja, { header: 1, defval: '', raw: true });

const idxCabecera = filas.findIndex((fila) => {
  const texto = fila.map((c) => sinAcentos(c).toLowerCase()).join('|');
  return texto.includes('descrip') && texto.includes('corto') && texto.includes('largo');
});

if (idxCabecera < 0) {
  console.error('No encontré la fila de títulos (C.CORTO, C.LARGO, Descripción...).');
  process.exit(1);
}

const cabecera = filas[idxCabecera].map((c) => sinAcentos(c).toLowerCase());
const indice = (...patrones) =>
  cabecera.findIndex((col) => patrones.some((p) => p.test(col)));

const col = {
  corto: indice(/c\.?\s*corto/),
  largo: indice(/c\.?\s*largo/),
  sector: indice(/^sector$/),
  categoria: indice(/^categoria$/),
  descripcion: indice(/descrip|nombre|articulo/),
  precio: indice(/precio.*lista|lista.*precio/),
  bulto: indice(/bulto/),
};

const faltantes = Object.entries({ descripcion: col.descripcion, precio: col.precio }).filter(
  ([, v]) => v < 0
);
if (faltantes.length) {
  console.error(`Faltan columnas obligatorias: ${faltantes.map(([k]) => k).join(', ')}`);
  process.exit(1);
}
if (col.sector < 0 || col.categoria < 0) {
  console.warn('Aviso: el Excel no tiene columnas Sector/Categoría; se importará sin categoría por fila.');
}

const registros = [];
for (let i = idxCabecera + 1; i < filas.length; i++) {
  const fila = filas[i];
  if (!fila) continue;

  const descripcion = limpiarTexto(fila[col.descripcion]);
  if (!descripcion) continue;

  const corto = col.corto >= 0 ? limpiarTexto(fila[col.corto]) : '';
  const largo = col.largo >= 0 ? limpiarTexto(fila[col.largo]) : '';
  const codigo = largo || corto;
  if (!codigo) continue;

  const precio = Number(fila[col.precio]);
  if (!Number.isFinite(precio) || precio <= 0) {
    console.warn(`Fila ${i + 1}: precio inválido (${fila[col.precio]}), se omite "${descripcion}".`);
    continue;
  }

  const sector = col.sector >= 0 ? limpiarTexto(fila[col.sector]) : '';
  const categoriaExcel = col.categoria >= 0 ? limpiarTexto(fila[col.categoria]) : '';
  const unidades = col.bulto >= 0 ? Number(fila[col.bulto]) : 1;

  const mayorista = redondear(precio);
  registros.push({
    codigo,
    codigoCorto: corto,
    nombreBase: descripcion,
    sector,
    categoriaExcel,
    mayorista,
    minorista: redondear(mayorista * (1 + RECARGO / 100)),
    unidadesBulto: Number.isFinite(unidades) && unidades > 0 ? unidades : 1,
  });
}

if (!registros.length) {
  console.error('El Excel no tiene productos para importar.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Nombres únicos (stock.nombre es único)
// ---------------------------------------------------------------------------
const nombresUsados = new Set();
const nombresRepetidos = [];
for (const registro of registros) {
  const base = registro.nombreBase.toLowerCase();
  let final = registro.nombreBase;
  if (nombresUsados.has(base)) {
    final = `${registro.nombreBase} (${registro.codigo})`;
    nombresRepetidos.push(final);
  }
  registro.nombre = final;
  nombresUsados.add(final.toLowerCase());
}

// Categorías y subcategorías que se van a crear.
const categoriasMap = new Map();
const subcategoriasMap = new Map();
for (const registro of registros) {
  if (!registro.sector) continue;
  const catId = slug(registro.sector);
  if (!categoriasMap.has(catId)) {
    categoriasMap.set(catId, { id: catId, label: titulo(registro.sector) });
  }
  if (registro.categoriaExcel) {
    const clave = `${catId}|${registro.categoriaExcel.toLowerCase()}`;
    if (!subcategoriasMap.has(clave)) {
      subcategoriasMap.set(clave, {
        categoria: catId,
        nombre: registro.categoriaExcel,
      });
    }
  }
}

const contarPorCategoria = new Map();
for (const registro of registros) {
  const clave = registro.categoriaExcel || '(sin categoría)';
  contarPorCategoria.set(clave, (contarPorCategoria.get(clave) || 0) + 1);
}

// ---------------------------------------------------------------------------
// Resumen (siempre se muestra, antes de escribir)
// ---------------------------------------------------------------------------
console.log('='.repeat(78));
console.log(`Archivo: ${path.relative(RAIZ, archivoExcel)}`);
console.log(`Modo:    ${aplicar ? 'APLICAR CAMBIOS' : 'DRY-RUN (no escribe nada)'}`);
console.log(`Regla:   minorista = mayorista + ${RECARGO}%`);
console.log(`Filas importables: ${registros.length}`);
console.log(`Categorías (Sector): ${categoriasMap.size} -> ${[...categoriasMap.keys()].join(', ')}`);
console.log(`Subcategorías (Categoria): ${subcategoriasMap.size}`);
console.log(`Nombres repetidos renombrados: ${nombresRepetidos.length}`);
for (const nombre of nombresRepetidos.slice(0, 15)) console.log(`  - ${nombre}`);
if (nombresRepetidos.length > 15) console.log(`  ... y ${nombresRepetidos.length - 15} más`);
console.log('-'.repeat(78));
console.log('Productos por categoría:');
for (const [nombre, cantidad] of [...contarPorCategoria.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(cantidad).padStart(5)}  ${nombre}`);
}
console.log('-'.repeat(78));
console.log('Muestra de precios:');
for (const r of registros.slice(0, 5)) {
  console.log(
    `  ${r.codigo.padEnd(10)} mayorista $${formatearPrecio(r.mayorista).padStart(12)}  minorista $${formatearPrecio(r.minorista).padStart(12)}  bulto ${r.unidadesBulto} u. = $${formatearPrecio(redondear(r.mayorista * r.unidadesBulto))}`
  );
}
const controlPrecios = registros.every(
  (r) => Math.abs(r.minorista - redondear(r.mayorista * (1 + RECARGO / 100))) < 0.005
);
console.log(`Control ${RECARGO}%: ${controlPrecios ? 'OK' : 'ERROR'}`);
console.log('='.repeat(78));

if (!aplicar) {
  console.log('DRY-RUN: no se escribió nada. Para aplicar: --apply');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Imágenes de referencia por subcategoría
// ---------------------------------------------------------------------------
const PALETA = [
  '#DC2626', '#2563EB', '#059669', '#D97706', '#7C3AED',
  '#DB2777', '#0891B2', '#65A30D', '#EA580C', '#4F46E5',
];

function colorPara(valor) {
  let hash = 0;
  for (const letra of valor) hash = (hash * 31 + letra.charCodeAt(0)) >>> 0;
  return PALETA[hash % PALETA.length];
}

function dividirTexto(texto, maximo = 22) {
  const palabras = texto.split(' ');
  const lineas = [];
  let actual = '';
  for (const palabra of palabras) {
    const candidato = actual ? `${actual} ${palabra}` : palabra;
    if (candidato.length > maximo && actual) {
      lineas.push(actual);
      actual = palabra;
    } else {
      actual = candidato;
    }
  }
  if (actual) lineas.push(actual);
  return lineas.slice(0, 4);
}

function generarSvg(tituloTexto, subtitulo) {
  const color = colorPara(tituloTexto);
  const lineas = dividirTexto(tituloTexto.toUpperCase());
  const inicioY = 300 - (lineas.length - 1) * 34;
  const texto = lineas
    .map(
      (linea, i) =>
        `<text x="300" y="${inicioY + i * 68}" fill="#F8FAFC" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="700" text-anchor="middle">${linea.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <rect width="600" height="600" fill="#0F172A"/>
  <rect x="0" y="0" width="600" height="10" fill="${color}"/>
  <circle cx="300" cy="120" r="58" fill="${color}" opacity="0.18"/>
  <circle cx="300" cy="120" r="34" fill="${color}" opacity="0.35"/>
  ${texto}
  <text x="300" y="510" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="700" text-anchor="middle">AUTO ZONE</text>
  <text x="300" y="548" fill="#94A3B8" font-family="Arial, Helvetica, sans-serif" font-size="20" text-anchor="middle">${subtitulo.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>
</svg>`;
}

async function subirImagen(ruta, contenido, tipo) {
  const respuesta = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${ruta}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${SUPABASE_KEY}`,
      apikey: SUPABASE_KEY,
      'Content-Type': tipo,
      'x-upsert': 'true',
    },
    body: contenido,
  });
  if (!respuesta.ok) {
    throw new Error(`No se pudo subir ${ruta}: ${respuesta.status} ${await respuesta.text()}`);
  }
  return `/storage/v1/object/public/${BUCKET}/${ruta}`;
}

const imagenesPorSubcategoria = new Map();
if (!sinImagenes) {
  console.log('Generando y subiendo imágenes de referencia...');
  for (const [clave, sub] of subcategoriasMap) {
    const [catId] = clave.split('|');
    const nombreArchivo = `placeholders/${catId}-${slug(sub.nombre)}.svg`;
    const svg = generarSvg(sub.nombre, titulo(catId));
    try {
      const url = await subirImagen(nombreArchivo, svg, 'image/svg+xml');
      imagenesPorSubcategoria.set(clave, url);
    } catch (error) {
      console.warn(`  WARN ${error.message}`);
    }
  }
  console.log(`  Imágenes subidas: ${imagenesPorSubcategoria.size}/${subcategoriasMap.size}`);
}

// ---------------------------------------------------------------------------
// Escritura
// ---------------------------------------------------------------------------
async function main() {
  // 1) Categorías
  const { data: categoriasExistentes, error: errCat } = await supabase
    .from('categorias')
    .select('id, label, orden');
  if (errCat) throw new Error(`Leyendo categorías: ${errCat.message}`);

  const idsCategorias = new Set((categoriasExistentes || []).map((c) => c.id));
  let ordenSiguiente =
    Math.max(0, ...(categoriasExistentes || []).map((c) => Number(c.orden) || 0)) + 1;

  for (const categoria of categoriasMap.values()) {
    if (idsCategorias.has(categoria.id)) continue;
    const { error } = await supabase
      .from('categorias')
      .insert([{ ...categoria, orden: ordenSiguiente++ }]);
    if (error) throw new Error(`Creando categoría ${categoria.id}: ${error.message}`);
    console.log(`  + categoría ${categoria.id}`);
  }

  // 2) Subcategorías
  const { data: subcategoriasExistentes, error: errSub } = await supabase
    .from('subcategorias')
    .select('id, categoria, nombre');
  if (errSub) throw new Error(`Leyendo subcategorías: ${errSub.message}`);

  const clavesSub = new Set(
    (subcategoriasExistentes || []).map(
      (s) => `${s.categoria}|${String(s.nombre).trim().toLowerCase()}`
    )
  );
  for (const [clave, sub] of subcategoriasMap) {
    if (clavesSub.has(clave)) continue;
    const { error } = await supabase.from('subcategorias').insert([sub]);
    if (error) throw new Error(`Creando subcategoría ${sub.nombre}: ${error.message}`);
    console.log(`  + subcategoría ${sub.categoria} / ${sub.nombre}`);
  }

  // 3) Stock
  const { data: stockExistente, error: errStock } = await supabase
    .from('stock')
    .select('id, nombre, codigo');
  if (errStock) throw new Error(`Leyendo stock: ${errStock.message}`);

  const porCodigo = new Map();
  for (const item of stockExistente || []) {
    if (item.codigo) porCodigo.set(String(item.codigo).trim().toLowerCase(), item);
  }

  const paraCrear = [];
  const paraActualizar = [];
  const nombresOcupados = new Set(
    (stockExistente || []).map((item) => String(item.nombre).trim().toLowerCase())
  );

  for (const registro of registros) {
    const clave = registro.categoriaExcel
      ? `${slug(registro.sector)}|${registro.categoriaExcel.toLowerCase()}`
      : '';
    const imagen = imagenesPorSubcategoria.get(clave) || null;

    const existente = porCodigo.get(registro.codigo.toLowerCase());

    const datos = {
      codigo: registro.codigo,
      precio_mayorista: registro.mayorista,
      precio_minorista: registro.minorista,
      unidades_por_bulto: registro.unidadesBulto,
      categoria: registro.sector ? slug(registro.sector) : '',
      subcategoria: registro.categoriaExcel ? registro.categoriaExcel.toLowerCase() : null,
      subsubcategoria: null,
      ultima_actualizacion: new Date().toLocaleString('es-AR'),
    };

    if (existente) {
      // Si el producto ya existe se conserva su nombre actual para no chocar
      // con el índice único cuando se repite la importación mes a mes.
      paraActualizar.push({
        id: existente.id,
        ...datos,
        nombre: existente.nombre,
        ...(imagen ? { imagen_url: imagen } : {}),
      });
      continue;
    }

    let nombre = registro.nombreBase;
    if (nombresOcupados.has(nombre.toLowerCase())) {
      nombre = `${registro.nombreBase} (${registro.codigo})`;
    }
    let intento = 2;
    while (nombresOcupados.has(nombre.toLowerCase())) {
      nombre = `${registro.nombreBase} (${registro.codigo}-${intento++})`;
    }
    nombresOcupados.add(nombre.toLowerCase());

    paraCrear.push({
      ...datos,
      nombre,
      ...(imagen ? { imagen_url: imagen } : {}),
      variedades: [],
      sin_stock: false,
      visible_web: true,
    });
  }

  for (let i = 0; i < paraCrear.length; i += 200) {
    const lote = paraCrear.slice(i, i + 200);
    const { error } = await supabase.from('stock').insert(lote);
    if (error) throw new Error(`Insertando productos: ${error.message}`);
  }
  for (let i = 0; i < paraActualizar.length; i += 200) {
    const lote = paraActualizar.slice(i, i + 200);
    const { error } = await supabase.from('stock').upsert(lote, { onConflict: 'id' });
    if (error) throw new Error(`Actualizando productos: ${error.message}`);
  }

  // 4) Imagen de portada de cada categoría (Sector)
  for (const categoria of categoriasMap.values()) {
    if (sinImagenes) break;
    const nombreArchivo = `placeholders/sector-${categoria.id}.svg`;
    try {
      const url = await subirImagen(
        nombreArchivo,
        generarSvg(categoria.label, 'Categoría'),
        'image/svg+xml'
      );
      await supabase.from('categorias').update({ imagen_url: url }).eq('id', categoria.id);
    } catch (error) {
      console.warn(`  WARN imagen de categoría ${categoria.id}: ${error.message}`);
    }
  }

  console.log('='.repeat(78));
  console.log(`Listo. Creados: ${paraCrear.length} · Actualizados: ${paraActualizar.length}`);
  console.log('='.repeat(78));
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`);
  process.exit(1);
});
