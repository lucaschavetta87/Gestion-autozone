"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../app/supabase';
import { useToast } from './ui/Avisos';

interface Emisor {
  id: number;
  nombre: string;
  cuit: string | null;
  razon_social: string | null;
  condicion_iva: string | null;
  punto_venta: number | null;
  ambiente: string | null;
  domicilio: string | null;
  ingresos_brutos: string | null;
  inicio_actividades: string | null;
  certificado_cargado: boolean | null;
  clave_cargada: boolean | null;
  certificado_vencimiento: string | null;
  activo: boolean | null;
}

const FORM_VACIO = {
  id: '' as string | number,
  nombre: '',
  cuit: '',
  razon_social: '',
  condicion_iva: 'responsable_inscripto',
  punto_venta: '1',
  ambiente: 'homologacion',
  domicilio: '',
  ingresos_brutos: '',
  inicio_actividades: '',
};

export default function Facturacion({ darkMode = true }: { darkMode?: boolean }) {
  const toast = useToast();

  const [emisores, setEmisores] = useState<Emisor[]>([]);
  const [activoId, setActivoId] = useState<number | null>(null);
  const [form, setForm] = useState({ ...FORM_VACIO });
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [comprobantes, setComprobantes] = useState<any[]>([]);
  const [isMobile, setIsMobile] = useState(false);

  const emisorActivo = useMemo(
    () => emisores.find((e) => e.id === activoId) || null,
    [emisores, activoId]
  );

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const theme = {
    card: darkMode ? '#1e293b' : '#ffffff',
    bg: darkMode ? '#0f172a' : '#f8fafc',
    text: darkMode ? '#f8fafc' : '#0f172a',
    subtext: darkMode ? '#94a3b8' : '#64748b',
    border: darkMode ? '#334155' : '#e2e8f0',
    input: darkMode ? '#0f172a' : '#ffffff',
    innerBox: darkMode ? '#0f172a' : '#f1f5f9',
    accent: '#8B5CF6',
  };

  const inputStyle: React.CSSProperties = {
    padding: '12px',
    borderRadius: '10px',
    border: `1px solid ${theme.border}`,
    backgroundColor: theme.input,
    color: theme.text,
    width: '100%',
    outline: 'none',
    fontSize: '16px',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    fontSize: '0.75rem',
    fontWeight: 800,
    color: theme.subtext,
    display: 'block',
    marginBottom: '5px',
    letterSpacing: '0.03em',
    textTransform: 'uppercase',
  };

  const cardStyle: React.CSSProperties = {
    backgroundColor: theme.card,
    border: `1px solid ${theme.border}`,
    borderRadius: '20px',
    padding: isMobile ? '18px 14px' : '22px 24px',
  };

  const cargarEmisores = async (seleccionar?: number) => {
    setCargando(true);
    const { data, error } = await supabase
      .from('facturacion_emisores')
      .select('*')
      .order('id', { ascending: true });
    setCargando(false);

    if (error) {
      toast.error(`No se pudieron cargar los emisores: ${error.message}`);
      return;
    }

    const lista = (data as Emisor[]) || [];
    setEmisores(lista);
    setActivoId((prev) => {
      const candidato = seleccionar ?? prev;
      if (candidato && lista.some((e) => e.id === candidato)) return candidato;
      return lista[0]?.id ?? null;
    });
  };

  const cargarComprobantes = async (emisorId: number | null) => {
    if (!emisorId) {
      setComprobantes([]);
      return;
    }
    const { data } = await supabase
      .from('facturacion_comprobantes')
      .select('*')
      .eq('emisor_id', emisorId)
      .order('fecha', { ascending: false })
      .limit(50);
    setComprobantes(data || []);
  };

  useEffect(() => {
    cargarEmisores();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Al cambiar de pestaña, el formulario se completa con ese emisor.
  useEffect(() => {
    if (!emisorActivo) {
      setForm({ ...FORM_VACIO });
      return;
    }
    setForm({
      id: emisorActivo.id,
      nombre: emisorActivo.nombre || '',
      cuit: emisorActivo.cuit || '',
      razon_social: emisorActivo.razon_social || '',
      condicion_iva: emisorActivo.condicion_iva || 'responsable_inscripto',
      punto_venta: String(emisorActivo.punto_venta ?? 1),
      ambiente: emisorActivo.ambiente || 'homologacion',
      domicilio: emisorActivo.domicilio || '',
      ingresos_brutos: emisorActivo.ingresos_brutos || '',
      inicio_actividades: emisorActivo.inicio_actividades || '',
    });
    cargarComprobantes(emisorActivo.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emisorActivo?.id]);

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!String(form.cuit).replace(/\D/g, '')) {
      toast.avisar('Ingresá el CUIT del emisor.', 'alerta');
      return;
    }
    if (!String(form.nombre).trim()) {
      toast.avisar('Poné un nombre para identificar la pestaña.', 'alerta');
      return;
    }

    setGuardando(true);
    const datos = {
      nombre: String(form.nombre).trim(),
      cuit: String(form.cuit).replace(/\D/g, '') || null,
      razon_social: String(form.razon_social).trim() || null,
      condicion_iva: form.condicion_iva || 'responsable_inscripto',
      punto_venta: Number(form.punto_venta) || 1,
      ambiente: form.ambiente === 'produccion' ? 'produccion' : 'homologacion',
      domicilio: String(form.domicilio).trim() || null,
      ingresos_brutos: String(form.ingresos_brutos).trim() || null,
      inicio_actividades: form.inicio_actividades || null,
      actualizado_at: new Date().toISOString(),
    };

    const { error } = form.id
      ? await supabase.from('facturacion_emisores').update(datos).eq('id', form.id)
      : await supabase.from('facturacion_emisores').insert([datos]);

    setGuardando(false);

    if (error) {
      toast.error(`No se pudo guardar: ${error.message}`);
      return;
    }
    toast.exito('Configuración del emisor guardada.');
    await cargarEmisores(Number(form.id) || undefined);
  };

  const agregarEmisor = async () => {
    const nombre = `Emisor ${emisores.length + 1}`;
    const { data, error } = await supabase
      .from('facturacion_emisores')
      .insert([{ nombre }])
      .select()
      .single();
    if (error || !data) {
      toast.error('No se pudo crear el emisor.');
      return;
    }
    await cargarEmisores(data.id);
  };

  const probarConexion = () => {
    if (!emisorActivo?.cuit) {
      toast.avisar('Primero cargá y guardá el CUIT del emisor.', 'alerta');
      return;
    }
    if (!emisorActivo?.certificado_cargado || !emisorActivo?.clave_cargada) {
      toast.avisar(
        'Faltan el certificado y la clave privada. La conexión con ARCA se habilita cuando estén cargados.',
        'alerta',
        7000
      );
      return;
    }
    toast.avisar('La prueba contra ARCA se habilita en el próximo paso.', 'info');
  };

  const estadoChip = (ok: boolean, textoOk: string, textoFalta: string) => (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '5px 12px',
        borderRadius: '999px',
        fontSize: '0.78rem',
        fontWeight: 800,
        backgroundColor: ok ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.15)',
        color: ok ? '#10b981' : '#f59e0b',
        border: `1px solid ${ok ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'}`,
      }}
    >
      {ok ? '✓' : '•'} {ok ? textoOk : textoFalta}
    </span>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', width: '100%' }}>
      {/* Aviso de modo prueba */}
      <div
        style={{
          ...cardStyle,
          border: '1px solid rgba(245,158,11,0.5)',
          backgroundColor: darkMode ? 'rgba(245,158,11,0.08)' : '#fffbeb',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          padding: isMobile ? '14px' : '16px 22px',
        }}
      >
        <span style={{ fontSize: '1.4rem' }}>🧪</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ color: '#f59e0b', fontWeight: 900, fontSize: '0.95rem' }}>
            MODO PRUEBA · Homologación de ARCA
          </div>
          <div style={{ color: theme.subtext, fontSize: '0.85rem', marginTop: '2px' }}>
            El módulo está armado. Falta cargar los certificados y la configuración de cada CUIT.
          </div>
        </div>
      </div>

      {/* Pestañas por emisor */}
      <div
        style={{
          display: 'flex',
          gap: '10px',
          flexWrap: 'wrap',
          alignItems: 'center',
          backgroundColor: theme.card,
          border: `1px solid ${theme.border}`,
          borderRadius: '16px',
          padding: '10px',
        }}
      >
        {emisores.map((emisor) => {
          const activo = emisor.id === activoId;
          return (
            <button
              key={emisor.id}
              type="button"
              onClick={() => setActivoId(emisor.id)}
              style={{
                padding: '10px 18px',
                borderRadius: '12px',
                border: `1px solid ${activo ? 'transparent' : theme.border}`,
                backgroundColor: activo ? theme.accent : 'transparent',
                color: activo ? '#ffffff' : theme.subtext,
                fontWeight: 800,
                fontSize: '0.88rem',
                cursor: 'pointer',
                transition: 'all 0.2s',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: '1px',
              }}
            >
              <span>{emisor.nombre || `Emisor ${emisor.id}`}</span>
              <span style={{ fontSize: '0.7rem', fontWeight: 600, opacity: 0.85 }}>
                {emisor.cuit ? `CUIT ${emisor.cuit}` : 'CUIT sin configurar'}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={agregarEmisor}
          style={{
            padding: '10px 16px',
            borderRadius: '12px',
            border: `1px dashed ${theme.border}`,
            backgroundColor: 'transparent',
            color: theme.subtext,
            fontWeight: 800,
            fontSize: '0.85rem',
            cursor: 'pointer',
          }}
        >
          ➕ Agregar emisor
        </button>
      </div>

      {cargando ? (
        <div style={{ ...cardStyle, textAlign: 'center', color: theme.subtext, padding: '40px' }}>
          Cargando configuración...
        </div>
      ) : !emisorActivo ? (
        <div style={{ ...cardStyle, textAlign: 'center', color: theme.subtext, padding: '40px' }}>
          No hay emisores. Agregá uno para empezar.
        </div>
      ) : (
        <>
          {/* Datos del emisor */}
          <form onSubmit={guardar} style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '18px' }}>
              <h2 style={{ margin: 0, color: theme.text, fontSize: '1.2rem', fontWeight: 900 }}>
                🧾 Configuración del emisor
              </h2>
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  padding: '4px 10px',
                  borderRadius: '999px',
                  backgroundColor: form.ambiente === 'produccion' ? 'rgba(239,68,68,0.15)' : 'rgba(59,130,246,0.15)',
                  color: form.ambiente === 'produccion' ? '#f87171' : '#3b82f6',
                }}
              >
                {form.ambiente === 'produccion' ? 'PRODUCCIÓN' : 'HOMOLOGACIÓN'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
              <label>
                <span style={labelStyle}>Nombre de la pestaña *</span>
                <input style={inputStyle} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej: AUTO ZONE" />
              </label>
              <label>
                <span style={labelStyle}>CUIT *</span>
                <input style={inputStyle} value={form.cuit} onChange={(e) => setForm({ ...form, cuit: e.target.value })} placeholder="Ej: 20123456789" inputMode="numeric" />
              </label>
              <label>
                <span style={labelStyle}>Razón social</span>
                <input style={inputStyle} value={form.razon_social} onChange={(e) => setForm({ ...form, razon_social: e.target.value })} placeholder="Ej: AUTO ZONE S.R.L." />
              </label>
              <label>
                <span style={labelStyle}>Condición frente al IVA</span>
                <select style={inputStyle} value={form.condicion_iva} onChange={(e) => setForm({ ...form, condicion_iva: e.target.value })}>
                  <option value="responsable_inscripto">Responsable Inscripto</option>
                  <option value="monotributo">Monotributo</option>
                  <option value="exento">Exento</option>
                </select>
              </label>
              <label>
                <span style={labelStyle}>Punto de venta</span>
                <input style={inputStyle} type="number" min="1" value={form.punto_venta} onChange={(e) => setForm({ ...form, punto_venta: e.target.value })} />
              </label>
              <label>
                <span style={labelStyle}>Ambiente</span>
                <select style={inputStyle} value={form.ambiente} onChange={(e) => setForm({ ...form, ambiente: e.target.value })}>
                  <option value="homologacion">Homologación (prueba)</option>
                  <option value="produccion">Producción</option>
                </select>
              </label>
              <label>
                <span style={labelStyle}>Domicilio comercial</span>
                <input style={inputStyle} value={form.domicilio} onChange={(e) => setForm({ ...form, domicilio: e.target.value })} placeholder="Calle, número, localidad" />
              </label>
              <label>
                <span style={labelStyle}>Ingresos brutos</span>
                <input style={inputStyle} value={form.ingresos_brutos} onChange={(e) => setForm({ ...form, ingresos_brutos: e.target.value })} placeholder="N° o Convenio Multilateral" />
              </label>
              <label>
                <span style={labelStyle}>Inicio de actividades</span>
                <input style={inputStyle} type="date" value={form.inicio_actividades || ''} onChange={(e) => setForm({ ...form, inicio_actividades: e.target.value })} />
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '18px' }}>
              <button
                type="submit"
                disabled={guardando}
                style={{
                  padding: '12px 24px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: guardando ? '#94a3b8' : '#3b82f6',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: guardando ? 'not-allowed' : 'pointer',
                }}
              >
                {guardando ? 'Guardando...' : '💾 Guardar configuración'}
              </button>
            </div>
          </form>

          {/* Credenciales */}
          <div style={cardStyle}>
            <h2 style={{ margin: '0 0 6px', color: theme.text, fontSize: '1.2rem', fontWeight: 900 }}>
              🔐 Certificado y clave privada
            </h2>
            <p style={{ margin: '0 0 16px', color: theme.subtext, fontSize: '0.88rem' }}>
              Credenciales que ARCA pide para autenticar este CUIT. Se guardan cifradas del lado del servidor,
              nunca en el navegador.
            </p>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '16px' }}>
              {estadoChip(!!emisorActivo.certificado_cargado, 'Certificado cargado', 'Certificado sin cargar')}
              {estadoChip(!!emisorActivo.clave_cargada, 'Clave privada cargada', 'Clave privada sin cargar')}
              {emisorActivo.certificado_vencimiento &&
                estadoChip(true, `Vence ${new Date(emisorActivo.certificado_vencimiento).toLocaleDateString('es-AR')}`, '')}
            </div>

            <div
              style={{
                padding: '16px',
                borderRadius: '14px',
                border: `2px dashed ${theme.border}`,
                backgroundColor: theme.innerBox,
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <input
                  type="file"
                  accept=".crt,.pem,.cer"
                  disabled
                  style={{ ...inputStyle, opacity: 0.55, cursor: 'not-allowed', flex: '1 1 240px' }}
                />
                <input
                  type="file"
                  accept=".key,.pem"
                  disabled
                  style={{ ...inputStyle, opacity: 0.55, cursor: 'not-allowed', flex: '1 1 240px' }}
                />
              </div>
              <span style={{ color: theme.subtext, fontSize: '0.82rem' }}>
                ⏳ La subida segura de certificados se habilita en el próximo paso (almacenamiento cifrado).
              </span>
            </div>

            <div style={{ marginTop: '14px', color: theme.subtext, fontSize: '0.82rem', lineHeight: 1.55 }}>
              Mientras tanto, los certificados se tramitan en ARCA con clave fiscal:
              <br />1. Generar clave privada y CSR.
              <br />2. Subir el CSR en “Administración de Certificados Digitales” y descargar el <strong>.crt</strong>.
              <br />3. Asociar el certificado al servicio <strong>Facturación Electrónica</strong>.
              <br />4. Crear el punto de venta en “Puntos de Venta”.
            </div>
          </div>

          {/* Conexión ARCA */}
          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'center', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <h2 style={{ margin: 0, color: theme.text, fontSize: '1.2rem', fontWeight: 900 }}>🔌 Conexión con ARCA</h2>
                <p style={{ margin: '4px 0 0', color: theme.subtext, fontSize: '0.88rem' }}>
                  Prueba el WSAA y consulta el último comprobante del punto de venta {form.punto_venta}.
                </p>
              </div>
              <button
                type="button"
                onClick={probarConexion}
                style={{
                  padding: '11px 20px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: '#8b5cf6',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                ⚡ Probar conexión
              </button>
            </div>
          </div>

          {/* Comprobantes */}
          <div style={cardStyle}>
            <h2 style={{ margin: '0 0 14px', color: theme.text, fontSize: '1.2rem', fontWeight: 900 }}>
              📄 Comprobantes emitidos
            </h2>
            {comprobantes.length === 0 ? (
              <div style={{ padding: '26px', borderRadius: '14px', backgroundColor: theme.innerBox, border: `1px dashed ${theme.border}`, textAlign: 'center', color: theme.subtext, fontSize: '0.9rem' }}>
                Todavía no hay comprobantes emitidos para este emisor.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {comprobantes.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: isMobile ? 'flex-start' : 'center',
                      flexDirection: isMobile ? 'column' : 'row',
                      gap: '8px',
                      padding: '12px 16px',
                      borderRadius: '12px',
                      backgroundColor: theme.innerBox,
                      border: `1px solid ${theme.border}`,
                    }}
                  >
                    <div style={{ color: theme.text, fontWeight: 700, fontSize: '0.9rem' }}>
                      #{String(c.punto_venta).padStart(4, '0')}-{String(c.numero || 0).padStart(8, '0')} ·{' '}
                      {c.receptor_nombre || 'Consumidor final'}
                    </div>
                    <div style={{ color: theme.subtext, fontSize: '0.85rem' }}>
                      CAE {c.cae || '—'} · ${Number(c.total || 0).toLocaleString('es-AR')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
