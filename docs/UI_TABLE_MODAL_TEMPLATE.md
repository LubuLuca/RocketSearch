# UI Template: Tabella Full-Screen + Modale Dettaglio

Pattern architetturale estratto dal gestionale SM per creare pagine CRUD con tabella responsive e modale di dettaglio. Riutilizzabile in qualsiasi progetto React + Express + SQLite.

---

## 1. Architettura

**Pattern:** Pagina full-screen con tabella responsive. Click su riga apre modale centrato con dettaglio completo e form di modifica.

**Stack:** React + Vite, inline styles, nessun framework CSS, lucide-react per icone.

**Componenti:**
- `ListPage.jsx` — tabella + pills di conteggio + filtri + ricerca + paginazione
- `DetailModal.jsx` — modale overlay con sezioni collassabili, dirty tracking, conferma modifiche non salvate

**Flusso dati:**
1. ListPage carica lista via `GET /api/items` + conteggi via `GET /api/items/counts`
2. Click riga -> apre DetailModal con dati item
3. DetailModal carica dettaglio completo via `GET /api/items/:id`
4. Salvataggio via `PATCH /api/items/:id` con optimistic locking (version field)
5. Dopo save, ListPage si aggiorna silenziosamente

---

## 2. Struttura File

```
project/
  client/src/
    pages/ListPage.jsx            # Tabella + pills + filtri + stato
    components/DetailModal.jsx    # Modale dettaglio + form
    components/MultiSelectFilter.jsx  # Dropdown filtro multi-selezione
    utils/format.js               # Helper formattazione date, badge, valute
  server/
    routes/items.js               # API CRUD + conteggi + filtri
```

---

## 3. Codice Template

### 3.1 ListPage.jsx

```jsx
import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { Search, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, X } from 'lucide-react'
import DetailModal from '../components/DetailModal'

// -- Font monospace per codici e numeri
const MONO = "'DM Mono', monospace"

// -- Stili riutilizzabili
const inputStyle = {
  padding: '7px 12px', borderRadius: 6, border: '1px solid #E5E7EB',
  fontSize: 13, outline: 'none', background: '#fff', color: '#111827',
}

const thStyle = {
  padding: '10px 12px', textAlign: 'left', fontSize: 10, fontWeight: 600,
  textTransform: 'uppercase', letterSpacing: 1.2, color: '#6B7280',
  borderBottom: '2px solid #E5E7EB', whiteSpace: 'nowrap',
  // sticky header: resta visibile durante lo scroll della tabella
  position: 'sticky', top: 0, zIndex: 10, background: '#fff',
}

const tdStyle = {
  padding: '10px 12px', fontSize: 13, whiteSpace: 'nowrap',
  borderBottom: '1px solid #F3F4F6',
}

// ---------------------------------------------------------------------------
// SortHeader — header colonna cliccabile per ordinamento ASC/DESC
// ---------------------------------------------------------------------------
function SortHeader({ label, field, currentSort, currentOrder, onSort, style }) {
  const active = currentSort === field
  const icon = active ? (currentOrder === 'asc' ? ' ↑' : ' ↓') : ''
  return (
    <th
      style={{ ...style, cursor: 'pointer', userSelect: 'none' }}
      onClick={() => {
        if (active) onSort(field, currentOrder === 'asc' ? 'desc' : 'asc')
        else onSort(field, 'desc')
      }}
    >
      {label}{icon}
    </th>
  )
}

// ---------------------------------------------------------------------------
// ExpandedRow — riga espansa con dettagli rapidi + bottone "Dettaglio completo"
// ---------------------------------------------------------------------------
function ExpandedRow({ item, colSpan, onOpenModal }) {
  const lbl = {
    color: '#9CA3AF', fontSize: 9, textTransform: 'uppercase',
    letterSpacing: 0.5, marginBottom: 1, fontWeight: 600,
  }
  return (
    <tr>
      <td colSpan={colSpan} style={{
        padding: 0, background: '#F9FAFB', borderBottom: '2px solid #E5E7EB',
      }}>
        <div style={{
          padding: '10px 20px', display: 'flex', alignItems: 'flex-start', gap: 16,
        }}>
          <div style={{
            flex: 1, display: 'flex', flexWrap: 'wrap',
            gap: '6px 1.5rem', fontSize: 12, alignItems: 'start',
          }}>
            {/* Aggiungi qui i campi di riepilogo */}
            <div>
              <div style={lbl}>Campo 1</div>
              <div>{item.field1 || '—'}</div>
            </div>
            <div>
              <div style={lbl}>Campo 2</div>
              <div style={{ fontFamily: MONO }}>{item.field2 || '—'}</div>
            </div>
          </div>
          <button
            onClick={() => onOpenModal(item)}
            style={{
              padding: '6px 14px', borderRadius: 6, fontSize: 12, fontWeight: 600,
              cursor: 'pointer', border: '1px solid #D1D5DB', background: '#fff',
              color: '#374151', whiteSpace: 'nowrap', flexShrink: 0, alignSelf: 'center',
            }}
          >
            Dettaglio completo
          </button>
        </div>
      </td>
    </tr>
  )
}

// ---------------------------------------------------------------------------
// ListPage — componente principale
// ---------------------------------------------------------------------------
export default function ListPage() {
  // -- Dati
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [total, setTotal] = useState(0)
  const [pages, setPages] = useState(0)
  const [conteggi, setConteggi] = useState({})

  // -- Paginazione e ordinamento
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(50)
  const [sort, setSort] = useState('updated_at')
  const [order, setOrder] = useState('desc')

  // -- Filtri
  const [filters, setFilters] = useState({ search: '' })
  const [searchInput, setSearchInput] = useState('')
  const searchTimerRef = useRef(null)

  // -- Pills
  const [activePill, setActivePill] = useState('all')

  // -- Espansione riga e modale
  const [expandedId, setExpandedId] = useState(null)
  const [modalItem, setModalItem] = useState(null)

  // -- Silent refresh (no loading spinner durante polling)
  const silentRef = useRef(false)

  // -- Definizione pills
  const pills = [
    { key: 'all',    label: 'Tutti',   color: '#6B7280', count: conteggi.all },
    { key: 'active', label: 'Attivi',  color: '#111827', count: conteggi.active },
    { key: 'done',   label: 'Chiusi',  color: '#10B981', count: conteggi.done },
  ]

  const COL_COUNT = 5 // numero colonne nella tabella

  // -------------------------------------------------------------------------
  // Fetch conteggi
  // -------------------------------------------------------------------------
  const fetchCounts = useCallback(() => {
    fetch('/api/items/counts')
      .then(r => r.json())
      .then(d => setConteggi(d))
      .catch(() => {})
  }, [])

  // -------------------------------------------------------------------------
  // Fetch lista
  // -------------------------------------------------------------------------
  const fetchItems = useCallback(() => {
    if (!silentRef.current) setLoading(true)

    const params = new URLSearchParams({ page, limit, sort, order })
    if (filters.search.trim()) params.set('search', filters.search.trim())
    if (activePill && activePill !== 'all') params.set('pill', activePill)

    fetch(`/api/items?${params}`)
      .then(r => r.json())
      .then(d => {
        setItems(d?.data || [])
        setTotal(d?.total || 0)
        setPages(d?.pages || 0)
      })
      .catch(() => setItems([]))
      .finally(() => { setLoading(false); silentRef.current = false })
  }, [page, limit, sort, order, filters, activePill])

  // -------------------------------------------------------------------------
  // Silent refetch (polling senza spinner)
  // -------------------------------------------------------------------------
  const silentRefetch = useCallback(() => {
    silentRef.current = true
    fetchItems()
    fetchCounts()
  }, [fetchItems, fetchCounts])

  // -------------------------------------------------------------------------
  // Effects
  // -------------------------------------------------------------------------

  // Carica dati al mount e quando cambiano filtri/paginazione
  useEffect(() => { fetchItems() }, [fetchItems])
  useEffect(() => { fetchCounts() }, [fetchCounts])

  // Auto-refresh: polling ogni 60s + refresh quando la tab torna visibile
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') silentRefetch()
    }, 60000)
    const onVis = () => {
      if (document.visibilityState === 'visible') silentRefetch()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [silentRefetch])

  // Cmd+F / Ctrl+F intercetta e porta focus sulla barra di ricerca
  useEffect(() => {
    const h = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        const el = document.querySelector('input[placeholder*="Cerca"]')
        if (el) { e.preventDefault(); el.focus(); el.select() }
      }
    }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [])

  // -------------------------------------------------------------------------
  // Handlers
  // -------------------------------------------------------------------------
  const updateFilter = (key, value) => {
    setFilters(f => ({ ...f, [key]: value }))
    setPage(1)
    setExpandedId(null)
  }

  const handleSort = (field, dir) => {
    setSort(field)
    setOrder(dir)
  }

  const openModal = (item) => setModalItem(item)

  // =========================================================================
  // RENDER
  // =========================================================================
  return (
    <div style={{ padding: '20px 24px', fontFamily: "'DM Sans', sans-serif" }}>

      {/* ---------- PILLS ---------- */}
      <div style={{
        display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center',
      }}>
        {pills.map(p => {
          const active = activePill === p.key
          return (
            <button
              key={p.key}
              onClick={() => {
                setActivePill(active && p.key !== 'all' ? 'all' : p.key)
                setPage(1)
                setExpandedId(null)
              }}
              style={{
                padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 500,
                border: active ? 'none' : '1px solid #E5E7EB',
                background: active ? p.color : '#fff',
                color: active ? '#fff' : '#6B7280',
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5,
                transition: 'all 0.15s',
              }}
            >
              {p.label}
              <span style={{ fontFamily: MONO, fontSize: 11, opacity: active ? 0.85 : 0.7 }}>
                {p.count ?? 0}
              </span>
            </button>
          )
        })}
      </div>

      {/* ---------- BARRA RICERCA ---------- */}
      <div style={{
        display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center',
      }}>
        <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: 300 }}>
          <Search size={14} style={{
            position: 'absolute', left: 10, top: 10, color: '#9CA3AF',
          }} />
          <input
            type="text"
            placeholder="Cerca..."
            value={searchInput}
            onChange={e => {
              const val = e.target.value
              setSearchInput(val)
              // Debounce 300ms prima di aggiornare il filtro
              clearTimeout(searchTimerRef.current)
              searchTimerRef.current = setTimeout(() => updateFilter('search', val), 300)
            }}
            style={{ ...inputStyle, width: '100%', paddingLeft: 30, paddingRight: searchInput ? 28 : 12 }}
          />
          {searchInput && (
            <button
              onClick={() => { setSearchInput(''); updateFilter('search', '') }}
              style={{
                position: 'absolute', right: 6, top: 6, background: 'none',
                border: 'none', cursor: 'pointer', color: '#9CA3AF', padding: 2,
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Aggiungi qui dropdown filtri (MultiSelectFilter, date range, ecc.) */}
      </div>

      {/* ---------- TABELLA ---------- */}
      <div style={{
        overflow: 'auto',
        maxHeight: 'calc(100vh - 200px)',
        background: '#fff', borderRadius: 8, border: '1px solid #E5E7EB',
      }}>
        <table style={{
          width: '100%',
          borderCollapse: 'collapse',
          // table-layout: fixed previene scroll orizzontale e forza le colonne
          // a rispettare le larghezze definite
          tableLayout: 'fixed',
        }}>
          <thead>
            <tr>
              <SortHeader label="Codice" field="code" currentSort={sort} currentOrder={order} onSort={handleSort} style={{ ...thStyle, width: '15%' }} />
              <SortHeader label="Nome" field="name" currentSort={sort} currentOrder={order} onSort={handleSort} style={{ ...thStyle, width: '25%' }} />
              <th style={{ ...thStyle, width: '20%' }}>Categoria</th>
              <SortHeader label="Stato" field="status" currentSort={sort} currentOrder={order} onSort={handleSort} style={{ ...thStyle, width: '15%' }} />
              <SortHeader label="Ultimo agg." field="updated_at" currentSort={sort} currentOrder={order} onSort={handleSort} style={{ ...thStyle, width: '25%' }} />
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr><td colSpan={COL_COUNT} style={{ padding: 40, textAlign: 'center', color: '#9CA3AF' }}>Caricamento...</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={COL_COUNT} style={{ padding: 40, textAlign: 'center', color: '#9CA3AF' }}>Nessun risultato</td></tr>
            ) : items.map((item, i) => {
              const isExpanded = expandedId === item.id
              const rowBg = i % 2 === 1 ? '#F9FAFB' : '#fff'
              return [
                <tr
                  key={item.id}
                  onClick={() => setExpandedId(isExpanded ? null : item.id)}
                  style={{
                    cursor: 'pointer', background: rowBg, transition: 'background 0.1s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = '#F3F4F6'}
                  onMouseLeave={e => e.currentTarget.style.background = rowBg}
                >
                  <td style={{ ...tdStyle, fontFamily: MONO, fontWeight: 600, fontSize: 12 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      {isExpanded
                        ? <ChevronUp size={12} color="#9CA3AF" />
                        : <ChevronDown size={12} color="#D1D5DB" />}
                      {item.code}
                    </span>
                  </td>
                  <td style={{ ...tdStyle, overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.name}</td>
                  <td style={{ ...tdStyle, fontSize: 12, color: '#6B7280' }}>{item.category || '—'}</td>
                  <td style={tdStyle}>
                    <span style={{
                      display: 'inline-block', padding: '2px 8px', borderRadius: 4,
                      fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap',
                      background: '#EFF6FF', color: '#1E40AF',
                      border: '1px solid #1E40AF30',
                    }}>
                      {item.status}
                    </span>
                  </td>
                  <td style={{ ...tdStyle, fontSize: 12, color: '#6B7280' }}>
                    {item.updated_at}
                  </td>
                </tr>,
                isExpanded && (
                  <ExpandedRow
                    key={`exp-${item.id}`}
                    item={item}
                    colSpan={COL_COUNT}
                    onOpenModal={openModal}
                  />
                ),
              ]
            })}
          </tbody>
        </table>

        {/* ---------- PAGINAZIONE ---------- */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '10px 16px', borderTop: '1px solid #E5E7EB', fontSize: 13, color: '#6B7280',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {pages > 1 && (
              <>
                <button
                  disabled={page <= 1}
                  onClick={() => setPage(p => p - 1)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 2,
                    padding: '4px 10px', borderRadius: 4, border: '1px solid #E5E7EB',
                    background: '#fff', cursor: page <= 1 ? 'not-allowed' : 'pointer',
                    opacity: page <= 1 ? 0.4 : 1, fontSize: 12, color: '#374151',
                  }}
                >
                  <ChevronLeft size={13} /> Prec.
                </button>
                <span style={{ fontSize: 12 }}>
                  Pagina <strong>{page}</strong> di <strong>{pages}</strong>
                </span>
                <button
                  disabled={page >= pages}
                  onClick={() => setPage(p => p + 1)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 2,
                    padding: '4px 10px', borderRadius: 4, border: '1px solid #E5E7EB',
                    background: '#fff', cursor: page >= pages ? 'not-allowed' : 'pointer',
                    opacity: page >= pages ? 0.4 : 1, fontSize: 12, color: '#374151',
                  }}
                >
                  Succ. <ChevronRight size={13} />
                </button>
                <span style={{ color: '#D1D5DB' }}>|</span>
              </>
            )}
            <span style={{ fontSize: 12 }}>{total} elementi</span>
          </div>
          <select
            value={limit}
            onChange={e => { setLimit(parseInt(e.target.value)); setPage(1) }}
            style={{
              ...inputStyle, padding: '4px 8px', fontSize: 12,
              paddingRight: '2.5rem', appearance: 'none',
              backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M2 4l4 4 4-4' fill='none' stroke='%23666' stroke-width='1.5'/%3E%3C/svg%3E\")",
              backgroundRepeat: 'no-repeat', backgroundPosition: 'right 8px center',
            }}
          >
            <option value={25}>25 righe</option>
            <option value={50}>50 righe</option>
            <option value={100}>100 righe</option>
          </select>
        </div>
      </div>

      {/* ---------- MODALE ---------- */}
      {modalItem && (
        <DetailModal
          item={modalItem}
          onClose={() => setModalItem(null)}
          onUpdate={(updated) => {
            // Aggiorna l'item nella lista locale senza ricaricare tutto
            setItems(prev => prev.map(it => it.id === updated.id ? { ...it, ...updated } : it))
            fetchCounts()
          }}
        />
      )}
    </div>
  )
}
```

### 3.2 DetailModal.jsx

```jsx
import { useState, useEffect, useCallback } from 'react'
import { X, ChevronDown, ChevronUp } from 'lucide-react'

const MONO = "'DM Mono', monospace"

// -- Stili riutilizzabili
const sectionStyle = {
  background: '#fff', borderRadius: 8, border: '1px solid #E5E7EB',
  padding: 16, marginTop: 16,
}
const sectionTitleStyle = {
  fontSize: 14, fontWeight: 700, color: '#374151', margin: '0 0 12px',
}
const labelStyle = {
  color: '#6B7280', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5,
}
const gridStyle = {
  display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 20px', fontSize: 13,
}
const editInputStyle = {
  width: '100%', padding: '6px 10px', borderRadius: 6, border: '1px solid #E5E7EB',
  fontSize: 13, outline: 'none', background: '#fff', color: '#111827', boxSizing: 'border-box',
}
const selectArrow = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M2 4l4 4 4-4' fill='none' stroke='%23666' stroke-width='1.5'/%3E%3C/svg%3E\")"
const selectStyle = {
  ...editInputStyle,
  paddingRight: '2.5rem', appearance: 'none',
  backgroundImage: selectArrow,
  backgroundRepeat: 'no-repeat', backgroundPosition: 'right 12px center',
}

// ---------------------------------------------------------------------------
// DetailModal
// ---------------------------------------------------------------------------
export default function DetailModal({ item: initialItem, onClose, onUpdate }) {
  // -- Dati
  const [item, setItem] = useState(initialItem)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  // -- Campi editabili (uno state per campo per dirty tracking preciso)
  const [editName, setEditName] = useState(initialItem.name || '')
  const [editCategory, setEditCategory] = useState(initialItem.category || '')
  const [editNotes, setEditNotes] = useState(initialItem.notes || '')

  // -- Sezioni collassabili
  const [detailsOpen, setDetailsOpen] = useState(true)
  const [notesOpen, setNotesOpen] = useState(true)
  const [historyOpen, setHistoryOpen] = useState(false)

  // -- Dirty confirm
  const [showDirtyConfirm, setShowDirtyConfirm] = useState(false)

  // -- Dirty tracking: confronto campo per campo con valori originali
  const isDirty = editName !== (item.name || '') ||
                  editCategory !== (item.category || '') ||
                  editNotes !== (item.notes || '')

  // -- Lista campi modificati (per il popup di conferma)
  const dirtyFields = []
  if (editName !== (item.name || '')) dirtyFields.push('Nome')
  if (editCategory !== (item.category || '')) dirtyFields.push('Categoria')
  if (editNotes !== (item.notes || '')) dirtyFields.push('Note')

  // -------------------------------------------------------------------------
  // Carica dettaglio completo
  // -------------------------------------------------------------------------
  useEffect(() => {
    setLoading(true)
    fetch(`/api/items/${initialItem.id}`)
      .then(r => r.json())
      .then(data => {
        setItem(data)
        // Sync campi editabili con dati freschi dal server
        setEditName(data.name || '')
        setEditCategory(data.category || '')
        setEditNotes(data.notes || '')
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [initialItem.id])

  // -------------------------------------------------------------------------
  // Chiusura con check dirty
  // -------------------------------------------------------------------------
  const tryClose = useCallback(() => {
    if (isDirty) setShowDirtyConfirm(true)
    else onClose()
  }, [isDirty, onClose])

  // Escape chiude il modale (con dirty check)
  useEffect(() => {
    const handleEsc = (e) => { if (e.key === 'Escape') tryClose() }
    document.addEventListener('keydown', handleEsc)
    return () => document.removeEventListener('keydown', handleEsc)
  }, [tryClose])

  // -------------------------------------------------------------------------
  // Salvataggio
  // -------------------------------------------------------------------------
  const handleSave = async () => {
    setSaving(true)
    try {
      const body = {
        name: editName,
        category: editCategory,
        notes: editNotes,
        version: item.version, // optimistic locking
      }
      const res = await fetch(`/api/items/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (res.status === 409) {
        alert('Questo record e stato modificato da un altro utente. Ricarica la pagina.')
        return
      }

      if (!res.ok) throw new Error('Errore salvataggio')

      const updated = await res.json()
      setItem(updated)
      // Re-sync campi editabili
      setEditName(updated.name || '')
      setEditCategory(updated.category || '')
      setEditNotes(updated.notes || '')
      onUpdate(updated)
    } catch (err) {
      alert('Errore durante il salvataggio')
    } finally {
      setSaving(false)
    }
  }

  // =========================================================================
  // RENDER
  // =========================================================================
  return (
    // Overlay: click fuori dal modale chiude (con dirty check)
    <div
      onClick={tryClose}
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.5)',
        display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        zIndex: 999, paddingTop: 70, paddingBottom: 20, overflowY: 'auto',
      }}
    >
      {/* Modale: stopPropagation evita che click interni chiudano */}
      <div
        onClick={e => e.stopPropagation()}
        style={{
          position: 'relative', width: '95%', maxWidth: 900,
          maxHeight: 'calc(100vh - 100px)', overflowY: 'auto',
          backgroundColor: '#FAFAF8', borderRadius: 12,
          overflow: 'hidden auto',
          boxShadow: '0 25px 50px rgba(0,0,0,0.25)',
        }}
      >
        {/* ---- HEADER STICKY ---- */}
        <div style={{
          padding: '16px 24px', borderBottom: '1px solid #E5E7EB',
          background: '#fff', borderRadius: '12px 12px 0 0',
          position: 'sticky', top: 0, zIndex: 10,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#111827' }}>
            <span style={{ fontFamily: MONO }}>{item.code}</span>
            {' — '}{item.name || 'Dettaglio'}
          </h2>
          <button
            onClick={tryClose}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: '#9CA3AF', padding: 4,
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* ---- BODY ---- */}
        <div style={{ padding: '0 24px 24px' }}>

          {/* Sezione: Anagrafica */}
          <div style={sectionStyle}>
            <h3 style={sectionTitleStyle}>Anagrafica</h3>
            <div style={gridStyle}>
              <div>
                <div style={labelStyle}>Nome</div>
                <input
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  style={editInputStyle}
                />
              </div>
              <div>
                <div style={labelStyle}>Categoria</div>
                <select
                  value={editCategory}
                  onChange={e => setEditCategory(e.target.value)}
                  style={selectStyle}
                >
                  <option value="">— Seleziona —</option>
                  <option value="A">Categoria A</option>
                  <option value="B">Categoria B</option>
                </select>
              </div>
            </div>
          </div>

          {/* Sezione collassabile: Dettagli */}
          <div style={sectionStyle}>
            <button
              onClick={() => setDetailsOpen(!detailsOpen)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center',
                justifyContent: 'space-between',
                padding: 0, border: 'none', background: 'none', cursor: 'pointer',
                fontSize: 14, fontWeight: 700, color: '#374151', margin: 0,
              }}
            >
              Dettagli
              {detailsOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {detailsOpen && (
              <div style={{ ...gridStyle, marginTop: 12 }}>
                <div>
                  <div style={labelStyle}>Campo dettaglio 1</div>
                  <div style={{ fontSize: 13 }}>{item.detail1 || '—'}</div>
                </div>
                <div>
                  <div style={labelStyle}>Campo dettaglio 2</div>
                  <div style={{ fontSize: 13 }}>{item.detail2 || '—'}</div>
                </div>
              </div>
            )}
          </div>

          {/* Sezione collassabile: Note */}
          <div style={sectionStyle}>
            <button
              onClick={() => setNotesOpen(!notesOpen)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center',
                justifyContent: 'space-between',
                padding: 0, border: 'none', background: 'none', cursor: 'pointer',
                fontSize: 14, fontWeight: 700, color: '#374151', margin: 0,
              }}
            >
              Note
              {notesOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {notesOpen && (
              <div style={{ marginTop: 12 }}>
                <textarea
                  value={editNotes}
                  onChange={e => setEditNotes(e.target.value)}
                  rows={4}
                  style={{ ...editInputStyle, resize: 'vertical' }}
                />
              </div>
            )}
          </div>

          {/* Sezione collassabile: Cronologia */}
          <div style={sectionStyle}>
            <button
              onClick={() => setHistoryOpen(!historyOpen)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center',
                justifyContent: 'space-between',
                padding: 0, border: 'none', background: 'none', cursor: 'pointer',
                fontSize: 14, fontWeight: 700, color: '#374151', margin: 0,
              }}
            >
              Cronologia
              {historyOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {historyOpen && (
              <div style={{ marginTop: 12, fontSize: 12, color: '#6B7280' }}>
                {(item.history || []).length === 0
                  ? <p style={{ margin: 0 }}>Nessuna voce</p>
                  : (item.history || []).map((h, i) => (
                    <div key={i} style={{
                      padding: '8px 0', borderBottom: i < item.history.length - 1 ? '1px solid #F3F4F6' : 'none',
                    }}>
                      <span style={{ fontFamily: MONO, fontSize: 11 }}>{h.date}</span>
                      {' — '}{h.description}
                    </div>
                  ))
                }
              </div>
            )}
          </div>

          {/* ---- BOTTONE SALVA ---- */}
          <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end' }}>
            <button
              onClick={handleSave}
              disabled={saving || !isDirty}
              style={{
                padding: '10px 24px', borderRadius: 8, fontSize: 14, fontWeight: 600,
                border: 'none',
                background: isDirty ? '#111827' : '#E5E7EB',
                color: isDirty ? '#fff' : '#9CA3AF',
                cursor: saving || !isDirty ? 'not-allowed' : 'pointer',
                opacity: saving ? 0.6 : 1,
              }}
            >
              {saving ? 'Salvataggio...' : 'Salva modifiche'}
            </button>
          </div>
        </div>

        {/* ---- POPUP MODIFICHE NON SALVATE ---- */}
        {showDirtyConfirm && (
          <div
            style={{
              position: 'fixed', inset: 0, zIndex: 1100,
              background: 'rgba(0,0,0,0.4)', display: 'flex',
              alignItems: 'center', justifyContent: 'center',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{
              background: '#FFFBEB', border: '2px solid #F59E0B', borderRadius: 12,
              padding: '20px 24px', maxWidth: 420, width: '90%',
              boxShadow: '0 8px 30px rgba(0,0,0,0.2)',
            }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 16, color: '#92400E' }}>
                Modifiche non salvate
              </h3>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: '#78350F' }}>
                Hai modificato: <strong>{dirtyFields.join(', ')}</strong>
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  onClick={() => { setShowDirtyConfirm(false); onClose() }}
                  style={{
                    padding: '7px 14px', borderRadius: 6, fontSize: 12, fontWeight: 500,
                    cursor: 'pointer', border: '1px solid #D1D5DB',
                    background: '#fff', color: '#374151',
                  }}
                >
                  Esci senza salvare
                </button>
                <button
                  onClick={() => setShowDirtyConfirm(false)}
                  style={{
                    padding: '7px 14px', borderRadius: 6, fontSize: 12, fontWeight: 600,
                    cursor: 'pointer', border: 'none',
                    background: '#111827', color: '#fff',
                  }}
                >
                  Torna alla scheda
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
```

### 3.3 API — server/routes/items.js

```javascript
const express = require('express')
const router = express.Router()

module.exports = function(db) {

  // -------------------------------------------------------------------------
  // GET /api/items/counts — conteggi per pills
  // -------------------------------------------------------------------------
  router.get('/counts', (req, res) => {
    try {
      const row = db.prepare(`
        SELECT
          COUNT(*) AS all_count,
          COUNT(*) FILTER (WHERE status != 'DONE' AND status != 'ARCHIVED') AS active,
          COUNT(*) FILTER (WHERE status = 'DONE') AS done
        FROM items
      `).get()

      res.json({
        all:    row.all_count,
        active: row.active,
        done:   row.done,
      })
    } catch (err) {
      console.error('Conteggi error:', err)
      res.status(500).json({ error: 'Errore conteggi' })
    }
  })

  // -------------------------------------------------------------------------
  // GET /api/items — lista con filtri, paginazione, ordinamento
  // -------------------------------------------------------------------------
  router.get('/', (req, res) => {
    try {
      const {
        search, status, category, pill,
        page = 1, limit = 50, sort = 'updated_at', order = 'desc',
      } = req.query

      // -- Whitelist colonne ordinabili (previene SQL injection)
      const SORTABLE = {
        code: 'i.code',
        name: 'i.name',
        status: 'i.status',
        updated_at: 'i.updated_at',
        created_at: 'i.created_at',
      }
      const sortCol = SORTABLE[sort] || 'i.updated_at'
      const sortDir = order === 'asc' ? 'ASC' : 'DESC'

      // -- Costruzione WHERE dinamica
      const conditions = []
      const params = []

      // Ricerca testo (LIKE su piu campi)
      if (search && search.trim()) {
        conditions.push('(i.code LIKE ? OR i.name LIKE ? OR i.category LIKE ?)')
        const term = `%${search.trim()}%`
        params.push(term, term, term)
      }

      // Filtro stato (supporta valori multipli separati da virgola)
      if (status) {
        const vals = status.split(',').map(s => s.trim()).filter(Boolean)
        if (vals.length === 1) {
          conditions.push('i.status = ?')
          params.push(vals[0])
        } else if (vals.length > 1) {
          conditions.push(`i.status IN (${vals.map(() => '?').join(',')})`)
          params.push(...vals)
        }
      }

      // Filtro categoria
      if (category) {
        const vals = category.split(',').map(s => s.trim()).filter(Boolean)
        if (vals.length === 1) {
          conditions.push('i.category = ?')
          params.push(vals[0])
        } else if (vals.length > 1) {
          conditions.push(`i.category IN (${vals.map(() => '?').join(',')})`)
          params.push(...vals)
        }
      }

      // Pill-based filtering (sovrascrive filtri di default)
      if (pill === 'active') {
        conditions.push("i.status NOT IN ('DONE', 'ARCHIVED')")
      } else if (pill === 'done') {
        conditions.push("i.status = 'DONE'")
      }
      // pill === 'all' -> nessun filtro aggiuntivo

      const where = conditions.length > 0
        ? `WHERE ${conditions.join(' AND ')}`
        : ''

      // -- Conteggio totale
      const { total } = db.prepare(
        `SELECT COUNT(*) AS total FROM items i ${where}`
      ).get(...params)

      // -- Paginazione
      const limitNum = Math.min(Math.max(parseInt(limit) || 50, 1), 200)
      const pageNum = Math.max(parseInt(page) || 1, 1)
      const offset = (pageNum - 1) * limitNum
      const totalPages = Math.ceil(total / limitNum)

      // -- Query principale
      const data = db.prepare(`
        SELECT i.*
        FROM items i
        ${where}
        ORDER BY ${sortCol} ${sortDir}
        LIMIT ? OFFSET ?
      `).all(...params, limitNum, offset)

      res.json({ data, total, page: pageNum, pages: totalPages })
    } catch (err) {
      console.error('List error:', err)
      res.status(500).json({ error: 'Errore lista' })
    }
  })

  // -------------------------------------------------------------------------
  // GET /api/items/:id — dettaglio singolo
  // -------------------------------------------------------------------------
  router.get('/:id', (req, res) => {
    try {
      const id = parseInt(req.params.id)
      if (isNaN(id)) return res.status(400).json({ error: 'ID non valido' })

      const item = db.prepare('SELECT * FROM items WHERE id = ?').get(id)
      if (!item) return res.status(404).json({ error: 'Elemento non trovato' })

      // Arricchisci con dati correlati (cronologia, ecc.)
      const history = db.prepare(
        'SELECT * FROM item_history WHERE item_id = ? ORDER BY created_at DESC'
      ).all(id)

      res.json({ ...item, history })
    } catch (err) {
      console.error('Detail error:', err)
      res.status(500).json({ error: 'Errore dettaglio' })
    }
  })

  // -------------------------------------------------------------------------
  // PATCH /api/items/:id — modifica con optimistic locking
  // -------------------------------------------------------------------------
  router.patch('/:id', (req, res) => {
    try {
      const id = parseInt(req.params.id)
      if (isNaN(id)) return res.status(400).json({ error: 'ID non valido' })

      const item = db.prepare('SELECT * FROM items WHERE id = ?').get(id)
      if (!item) return res.status(404).json({ error: 'Elemento non trovato' })

      // Optimistic locking: confronta versione client con DB
      const clientVersion = req.body.version
      if (clientVersion !== undefined && clientVersion !== item.version) {
        return res.status(409).json({
          error: 'Questo record e stato modificato da un altro utente. Ricarica.',
          code: 'VERSION_CONFLICT',
        })
      }

      // Allowlist dei campi modificabili (previene mass assignment)
      const allowed = ['name', 'category', 'notes', 'status']
      const updates = []
      const params = []

      for (const field of allowed) {
        if (req.body[field] !== undefined) {
          const val = req.body[field]
          updates.push(`${field} = ?`)
          params.push(val === '' ? null : val)
        }
      }

      if (updates.length === 0) {
        return res.status(400).json({ error: 'Nessun campo da aggiornare' })
      }

      // Incrementa version e aggiorna timestamp
      updates.push('version = version + 1')
      updates.push("updated_at = datetime('now')")
      params.push(id)

      db.transaction(() => {
        const result = db.prepare(
          `UPDATE items SET ${updates.join(', ')} WHERE id = ?`
        ).run(...params)

        if (result.changes === 0) {
          throw new Error('VERSION_CONFLICT')
        }
      })()

      // Ritorna il record aggiornato
      const updated = db.prepare('SELECT * FROM items WHERE id = ?').get(id)
      res.json(updated)
    } catch (err) {
      if (err.message === 'VERSION_CONFLICT') {
        return res.status(409).json({ error: 'Conflitto versione', code: 'VERSION_CONFLICT' })
      }
      console.error('Update error:', err)
      res.status(500).json({ error: 'Errore aggiornamento' })
    }
  })

  return router
}
```

---

## 4. Stili Chiave

### Palette Colori

| Uso | Colore | Hex |
|-----|--------|-----|
| Testo principale | Nero | `#111827` |
| Testo secondario | Grigio | `#374151` |
| Testo terziario / label | Grigio chiaro | `#6B7280` |
| Placeholder / icone inattive | Grigio pallido | `#9CA3AF` |
| Bordi | Grigio bordo | `#E5E7EB` |
| Bordi leggeri | Grigio sottile | `#D1D5DB` |
| Sfondo pagina | Bianco | `#fff` |
| Sfondo riga alternata | Grigio quasi bianco | `#F9FAFB` |
| Sfondo hover riga | Grigio hover | `#F3F4F6` |
| Sfondo separatori | Grigio chiaro | `#F3F4F6` |
| Sfondo modale | Crema leggero | `#FAFAF8` |
| Accento primario / bottoni | Nero pieno | `#111827` |
| Badge blu | Sfondo / Testo | `#EFF6FF` / `#1E40AF` |
| Badge verde | Sfondo / Testo | `#F0FDF4` / `#16A34A` |
| Badge arancione | Sfondo / Testo | `#FEF3C7` / `#D97706` |
| Badge rosso | Sfondo / Testo | `#FEE2E2` / `#DC2626` |
| Badge viola | Sfondo / Testo | `#F5F3FF` / `#7C3AED` |
| Warning popup | Sfondo / Bordo | `#FFFBEB` / `#F59E0B` |

### Font

```css
/* Font principale — corpo, label, bottoni */
font-family: 'DM Sans', sans-serif;

/* Font monospace — codici, numeri, date, importi */
font-family: 'DM Mono', monospace;
```

Aggiungi in `index.html`:
```html
<link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
```

### Stili Badge/Pill

```javascript
// Pill (tab di conteggio)
{
  padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 500,
  border: active ? 'none' : '1px solid #E5E7EB',
  background: active ? pillColor : '#fff',
  color: active ? '#fff' : '#6B7280',
  cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5,
  transition: 'all 0.15s',
}

// Badge stato
{
  display: 'inline-block', padding: '2px 8px', borderRadius: 4,
  fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap',
  background: bgColor, color: textColor,
  border: `1px solid ${textColor}30`, // 30 = 19% opacity
}
```

### Stili Tabella

```javascript
// Header (sticky)
{
  padding: '10px 12px', textAlign: 'left', fontSize: 10, fontWeight: 600,
  textTransform: 'uppercase', letterSpacing: 1.2, color: '#6B7280',
  borderBottom: '2px solid #E5E7EB', whiteSpace: 'nowrap',
  position: 'sticky', top: 0, zIndex: 10, background: '#fff',
}

// Cella
{
  padding: '10px 12px', fontSize: 13, whiteSpace: 'nowrap',
  borderBottom: '1px solid #F3F4F6',
}

// Cella con ellipsis (testo troncato)
{
  ...tdStyle,
  overflow: 'hidden', textOverflow: 'ellipsis',
}

// Riga hover (inline via onMouseEnter/Leave)
onMouseEnter={e => e.currentTarget.style.background = '#F3F4F6'}
onMouseLeave={e => e.currentTarget.style.background = rowBg}

// Righe alternate
const rowBg = i % 2 === 1 ? '#F9FAFB' : '#fff'
```

### Stili Modale

```javascript
// Overlay
{
  position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
  backgroundColor: 'rgba(0,0,0,0.5)',
  display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
  zIndex: 999, paddingTop: 70, paddingBottom: 20, overflowY: 'auto',
}

// Container
{
  position: 'relative', width: '95%', maxWidth: 900,
  maxHeight: 'calc(100vh - 100px)', overflowY: 'auto',
  backgroundColor: '#FAFAF8', borderRadius: 12,
  boxShadow: '0 25px 50px rgba(0,0,0,0.25)',
}

// Header sticky
{
  padding: '16px 24px', borderBottom: '1px solid #E5E7EB',
  background: '#fff', borderRadius: '12px 12px 0 0',
  position: 'sticky', top: 0, zIndex: 10,
  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
}
```

---

## 5. Prompt per Claude Code

```
TASK: Crea pagina [NOME] basata su template tabella + modale

Leggi docs/UI_TABLE_MODAL_TEMPLATE.md per il pattern architetturale.

Crea:
1. client/src/pages/[Nome]Page.jsx — tabella con queste colonne: [ELENCO COLONNE]
2. client/src/components/[Nome]Modal.jsx — modale con queste sezioni: [ELENCO SEZIONI]
3. server/routes/[nome].js — API con tabella DB "[nome]" e questi campi: [ELENCO CAMPI]

Requisiti:
- Segui ESATTAMENTE il pattern del template (inline styles, stessa struttura)
- Pills: [ELENCO PILLS con colori]
- Filtri: ricerca testuale + [ELENCO FILTRI DROPDOWN]
- Ordinamento di default: [CAMPO] DESC
- Sezioni modale collassabili: [ELENCO]
- Dirty tracking su tutti i campi editabili
- Popup conferma se chiudi con modifiche non salvate
- Paginazione con selettore 25/50/100 righe
- Auto-refresh 60s + focus
- Cmd+F intercept su search box
- Font: DM Sans + DM Mono
- Optimistic locking con campo version
```

---

## 6. Note

- Il codice del template e **funzionante** se copiato in un progetto React + Express + better-sqlite3 nuovo. Servono solo le dipendenze: `react`, `react-dom`, `lucide-react`, `express`, `better-sqlite3`.
- I nomi sono generici (`items`, `records`) — sostituisci con il dominio specifico del progetto.
- `table-layout: fixed` e cruciale: previene scroll orizzontale e forza le colonne a rispettare le larghezze percentuali definite negli header.
- `position: sticky` sugli header richiede che il container abbia `overflow: auto` — il `maxHeight` sul wrapper lo garantisce.
- Il dirty tracking campo-per-campo (invece di un generico `JSON.stringify` dell'oggetto) permette di mostrare all'utente esattamente quali campi ha modificato nel popup di conferma.
- L'overlay del modale usa `zIndex: 999`, il popup dirty confirm usa `zIndex: 1100` per stare sopra.
- Il polling silenzioso (`silentRef`) evita il flash del loading spinner durante i refresh automatici.
- L'optimistic locking via `version` previene sovrascritture quando due utenti modificano lo stesso record contemporaneamente.
