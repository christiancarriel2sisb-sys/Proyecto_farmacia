const ExcelJS = require('exceljs');

const PALETA = {
  navyOscuro: 'FF1E3A5F',
  navyMedio: 'FF2C4C6B',
  navyBordeHeader: 'FF3B5C7E',
  textoSubtituloBanner: 'FFDCE6F2',
  fondoResumenLabel: 'FFF1F5F9',
  fondoTotalDestacado: 'FFE6EEF6',
  fondoTotalFuerte: 'FFDCE8F5',
  fondoTotalCardValor: 'FFF4F8FC',
  fondoZebra: 'FFF8FAFC',
  fondoCantidadPar: 'FFF3F7FB',
  fondoCantidadImpar: 'FFEBF1F8',
  blanco: 'FFFFFFFF',
  textoPrincipal: 'FF1E293B',
  textoSecundario: 'FF334155',
  textoMuted: 'FF64748B',
  textoSinDato: 'FF94A3B8',
  bordeExterior: 'FFCBD5E1',
  bordeInterior: 'FFE2E8F0',
};

const FUENTE_BASE = 'Segoe UI';

/**
 * Limpia el nombre de la hoja para cumplir las restricciones de Excel (máx. 31 caracteres y sin símbolos reservados).
 */
function sanitizarNombreHoja(texto) {
  const limpio = String(texto || 'Pedido')
    .replace(/[:\\/?*[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (limpio || 'Pedido').slice(0, 31);
}

/**
 * Construye un slug limpio en ASCII para el nombre del archivo descargable (.xlsx).
 */
function construirSlugArchivo(nombreDrogueria) {
  const limpio = String(nombreDrogueria || 'Drogueria')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return limpio || 'Drogueria';
}

/**
 * Formatea fecha y hora local para el encabezado y el nombre del archivo.
 */
function obtenerMarcaTiempo(fecha = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = fecha.getFullYear();
  const mm = pad(fecha.getMonth() + 1);
  const dd = pad(fecha.getDate());
  const hh = pad(fecha.getHours());
  const min = pad(fecha.getMinutes());

  return {
    isoFecha: `${yyyy}-${mm}-${dd}`,
    fechaLegible: `${dd}-${mm}-${yyyy}`,
    horaLegible: `${hh}:${min}`,
  };
}

/**
 * Normaliza y valida los ítems recibidos desde el carrito para una droguería.
 */
function normalizarItemsPedido(items) {
  if (!Array.isArray(items)) return [];

  return items
    .filter((it) => it && String(it.nombre || '').trim() && Number(it.cantidad) > 0)
    .map((it) => {
      const cantidad = Math.max(1, Math.floor(Number(it.cantidad) || 0));
      const tienePrecio =
        it.precio !== null &&
        it.precio !== undefined &&
        it.precio !== '' &&
        !Number.isNaN(Number(it.precio));
      const precio = tienePrecio ? Math.round(Number(it.precio)) : null;

      return {
        nombre: String(it.nombre).trim(),
        codigo_barra: it.codigo_barra ? String(it.codigo_barra).trim() : null,
        fecha_vencimiento: it.fecha_vencimiento ? String(it.fecha_vencimiento).trim() : null,
        cantidad,
        precio,
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/**
 * Aplica borde uniforme a todas las celdas dentro de un rango rectangular de la hoja.
 */
function aplicarBordeCaja(ws, filaIni, colIni, filaFin, colFin, colorExterior = PALETA.bordeExterior) {
  for (let r = filaIni; r <= filaFin; r++) {
    for (let c = colIni; c <= colFin; c++) {
      const cell = ws.getCell(r, c);
      cell.border = {
        top: r === filaIni ? { style: 'thin', color: { argb: colorExterior } } : cell.border?.top,
        bottom:
          r === filaFin ? { style: 'thin', color: { argb: colorExterior } } : cell.border?.bottom,
        left: c === colIni ? { style: 'thin', color: { argb: colorExterior } } : cell.border?.left,
        right: c === colFin ? { style: 'thin', color: { argb: colorExterior } } : cell.border?.right,
      };
    }
  }
}

/**
 * Genera el archivo Excel (.xlsx) profesional con el detalle de compra de una droguería específica.
 */
async function generarExcelPedidoDrogueria({ nombreDrogueria, items }) {
  const proveedor = String(nombreDrogueria || 'Droguería').trim() || 'Droguería';
  const productos = normalizarItemsPedido(items);

  if (productos.length === 0) {
    const error = new Error('No hay productos válidos en el carrito para esta droguería.');
    error.statusCode = 400;
    throw error;
  }

  const ahora = new Date();
  const { isoFecha, fechaLegible, horaLegible } = obtenerMarcaTiempo(ahora);

  const totalProductos = productos.length;
  let totalUnidades = 0;
  let totalGeneral = 0;

  let maxLargoCodigo = 16;
  productos.forEach((p) => {
    totalUnidades += p.cantidad;
    totalGeneral += (p.precio || 0) * p.cantidad;
    if (p.codigo_barra && p.codigo_barra.length > maxLargoCodigo) {
      maxLargoCodigo = Math.min(28, p.codigo_barra.length + 3);
    }
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Catálogo Comparativo de Medicamentos';
  workbook.lastModifiedBy = 'Catálogo Comparativo de Medicamentos';
  workbook.created = ahora;
  workbook.modified = ahora;

  const nombreHoja = sanitizarNombreHoja(`Pedido ${proveedor}`);
  const ws = workbook.addWorksheet(nombreHoja, {
    views: [{ state: 'frozen', ySplit: 8, showGridLines: true }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: '8:8',
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.45,
        bottom: 0.45,
        header: 0.25,
        footer: 0.25,
      },
    },
  });

  ws.columns = [
    { key: 'indice', width: 7 },
    { key: 'codigo', width: Math.max(20, maxLargoCodigo) },
    { key: 'medicamento', width: 50 },
    { key: 'vencimiento', width: 17 },
    { key: 'cantidad', width: 13 },
    { key: 'precio', width: 19 },
    { key: 'subtotal', width: 21 },
  ];

  // Fila 1: Margen superior limpio
  ws.getRow(1).height = 8;

  // Fila 2: Banner corporativo principal
  ws.mergeCells('A2:G2');
  const celdaTitulo = ws.getCell('A2');
  celdaTitulo.value = `  ORDEN DE PEDIDO — ${proveedor.toUpperCase()}`;
  celdaTitulo.font = {
    name: FUENTE_BASE,
    size: 14,
    bold: true,
    color: { argb: PALETA.blanco },
  };
  celdaTitulo.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: PALETA.navyOscuro },
  };
  celdaTitulo.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(2).height = 30;

  // Fila 3: Subtítulo institucional
  ws.mergeCells('A3:G3');
  const celdaSubtitulo = ws.getCell('A3');
  celdaSubtitulo.value =
    '  Catálogo Comparativo de Medicamentos · Detalle de orden de compra por distribuidor';
  celdaSubtitulo.font = {
    name: FUENTE_BASE,
    size: 9.5,
    color: { argb: PALETA.textoSubtituloBanner },
  };
  celdaSubtitulo.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: PALETA.navyMedio },
  };
  celdaSubtitulo.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(3).height = 20;

  // Fila 4: Separador
  ws.getRow(4).height = 10;

  const filaInicioDatos = 9;
  const filaFinDatos = filaInicioDatos + totalProductos - 1;

  // Filas 5 y 6: Tarjetas ejecutivas de resumen del pedido
  ws.getRow(5).height = 17;
  ws.getRow(6).height = 25;

  // Tarjeta 1: Distribuidor (A5:B6)
  ws.mergeCells('A5:B5');
  ws.mergeCells('A6:B6');
  const lblProv = ws.getCell('A5');
  lblProv.value = '  DISTRIBUIDOR / DROGUERÍA';
  lblProv.font = { name: FUENTE_BASE, size: 8, bold: true, color: { argb: PALETA.textoMuted } };
  lblProv.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETA.fondoResumenLabel } };
  lblProv.alignment = { vertical: 'middle', horizontal: 'left' };

  const valProv = ws.getCell('A6');
  valProv.value = `  ${proveedor}`;
  valProv.font = { name: FUENTE_BASE, size: 11, bold: true, color: { argb: PALETA.textoPrincipal } };
  valProv.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETA.blanco } };
  valProv.alignment = { vertical: 'middle', horizontal: 'left' };
  aplicarBordeCaja(ws, 5, 1, 6, 2);

  // Tarjeta 2: Fecha de emisión (C5:C6)
  const lblFecha = ws.getCell('C5');
  lblFecha.value = '  FECHA DE EMISIÓN';
  lblFecha.font = { name: FUENTE_BASE, size: 8, bold: true, color: { argb: PALETA.textoMuted } };
  lblFecha.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETA.fondoResumenLabel } };
  lblFecha.alignment = { vertical: 'middle', horizontal: 'left' };

  const valFecha = ws.getCell('C6');
  valFecha.value = `  ${fechaLegible} · ${horaLegible} hrs`;
  valFecha.font = {
    name: FUENTE_BASE,
    size: 10.5,
    bold: false,
    color: { argb: PALETA.textoPrincipal },
  };
  valFecha.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETA.blanco } };
  valFecha.alignment = { vertical: 'middle', horizontal: 'left' };
  aplicarBordeCaja(ws, 5, 3, 6, 3);

  // Tarjeta 3: Resumen de ítems y unidades (D5:E6)
  ws.mergeCells('D5:E5');
  ws.mergeCells('D6:E6');
  const lblItems = ws.getCell('D5');
  lblItems.value = 'RESUMEN DE ARTÍCULOS';
  lblItems.font = { name: FUENTE_BASE, size: 8, bold: true, color: { argb: PALETA.textoMuted } };
  lblItems.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETA.fondoResumenLabel } };
  lblItems.alignment = { vertical: 'middle', horizontal: 'center' };

  const valItems = ws.getCell('D6');
  valItems.value = `${totalProductos} producto(s) · ${totalUnidades.toLocaleString('es-CL')} unid.`;
  valItems.font = {
    name: FUENTE_BASE,
    size: 10.5,
    bold: true,
    color: { argb: PALETA.textoPrincipal },
  };
  valItems.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETA.blanco } };
  valItems.alignment = { vertical: 'middle', horizontal: 'center' };
  aplicarBordeCaja(ws, 5, 4, 6, 5);

  // Tarjeta 4: Monto Total Estimado con fórmula dinámica (F5:G6)
  ws.mergeCells('F5:G5');
  ws.mergeCells('F6:G6');
  const lblTotalTop = ws.getCell('F5');
  lblTotalTop.value = 'MONTO TOTAL ESTIMADO (CLP)  ';
  lblTotalTop.font = { name: FUENTE_BASE, size: 8, bold: true, color: { argb: PALETA.navyOscuro } };
  lblTotalTop.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: PALETA.fondoTotalDestacado },
  };
  lblTotalTop.alignment = { vertical: 'middle', horizontal: 'right' };

  const valTotalTop = ws.getCell('F6');
  valTotalTop.value = {
    formula: `SUM(G${filaInicioDatos}:G${filaFinDatos})`,
    result: totalGeneral,
  };
  valTotalTop.numFmt = '$#,##0';
  valTotalTop.font = { name: FUENTE_BASE, size: 13, bold: true, color: { argb: PALETA.navyOscuro } };
  valTotalTop.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: PALETA.fondoTotalCardValor },
  };
  valTotalTop.alignment = { vertical: 'middle', horizontal: 'right' };
  aplicarBordeCaja(ws, 5, 6, 6, 7, PALETA.navyMedio);

  // Fila 7: Separador antes de la tabla
  ws.getRow(7).height = 10;

  // Fila 8: Encabezado de columnas de la tabla de productos
  const encabezados = [
    { texto: 'N°', align: 'center' },
    { texto: 'CÓDIGO DE BARRA', align: 'left' },
    { texto: 'MEDICAMENTO / DESCRIPCIÓN', align: 'left' },
    { texto: 'VENCIMIENTO', align: 'center' },
    { texto: 'CANTIDAD', align: 'center' },
    { texto: 'PRECIO UNIT.', align: 'right' },
    { texto: 'SUBTOTAL', align: 'right' },
  ];

  const filaHeader = ws.getRow(8);
  filaHeader.height = 26;

  encabezados.forEach((col, idx) => {
    const cell = filaHeader.getCell(idx + 1);
    cell.value = col.texto;
    cell.font = { name: FUENTE_BASE, size: 9.5, bold: true, color: { argb: PALETA.blanco } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PALETA.navyOscuro } };
    cell.alignment = { vertical: 'middle', horizontal: col.align };
    cell.border = {
      top: { style: 'thin', color: { argb: PALETA.navyOscuro } },
      bottom: { style: 'medium', color: { argb: PALETA.navyMedio } },
      left:
        idx === 0
          ? { style: 'thin', color: { argb: PALETA.navyOscuro } }
          : { style: 'thin', color: { argb: PALETA.navyBordeHeader } },
      right:
        idx === encabezados.length - 1
          ? { style: 'thin', color: { argb: PALETA.navyOscuro } }
          : { style: 'thin', color: { argb: PALETA.navyBordeHeader } },
    };
  });

  // Filas de productos (fila 9 en adelante)
  productos.forEach((prod, index) => {
    const numFila = filaInicioDatos + index;
    const esImpar = index % 2 === 1;
    const colorFondoBase = esImpar ? PALETA.fondoZebra : PALETA.blanco;
    const colorFondoCant = esImpar ? PALETA.fondoCantidadImpar : PALETA.fondoCantidadPar;

    const fila = ws.getRow(numFila);
    const lineasNombre = Math.max(1, Math.ceil(prod.nombre.length / 45));
    fila.height = Math.max(24, lineasNombre * 15 + 8);

    // Columna 1: N° correlativo
    const cIndice = fila.getCell(1);
    cIndice.value = index + 1;
    cIndice.font = { name: FUENTE_BASE, size: 9.5, color: { argb: PALETA.textoMuted } };
    cIndice.alignment = { vertical: 'middle', horizontal: 'center' };

    // Columna 2: Código de barra (formato texto '@' para evitar notación científica en EAN-13)
    const cCodigo = fila.getCell(2);
    cCodigo.value = prod.codigo_barra || 'Sin registro';
    cCodigo.numFmt = '@';
    cCodigo.font = {
      name: FUENTE_BASE,
      size: 9.5,
      italic: !prod.codigo_barra,
      color: { argb: prod.codigo_barra ? PALETA.textoSecundario : PALETA.textoSinDato },
    };
    cCodigo.alignment = { vertical: 'middle', horizontal: 'left' };

    // Columna 3: Nombre del medicamento
    const cNombre = fila.getCell(3);
    cNombre.value = prod.nombre;
    cNombre.font = {
      name: FUENTE_BASE,
      size: 10,
      bold: true,
      color: { argb: PALETA.textoPrincipal },
    };
    cNombre.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    // Columna 4: Fecha de vencimiento
    const cVenc = fila.getCell(4);
    cVenc.value = prod.fecha_vencimiento || 'Sin registro';
    cVenc.numFmt = '@';
    cVenc.font = {
      name: FUENTE_BASE,
      size: 9.5,
      italic: !prod.fecha_vencimiento,
      color: { argb: prod.fecha_vencimiento ? PALETA.textoSecundario : PALETA.textoSinDato },
    };
    cVenc.alignment = { vertical: 'middle', horizontal: 'center' };

    // Columna 5: Cantidad solicitada
    const cCant = fila.getCell(5);
    cCant.value = prod.cantidad;
    cCant.numFmt = '#,##0';
    cCant.font = { name: FUENTE_BASE, size: 10, bold: true, color: { argb: PALETA.navyOscuro } };
    cCant.alignment = { vertical: 'middle', horizontal: 'center' };

    // Columna 6: Precio unitario en CLP
    const cPrecio = fila.getCell(6);
    if (prod.precio !== null) {
      cPrecio.value = prod.precio;
      cPrecio.numFmt = '$#,##0';
      cPrecio.font = { name: FUENTE_BASE, size: 9.5, color: { argb: PALETA.textoSecundario } };
    } else {
      cPrecio.value = 'Sin precio';
      cPrecio.font = {
        name: FUENTE_BASE,
        size: 9,
        italic: true,
        color: { argb: PALETA.textoSinDato },
      };
    }
    cPrecio.alignment = { vertical: 'middle', horizontal: 'right' };

    // Columna 7: Subtotal calculado con fórmula real de Excel (=E*F)
    const cSubtotal = fila.getCell(7);
    if (prod.precio !== null) {
      cSubtotal.value = {
        formula: `E${numFila}*F${numFila}`,
        result: prod.precio * prod.cantidad,
      };
    } else {
      cSubtotal.value = { formula: '0', result: 0 };
    }
    cSubtotal.numFmt = '$#,##0';
    cSubtotal.font = {
      name: FUENTE_BASE,
      size: 10,
      bold: true,
      color: { argb: PALETA.navyOscuro },
    };
    cSubtotal.alignment = { vertical: 'middle', horizontal: 'right' };

    // Relleno y bordes sutiles por celda
    for (let colIdx = 1; colIdx <= 7; colIdx++) {
      const cell = fila.getCell(colIdx);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: colIdx === 5 ? colorFondoCant : colorFondoBase },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: PALETA.bordeInterior } },
        bottom: { style: 'thin', color: { argb: PALETA.bordeInterior } },
        left: {
          style: 'thin',
          color: { argb: colIdx === 1 ? PALETA.bordeExterior : PALETA.bordeInterior },
        },
        right: {
          style: 'thin',
          color: { argb: colIdx === 7 ? PALETA.bordeExterior : PALETA.bordeInterior },
        },
      };
    }
  });

  // Activar autofiltro sobre la tabla de productos
  ws.autoFilter = {
    from: { row: 8, column: 1 },
    to: { row: filaFinDatos, column: 7 },
  };

  // Fila de totales al pie de la tabla
  const numFilaTotal = filaFinDatos + 1;
  const filaTotal = ws.getRow(numFilaTotal);
  filaTotal.height = 28;

  ws.mergeCells(`A${numFilaTotal}:D${numFilaTotal}`);
  const celdaEtiquetaTotal = ws.getCell(`A${numFilaTotal}`);
  celdaEtiquetaTotal.value = `TOTAL PEDIDO ${proveedor.toUpperCase()} (${totalProductos} PRODUCTO${totalProductos === 1 ? '' : 'S'})  `;
  celdaEtiquetaTotal.font = {
    name: FUENTE_BASE,
    size: 10,
    bold: true,
    color: { argb: PALETA.navyOscuro },
  };
  celdaEtiquetaTotal.alignment = { vertical: 'middle', horizontal: 'right' };

  const celdaTotalUnidades = ws.getCell(`E${numFilaTotal}`);
  celdaTotalUnidades.value = {
    formula: `SUM(E${filaInicioDatos}:E${filaFinDatos})`,
    result: totalUnidades,
  };
  celdaTotalUnidades.numFmt = '#,##0';
  celdaTotalUnidades.font = {
    name: FUENTE_BASE,
    size: 10.5,
    bold: true,
    color: { argb: PALETA.navyOscuro },
  };
  celdaTotalUnidades.alignment = { vertical: 'middle', horizontal: 'center' };

  const celdaMonedaLabel = ws.getCell(`F${numFilaTotal}`);
  celdaMonedaLabel.value = 'TOTAL CLP';
  celdaMonedaLabel.font = {
    name: FUENTE_BASE,
    size: 9.5,
    bold: true,
    color: { argb: PALETA.navyMedio },
  };
  celdaMonedaLabel.alignment = { vertical: 'middle', horizontal: 'right' };

  const celdaTotalMonto = ws.getCell(`G${numFilaTotal}`);
  celdaTotalMonto.value = {
    formula: `SUM(G${filaInicioDatos}:G${filaFinDatos})`,
    result: totalGeneral,
  };
  celdaTotalMonto.numFmt = '$#,##0';
  celdaTotalMonto.font = {
    name: FUENTE_BASE,
    size: 11.5,
    bold: true,
    color: { argb: PALETA.navyOscuro },
  };
  celdaTotalMonto.alignment = { vertical: 'middle', horizontal: 'right' };

  for (let colIdx = 1; colIdx <= 7; colIdx++) {
    const cell = filaTotal.getCell(colIdx);
    const esDestacadoFuerte = colIdx === 5 || colIdx === 7;
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: {
        argb: esDestacadoFuerte ? PALETA.fondoTotalFuerte : PALETA.fondoTotalDestacado,
      },
    };
    cell.border = {
      top: { style: 'medium', color: { argb: PALETA.navyMedio } },
      bottom: { style: 'double', color: { argb: PALETA.navyOscuro } },
      left: {
        style: 'thin',
        color: { argb: colIdx === 1 ? PALETA.bordeExterior : PALETA.bordeInterior },
      },
      right: {
        style: 'thin',
        color: { argb: colIdx === 7 ? PALETA.bordeExterior : PALETA.bordeInterior },
      },
    };
  }

  // Nota informativa al pie del documento
  const numFilaNota = numFilaTotal + 2;
  ws.mergeCells(`A${numFilaNota}:G${numFilaNota}`);
  const celdaNota = ws.getCell(`A${numFilaNota}`);
  celdaNota.value = `Documento generado automáticamente el ${fechaLegible} a las ${horaLegible} hrs · Valores referenciales según catálogo sincronizado para ${proveedor}.`;
  celdaNota.font = {
    name: FUENTE_BASE,
    size: 8.5,
    italic: true,
    color: { argb: PALETA.textoMuted },
  };
  celdaNota.alignment = { vertical: 'middle', horizontal: 'left' };
  ws.getRow(numFilaNota).height = 18;

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.isBuffer(arrayBuffer) ? arrayBuffer : Buffer.from(arrayBuffer);
  const slugDrogueria = construirSlugArchivo(proveedor);
  const nombreArchivo = `Pedido_${slugDrogueria}_${isoFecha}.xlsx`;

  return {
    buffer,
    nombreArchivo,
  };
}

module.exports = {
  generarExcelPedidoDrogueria,
};
