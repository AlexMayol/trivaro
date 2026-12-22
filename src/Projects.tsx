import { useEffect, useRef, useState } from 'react'
import { fromJson, tidy, toJson, UNNAMED, type Project } from './project.ts'
import { uid } from './catalog.ts'
import { useStore } from './store.ts'

const count = (n: number) => (n === 1 ? '1 mueble' : `${n} muebles`)

/** Create, open, rename, load and save projects. */
export function Projects({ onSave, onCompare, saved, onClose }: { onSave: () => void; onCompare: (id: string) => void; saved: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null!)
  const file = useRef<HTMLInputElement>(null!)
  const s = useStore()
  const [error, setError] = useState('')
  const [clash, setClash] = useState<Project | null>(null) // from a file, with the id of a different one kept here
  useEffect(() => { ref.current.showModal() }, [])
  const close = () => ref.current.close()

  const load = async (f: File | undefined) => {
    file.current.value = '' // so that the same file can be chosen again
    if (!f) return
    setError('')
    setClash(null)
    try {
      if (f.size > 5e6) throw new Error('El archivo es demasiado grande para ser un proyecto.')
      const p = fromJson(await f.text())
      const twin = [s, ...s.others].find((o) => o.id === p.id)
      if (twin && toJson(tidy(twin)) !== toJson(p)) return setClash(p)
      s.putProject(p)
      close()
    } catch (e) { setError((e as Error).message) }
  }

  return (
    <dialog ref={ref} className="projects" onClose={onClose} aria-labelledby="projects-title">
      <h2 id="projects-title">Proyectos</h2>
      <p className="hint">Los cambios se guardan solos en este navegador. Guarda el JSON para tener una copia o abrir el proyecto en otro ordenador.</p>

      <div className="current">
        <div className="field">
          <label htmlFor="project-name">Proyecto actual</label>
          <input id="project-name" value={s.name} maxLength={60} placeholder={UNNAMED} onChange={(e) => s.rename(e.target.value)} />
        </div>
        <button className="primary" onClick={onSave} aria-live="polite">{saved ? 'Guardado' : 'Guardar JSON'}</button>
        <small>ID {s.id}, {count(s.cabinets.length)}</small>
        <button onClick={() => { s.copyProject(); close() }}>Probar una variante</button>
      </div>

      {s.others.length > 0 && <>
        <h3>Otros proyectos</h3>
        <ul>
          {s.others.map((p) => (
            <li key={p.id}>
              <span><b>{p.name || UNNAMED}</b><small>ID {p.id}, {count(p.cabinets.length)}</small></span>
              <button onClick={() => { s.openProject(p.id); close() }} aria-label={`Abrir ${p.name || UNNAMED}`}>Abrir</button>
              <button onClick={() => { onCompare(p.id); close() }} aria-label={`Comparar con ${p.name || UNNAMED}`}>Comparar</button>
              <button onClick={() => { if (confirm(`¿Eliminar «${p.name || UNNAMED}» de este navegador? No se puede deshacer.`)) s.removeProject(p.id) }} aria-label={`Eliminar ${p.name || UNNAMED}`}>Eliminar</button>
            </li>
          ))}
        </ul>
      </>}

      <h3>Cargar un proyecto</h3>
      <div className="row">
        <button onClick={() => file.current.click()}>Elegir archivo JSON</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => load(e.target.files?.[0])} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {clash && (
        <div className="clash" role="alert">
          <p>Ya tienes una versión distinta de «{clash.name || UNNAMED}» en este navegador.</p>
          <div className="row">
            <button onClick={() => { s.putProject({ ...clash, id: uid(), name: `${clash.name || UNNAMED} (copia)`.slice(0, 60) }); close() }}>Abrir como copia</button>
            <button onClick={() => { s.putProject(clash); close() }}>Reemplazar la del navegador</button>
          </div>
        </div>
      )}

      <h3>Crear un proyecto</h3>
      <form onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        s.newProject(String(data.get('name')).trim() || UNNAMED, data.has('sample'))
        close()
      }}>
        <div className="field"><label htmlFor="new-name">Nombre</label><input id="new-name" name="name" maxLength={60} required /></div>
        <label className="check"><input type="checkbox" name="sample" />Empezar con la cocina de ejemplo</label>
        <div className="row end"><button type="submit">Crear proyecto</button></div>
      </form>

      <div className="row end actions"><button onClick={close}>Cerrar</button></div>
    </dialog>
  )
}
