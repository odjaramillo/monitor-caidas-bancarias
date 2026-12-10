#!/usr/bin/env node
/**
 * Genera el PDF del informe técnico final desde los archivos Markdown en docs/informe/
 *
 * Requiere: @mdpdf/mdpdf + @mdpdf/mdpdf-darwin-arm64 (instalados como devDependencies)
 * Uso: pnpm pdf:informe
 */

import { readFileSync, writeFileSync } from 'fs';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { markdownToPdf } from '@mdpdf/mdpdf';

const __dirname = dirname(fileURLToPath(import.meta.url));
const INFORME_DIR = resolve(__dirname);
const OUTPUT_PDF = resolve(INFORME_DIR, '../informe-tecnico-final.pdf');

// Orden de las secciones (00 = portada, 01-16 = contenido)
const SECTIONS = [
  '00-portada.md',
  '01-resumen-ejecutivo.md',
  '02-alcance-funcional.md',
  '03-problema-usuarios.md',
  '04-arquitectura.md',
  '05-modelos-cloud.md',
  '06-base-de-datos.md',
  '07-cache.md',
  '08-ci-cd.md',
  '09-calidad.md',
  '10-seguridad.md',
  '11-escalabilidad.md',
  '12-contenedores.md',
  '13-observabilidad.md',
  '14-costos.md',
  '15-problemas-decisiones.md',
  '16-conclusiones.md'
];

function buildCombinedMarkdown() {
  let combined = '';

  for (const file of SECTIONS) {
    const path = join(INFORME_DIR, file);
    try {
      const content = readFileSync(path, 'utf-8');
      combined += content + '\n\n---\n\n'; // Separador de página
    } catch {
      console.warn(`⚠️  No se encontró ${file}, se omite`);
    }
  }

  return combined;
}

async function main() {
  console.log('📄 Generando informe técnico final...\n');

  const markdown = buildCombinedMarkdown();
  console.log(`📝 Secciones incluidas: ${SECTIONS.length}`);
  console.log(`📤 Salida: ${OUTPUT_PDF}\n`);

  try {
    const pdfBuffer = await markdownToPdf(markdown, {
      pageSize: 'A4',
      margin: '25mm',
      toc: true
    });

    writeFileSync(OUTPUT_PDF, pdfBuffer);
    console.log('\n✅ PDF generado correctamente');
    console.log(`   ${OUTPUT_PDF}`);
  } catch (error) {
    console.error('\n❌ Error generando PDF:', error.message);
    process.exit(1);
  }
}

main();
