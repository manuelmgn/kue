# Versionado semántico (a partir de 1.0.0)

La aplicación está en producción a partir de la versión `1.0.0`.

- **Archivo de versión:** la versión actual se guarda en el archivo dedicado `version.json` en la raíz del repositorio (manteniendo sincronizado `package.json`/`package-lock.json` al subir versión), y es la fuente que se muestra en Ajustes.
- **Versión en commits:** todos los commits deben incluir la versión actual en el mensaje, con el formato `[vX.Y.Z] <mensaje>` (por ejemplo, `[v1.0.1] Corrige alineación en móvil`).

Al incrementar la versión tras cambios en el proyecto:

- **Patch (`x.y.Z`)**: pequeños cambios, ajustes visuales, textos y correcciones menores.
- **Minor (`x.Y.0`)**: mejoras o funcionalidades medianas (cambios relevantes pero no gigantescos).
- **Major (`X.0.0`)**: cambios importantes, lanzamientos grandes de nuevas capacidades o cuando el usuario lo indique explícitamente. Es muy raro que cambie: **verificar siempre con el usuario antes de incrementar el primer valor**.
