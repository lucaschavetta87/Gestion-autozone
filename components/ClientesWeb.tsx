"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../app/supabase';
import { useToast } from './ui/Avisos';

interface ClienteWeb {
  id: number;
  nombre: string | null;
  apellido: string | null;
  email: string | null;
  telefono: string | null;
  domicilio: string | null;
  localidad: string | null;
  codigo_postal: string | null;
  descuento_especial: number | string | null;
  avatar_url: string | null;
  activo: boolean | null;
  acceso_web: boolean | null;
  created_at?: string | null;
  actualizado_at?: string | null;
}

export default function ClientesWeb({ darkMode = true }: { darkMode?: boolean }) {
  const toast = useToast();
  const { confirmar } = toast;

  const [clientes, setClientes] = useState<ClienteWeb[]>([]);
  const [filtro, setFiltro] = useState('');
  const [cargando, setCargando] = useState(true);
  const [editando, setEditando] = useState<ClienteWeb | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  // Campos del formulario de edición.
  const [form, setForm] = useState({
    nombre: '',
    apellido: '',
    telefono: '',
    domicilio: '',
    localidad: '',
    codigo_postal: '',
    descuento_especial: '0',
    activo: true,
  });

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
    marginBottom: '15px',
    fontSize: '16px',
    boxSizing: 'border-box',
  };

  const cargarClientes = async () => {
    setCargando(true);
    const { data, error } = await supabase
      .from('clientes')
      .select('*')
      .eq('acceso_web', true)
      .order('nombre', { ascending: true });

    if (error) {
      toast.error('No se pudieron cargar los clientes web.');
    } else {
      setClientes((data as ClienteWeb[]) || []);
    }
    setCargando(false);
  };

  useEffect(() => {
    cargarClientes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const abrirEdicion = (cliente: ClienteWeb) => {
    setEditando(cliente);
    setForm({
      nombre: cliente.nombre || '',
      apellido: cliente.apellido || '',
      telefono: cliente.telefono || '',
      domicilio: cliente.domicilio || '',
      localidad: cliente.localidad || '',
      codigo_postal: cliente.codigo_postal || '',
      descuento_especial: String(Number(cliente.descuento_especial) || 0),
      activo: cliente.activo !== false,
    });
  };

  const guardar = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editando) return;

    const descuento = Number(form.descuento_especial);
    if (!Number.isFinite(descuento) || descuento < 0 || descuento > 100) {
      toast.avisar('El descuento debe estar entre 0% y 100%.', 'alerta');
      return;
    }

    setGuardando(true);
    const { error } = await supabase
      .from('clientes')
      .update({
        nombre: form.nombre.trim() || null,
        apellido: form.apellido.trim() || null,
        telefono: form.telefono.trim() || null,
        domicilio: form.domicilio.trim() || null,
        localidad: form.localidad.trim() || null,
        codigo_postal: form.codigo_postal.trim() || null,
        descuento_especial: descuento,
        activo: form.activo,
        actualizado_at: new Date().toISOString(),
      })
      .eq('id', editando.id);

    setGuardando(false);

    if (error) {
      toast.error('No se pudieron guardar los cambios.');
      return;
    }

    toast.exito('Cliente web actualizado.');
    setEditando(null);
    cargarClientes();
  };

  const alternarActivo = async (cliente: ClienteWeb) => {
    const nuevoEstado = cliente.activo === false;
    const { error } = await supabase
      .from('clientes')
      .update({ activo: nuevoEstado, actualizado_at: new Date().toISOString() })
      .eq('id', cliente.id);

    if (error) {
      toast.error('No se pudo cambiar el estado.');
      return;
    }
    toast.exito(nuevoEstado ? 'Cliente activado.' : 'Cliente desactivado.');
    setClientes((prev) =>
      prev.map((c) => (c.id === cliente.id ? { ...c, activo: nuevoEstado } : c))
    );
  };

  const eliminar = async (cliente: ClienteWeb) => {
    if (
      !(await confirmar({
        titulo: 'Quitar acceso web',
        mensaje: `¿Querés quitar el acceso web a ${cliente.nombre || cliente.email || 'este cliente'}? La cuenta se conserva en el sistema pero no podrá iniciar sesión.`,
        textoOk: 'Quitar acceso',
        peligro: true,
      }))
    ) {
      return;
    }

    const { error } = await supabase
      .from('clientes')
      .update({ acceso_web: false, activo: false, actualizado_at: new Date().toISOString() })
      .eq('id', cliente.id);

    if (error) {
      toast.error('No se pudo quitar el acceso.');
      return;
    }
    toast.exito('Acceso web quitado.');
    cargarClientes();
  };

  const filtrados = useMemo(() => {
    const termino = filtro.trim().toLowerCase();
    if (!termino) return clientes;
    return clientes.filter((cliente) => {
      const texto = [
        cliente.nombre,
        cliente.apellido,
        cliente.email,
        cliente.telefono,
        cliente.localidad,
        cliente.domicilio,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return texto.includes(termino);
    });
  }, [clientes, filtro]);

  const activos = clientes.filter((c) => c.activo !== false).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Encabezado con métricas */}
      <div
        style={{
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          gap: '16px',
          alignItems: 'stretch',
        }}
      >
        <div
          style={{
            flex: 2,
            backgroundColor: theme.card,
            border: `1px solid ${theme.border}`,
            borderRadius: '20px',
            padding: '20px 24px',
          }}
        >
          <h2 style={{ color: theme.text, margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>
            🌐 Clientes Web
          </h2>
          <p style={{ color: theme.subtext, margin: '6px 0 0', fontSize: '0.9rem' }}>
            Cuentas creadas al iniciar sesión con Google en la página pública.
          </p>
        </div>

        <div
          style={{
            flex: 1,
            backgroundColor: theme.card,
            border: `1px solid ${theme.border}`,
            borderRadius: '20px',
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            minWidth: isMobile ? '100%' : '220px',
          }}
        >
          <span style={{ color: theme.subtext, fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.5px' }}>
            CUENTAS WEB
          </span>
          <span style={{ color: theme.text, fontSize: '1.9rem', fontWeight: 900, fontFamily: 'monospace' }}>
            {clientes.length}
          </span>
          <span style={{ color: '#22c55e', fontSize: '0.8rem', fontWeight: 700 }}>
            {activos} activas
          </span>
        </div>
      </div>

      {/* Listado */}
      <div
        style={{
          backgroundColor: theme.card,
          border: `1px solid ${theme.border}`,
          borderRadius: '24px',
          padding: isMobile ? '18px 14px' : '24px',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: isMobile ? 'stretch' : 'center',
            flexDirection: isMobile ? 'column' : 'row',
            gap: '14px',
            marginBottom: '20px',
          }}
        >
          <h3 style={{ color: theme.text, margin: 0, fontWeight: 800 }}>
            Listado de clientes registrados
          </h3>
          <input
            placeholder="🔍 Buscar por nombre, email, teléfono..."
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            style={{ ...inputStyle, marginBottom: 0, width: isMobile ? '100%' : '340px' }}
          />
        </div>

        {cargando ? (
          <p style={{ color: theme.subtext, textAlign: 'center', padding: '30px 0' }}>
            Cargando clientes web...
          </p>
        ) : filtrados.length === 0 ? (
          <p style={{ color: theme.subtext, textAlign: 'center', padding: '30px 0' }}>
            Todavía no hay clientes web{clientes.length > 0 ? ' que coincidan con la búsqueda' : ''}.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {filtrados.map((cliente) => {
              const activo = cliente.activo !== false;
              const descuento = Number(cliente.descuento_especial) || 0;
              return (
                <div
                  key={cliente.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: isMobile ? 'flex-start' : 'center',
                    flexDirection: isMobile ? 'column' : 'row',
                    gap: '14px',
                    padding: '16px 18px',
                    borderRadius: '18px',
                    backgroundColor: theme.innerBox,
                    border: `1px solid ${theme.border}`,
                    opacity: activo ? 1 : 0.6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                    {cliente.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={cliente.avatar_url}
                        alt=""
                        style={{
                          width: '46px',
                          height: '46px',
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: `1px solid ${theme.border}`,
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '46px',
                          height: '46px',
                          borderRadius: '50%',
                          backgroundColor: '#334155',
                          color: '#e2e8f0',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 800,
                          flexShrink: 0,
                        }}
                      >
                        {(cliente.nombre || cliente.email || '?').charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ color: theme.text, fontWeight: 800, fontSize: '1.05rem' }}>
                          {`${cliente.nombre || ''} ${cliente.apellido || ''}`.trim() || 'Sin nombre'}
                        </span>
                        {descuento > 0 && (
                          <span
                            style={{
                              backgroundColor: 'rgba(139, 92, 246, 0.2)',
                              color: '#a78bfa',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: '6px',
                              border: '1px solid rgba(139, 92, 246, 0.3)',
                            }}
                          >
                            🎯 {descuento}% extra
                          </span>
                        )}
                        <span
                          style={{
                            backgroundColor: activo ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                            color: activo ? '#10b981' : '#f87171',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: '6px',
                          }}
                        >
                          {activo ? 'Activo' : 'Inactivo'}
                        </span>
                      </div>

                      <div style={{ color: theme.subtext, fontSize: '0.85rem', marginTop: '4px' }}>
                        ✉️ {cliente.email || 'Sin email'}
                      </div>
                      <div style={{ color: theme.subtext, fontSize: '0.85rem', marginTop: '2px' }}>
                        📞 {cliente.telefono || 'Sin teléfono'}
                      </div>
                      {(cliente.localidad || cliente.domicilio) && (
                        <div style={{ color: theme.subtext, fontSize: '0.85rem', marginTop: '2px' }}>
                          📍 {[cliente.domicilio, cliente.localidad, cliente.codigo_postal].filter(Boolean).join(', ')}
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      gap: '8px',
                      flexWrap: 'wrap',
                      width: isMobile ? '100%' : 'auto',
                      justifyContent: isMobile ? 'flex-start' : 'flex-end',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => abrirEdicion(cliente)}
                      style={{
                        padding: '9px 14px',
                        borderRadius: '10px',
                        border: 'none',
                        backgroundColor: '#3b82f6',
                        color: '#fff',
                        fontWeight: 700,
                        cursor: 'pointer',
                        fontSize: '0.85rem',
                      }}
                    >
                      ✏️ Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => alternarActivo(cliente)}
                      style={{
                        padding: '9px 14px',
                        borderRadius: '10px',
                        border: 'none',
                        backgroundColor: activo ? '#f59e0b' : '#10b981',
                        color: '#fff',
                        fontWeight: 700,
                        cursor: 'pointer',
                        fontSize: '0.85rem',
                      }}
                    >
                      {activo ? '⏸️ Desactivar' : '▶️ Activar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => eliminar(cliente)}
                      style={{
                        padding: '9px 14px',
                        borderRadius: '10px',
                        border: 'none',
                        backgroundColor: darkMode ? '#2d1a1a' : '#fee2e2',
                        color: '#f87171',
                        fontWeight: 700,
                        cursor: 'pointer',
                        fontSize: '0.85rem',
                      }}
                    >
                      🚫 Quitar acceso
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal de edición */}
      {editando && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9000,
            backgroundColor: 'rgba(2, 6, 23, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '18px',
          }}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={guardar}
            style={{
              width: '100%',
              maxWidth: '640px',
              maxHeight: '92vh',
              overflowY: 'auto',
              backgroundColor: theme.card,
              border: `1px solid ${theme.border}`,
              borderRadius: '22px',
              padding: '24px',
              boxSizing: 'border-box',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div>
                <h3 style={{ color: theme.text, margin: 0, fontWeight: 900 }}>Editar cliente web</h3>
                <p style={{ color: theme.subtext, margin: '4px 0 0', fontSize: '0.85rem' }}>
                  {editando.email || 'Sin email'} · El email y la cuenta de Google no se pueden cambiar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditando(null)}
                style={{
                  border: 'none',
                  background: theme.innerBox,
                  color: theme.subtext,
                  borderRadius: '10px',
                  padding: '8px 12px',
                  cursor: 'pointer',
                  fontWeight: 800,
                }}
              >
                ✕
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '14px',
                marginTop: '20px',
              }}
            >
              <label style={{ color: theme.subtext, fontSize: '0.78rem', fontWeight: 800 }}>
                NOMBRE
                <input
                  style={inputStyle}
                  value={form.nombre}
                  onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                />
              </label>
              <label style={{ color: theme.subtext, fontSize: '0.78rem', fontWeight: 800 }}>
                APELLIDO
                <input
                  style={inputStyle}
                  value={form.apellido}
                  onChange={(e) => setForm({ ...form, apellido: e.target.value })}
                />
              </label>
              <label style={{ color: theme.subtext, fontSize: '0.78rem', fontWeight: 800 }}>
                TELÉFONO
                <input
                  style={inputStyle}
                  value={form.telefono}
                  onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                />
              </label>
              <label style={{ color: theme.subtext, fontSize: '0.78rem', fontWeight: 800 }}>
                DOMICILIO
                <input
                  style={inputStyle}
                  value={form.domicilio}
                  onChange={(e) => setForm({ ...form, domicilio: e.target.value })}
                />
              </label>
              <label style={{ color: theme.subtext, fontSize: '0.78rem', fontWeight: 800 }}>
                LOCALIDAD
                <input
                  style={inputStyle}
                  value={form.localidad}
                  onChange={(e) => setForm({ ...form, localidad: e.target.value })}
                />
              </label>
              <label style={{ color: theme.subtext, fontSize: '0.78rem', fontWeight: 800 }}>
                CÓDIGO POSTAL
                <input
                  style={inputStyle}
                  value={form.codigo_postal}
                  onChange={(e) => setForm({ ...form, codigo_postal: e.target.value })}
                />
              </label>
              <label style={{ color: theme.subtext, fontSize: '0.78rem', fontWeight: 800 }}>
                DESCUENTO EXTRA (%) sobre mayorista
                <input
                  type="number"
                  min="0"
                  max="100"
                  style={inputStyle}
                  value={form.descuento_especial}
                  onChange={(e) => setForm({ ...form, descuento_especial: e.target.value })}
                />
              </label>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: theme.text,
                  fontSize: '0.9rem',
                  fontWeight: 700,
                  marginTop: '10px',
                }}
              >
                <input
                  type="checkbox"
                  checked={form.activo}
                  onChange={(e) => setForm({ ...form, activo: e.target.checked })}
                  style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                />
                Cuenta activa (puede iniciar sesión)
              </label>
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '22px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setEditando(null)}
                style={{
                  padding: '12px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: theme.innerBox,
                  color: theme.text,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando}
                style={{
                  padding: '12px 22px',
                  borderRadius: '10px',
                  border: 'none',
                  backgroundColor: guardando ? '#94a3b8' : '#10b981',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: guardando ? 'not-allowed' : 'pointer',
                }}
              >
                {guardando ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
