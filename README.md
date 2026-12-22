# Taller de cocinas

Configurador de cocinas en 3D con despiece por mueble y planta acotada.

```bash
npm install
npm run dev      # http://localhost:5173
npm run dev -- --host   # para abrirla desde el móvil en la misma wifi
npm test         # medidas, herrajes, choques y pasos de montaje
npm run build
```

## Cómo está hecho

- `src/model.ts`: modelo paramétrico en mm. `buildParts(mueble)` genera todas las piezas; de ahí salen el 3D, el despiece, la lista de corte, los herrajes y el montaje.
- `src/catalog.ts`: muebles predefinidos, colores y cocina de ejemplo. Para añadir un tipo de mueble, agrega una entrada a `PRESETS`.
- `src/primitives.tsx`: una `InstancedMesh` por forma y material, con render bajo demanda.
- `src/scenes.tsx`: escena de la cocina y del despiece. `src/Plan.tsx`: planta en SVG.
- `src/Report.tsx`: informe completo para «Guardar como PDF» del navegador. `src/studio.tsx` hace las fotos 3D en un lienzo oculto y `src/drawings.tsx` dibuja alzados y secciones a escala a partir de `buildParts`.
- `src/styles.css`: por debajo de 820 px de ancho o 500 px de alto cambia al diseño móvil, con un panel junto al visor.
- `src/store.ts`: estado con deshacer, guardado en `localStorage`.
