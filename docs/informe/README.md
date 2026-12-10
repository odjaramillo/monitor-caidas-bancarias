# Informe técnico

Fuentes del informe técnico final (E16 en los [requisitos](../requisitos.md)). Cada sección del
enunciado (p. 6) es un archivo de esta carpeta. Un comando une los 16 archivos en un PDF con
portada e índice.

## Estructura

| Archivo                             | Sección                         | Responsable |
| ----------------------------------- | ------------------------------- | ----------- |
| `01-resumen-ejecutivo.md`           | 1. Resumen ejecutivo            | #56         |
| `02-alcance-funcional.md`           | 2. Alcance funcional            | #56         |
| `03-arquitectura.md`                | 3. Arquitectura                 | #58         |
| `04-stack-tecnologico.md`           | 4. Stack tecnológico            | #57         |
| `05-modelos-cloud.md`               | 5. Modelos cloud                | #58         |
| `06-contenedores.md`                | 6. Contenedores                 | #60         |
| `07-datos.md`                       | 7. Datos                        | #59         |
| `08-cache.md`                       | 8. Caché                        | #59         |
| `09-ci-cd.md`                       | 9. CI/CD                        | #60         |
| `10-configuracion-y-seguridad.md`   | 10. Configuración y seguridad   | #57         |
| `11-observabilidad.md`              | 11. Observabilidad              | #60         |
| `12-escalabilidad.md`               | 12. Escalabilidad               | #58         |
| `13-infraestructura-como-codigo.md` | 13. Infraestructura como código | #60         |
| `14-costos.md`                      | 14. Costos                      | #56         |
| `15-problemas-y-decisiones.md`      | 15. Problemas y decisiones      | #61         |
| `16-conclusiones.md`                | 16. Conclusiones                | #61         |

Los títulos viven en una sola lista, `SECTIONS`, en
[`tooling/repo-contract/informe.js`](../../tooling/repo-contract/informe.js). Para corregir un
título, cámbialo ahí y en la primera línea de su archivo.

## Cómo escribir una sección

- La primera línea es el título con su número, igual que en la tabla: `# 3. Arquitectura`. El
  comando falla si no coincide.
- Debajo de la primera línea, usa `##` y `###`. El índice solo lista las 16 secciones.
- Reemplaza el bloque "Pendiente" por el texto. La lista "Qué debe contener" sale de los criterios
  de aceptación del issue responsable.
- Resume el documento fuente y enlázalo para el detalle; no lo copies entero.
- El PDF no dibuja bloques `mermaid`. Exporta el diagrama como imagen, guárdala en
  `docs/informe/img/` y enlázala con una ruta relativa: `![Arquitectura](img/arquitectura.png)`.

## Cómo generar el PDF

```sh
pnpm informe:pdf
```

El comando revisa los 16 archivos, arma una página HTML con portada, índice y secciones, y la
imprime con Chrome o Edge sin abrir ventanas. Deja `dist/informe.pdf` y la página intermedia
`dist/informe.html`. `dist/` no se versiona.

- **Navegador.** Necesita Chrome, Chromium o Edge instalado en su ruta estándar. Windows ya trae
  Edge. Si el navegador está en otra ruta, indícala en `CHROME_PATH`, por ejemplo
  `CHROME_PATH=/ruta/al/navegador pnpm informe:pdf`.
- **Errores.** Si falta un archivo o un título no coincide, el comando no genera nada y lista cada
  problema.
