const STORAGE_KEY_CARRITO = 'farmacia_carrito_v1';

const formBusqueda = document.getElementById('form-busqueda');
const inputBusqueda = document.getElementById('input-busqueda');
const cuadroResultados = document.getElementById('cuadro-resultados');

const previewImg = document.getElementById('preview-img');
const previewPlaceholder = document.getElementById('preview-placeholder');
const previewPlaceholderText = document.getElementById('preview-placeholder-text');
const previewCaption = document.getElementById('preview-caption');

const btnAbrirCarrito = document.getElementById('btn-abrir-carrito');
const btnCerrarCarrito = document.getElementById('btn-cerrar-carrito');
const btnVaciarCarrito = document.getElementById('btn-vaciar-carrito');
const cartOverlay = document.getElementById('cart-overlay');
const cartDrawer = document.getElementById('cart-drawer');
const cartBody = document.getElementById('cart-body');
const cartSubtitle = document.getElementById('cart-subtitle');
const cartBadgeCount = document.getElementById('cart-badge-count');
const cartTriggerTotal = document.getElementById('cart-trigger-total');
const cartDrogueriasTotals = document.getElementById('cart-droguerias-totals');
const cartGrandTotal = document.getElementById('cart-grand-total');

let debounceTimer = null;
let ultimoIdConsulta = 0;

// Columnas base del catálogo comparativo (incluyendo Llacolen)
const DROGUERIAS_POR_DEFECTO = [
  { clave: 'provefarma', id_drogueria: -1, nombre: 'Provefarma', orden: 1 },
  { clave: 'mediven', id_drogueria: -2, nombre: 'Mediven', orden: 2 },
  { clave: 'drogueria toledo', id_drogueria: -3, nombre: 'Droguería Toledo', orden: 3 },
  { clave: 'llacolen', id_drogueria: -4, nombre: 'Llacolen', orden: 4 },
];

// Estado de droguerías y carrito (Map por id_producto)
let catalogoDroguerias = DROGUERIAS_POR_DEFECTO.map(({ id_drogueria, nombre }) => ({
  id_drogueria,
  nombre,
}));
const carritoMap = new Map();

// Estado de la fila actualmente seleccionada en la tabla
let estadoSeleccion = null;

function enfocarBuscador() {
  if (inputBusqueda) {
    inputBusqueda.focus();
  }
}

function formatearPrecio(precio) {
  if (precio === null || precio === undefined || Number.isNaN(Number(precio))) {
    return 'Sin precio';
  }
  return `$${Math.round(Number(precio)).toLocaleString('es-CL')}`;
}

function normalizarClaveDrogueria(nombre) {
  return String(nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function obtenerDefinicionBaseDrogueria(nombre) {
  const clave = normalizarClaveDrogueria(nombre);
  if (!clave) return null;
  const exacta = DROGUERIAS_POR_DEFECTO.find((d) => d.clave === clave);
  if (exacta) return exacta;
  if (clave.includes('llacolen')) return DROGUERIAS_POR_DEFECTO.find((d) => d.clave === 'llacolen');
  if (clave.includes('toledo')) {
    return DROGUERIAS_POR_DEFECTO.find((d) => d.clave === 'drogueria toledo');
  }
  if (clave.includes('provefarma')) {
    return DROGUERIAS_POR_DEFECTO.find((d) => d.clave === 'provefarma');
  }
  if (clave.includes('mediven')) return DROGUERIAS_POR_DEFECTO.find((d) => d.clave === 'mediven');
  return null;
}

function formatearNombreDrogueria(nombre) {
  const texto = String(nombre || '').trim();
  const base = obtenerDefinicionBaseDrogueria(texto);
  if (base) {
    return base.nombre;
  }
  return texto;
}

function normalizarCatalogoDroguerias(listaRemota) {
  const origen = Array.isArray(listaRemota) ? listaRemota : [];
  const conteoPorClave = new Map();

  origen.forEach((d) => {
    const base = obtenerDefinicionBaseDrogueria(d?.nombre);
    if (base) {
      conteoPorClave.set(base.clave, (conteoPorClave.get(base.clave) || 0) + 1);
    }
  });

  const clavesPresentes = new Set();
  const resultado = origen
    .filter((d) => d && d.id_drogueria !== undefined && d.id_drogueria !== null)
    .map((d) => {
      const base = obtenerDefinicionBaseDrogueria(d.nombre);
      if (base) {
        clavesPresentes.add(base.clave);
      }
      const usarNombreCanonico = base && conteoPorClave.get(base.clave) === 1;
      return {
        id_drogueria: Number(d.id_drogueria),
        nombre: usarNombreCanonico ? base.nombre : formatearNombreDrogueria(d.nombre),
        _orden: base ? base.orden : 99,
      };
    });

  DROGUERIAS_POR_DEFECTO.forEach((base) => {
    if (!clavesPresentes.has(base.clave)) {
      resultado.push({
        id_drogueria: base.id_drogueria,
        nombre: base.nombre,
        _orden: base.orden,
      });
    }
  });

  resultado.sort((a, b) => {
    if (a._orden !== b._orden) return a._orden - b._orden;
    return a.id_drogueria - b.id_drogueria;
  });

  return resultado.map(({ id_drogueria, nombre }) => ({ id_drogueria, nombre }));
}

/* =========================================================================
   Persistencia y gestión del Carrito de Compras
   ========================================================================= */

function cargarCarritoDesdeStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CARRITO);
    if (!raw) return;
    const arreglo = JSON.parse(raw);
    if (!Array.isArray(arreglo)) return;

    carritoMap.clear();
    arreglo.forEach((item) => {
      if (item && item.id_producto && Number(item.cantidad) > 0) {
        carritoMap.set(Number(item.id_producto), {
          ...item,
          id_producto: Number(item.id_producto),
          id_drogueria: Number(item.id_drogueria),
          precio:
            item.precio !== null && item.precio !== undefined && !Number.isNaN(Number(item.precio))
              ? Number(item.precio)
              : null,
          cantidad: Math.floor(Number(item.cantidad)),
        });
      }
    });
  } catch {
    carritoMap.clear();
  }
}

function guardarCarritoEnStorage() {
  try {
    const arreglo = Array.from(carritoMap.values());
    localStorage.setItem(STORAGE_KEY_CARRITO, JSON.stringify(arreglo));
  } catch {
    // Ignorar errores de cuota de navegador
  }
}

function obtenerCantidadEnCarrito(idProducto) {
  const item = carritoMap.get(Number(idProducto));
  return item ? item.cantidad : 0;
}

function establecerCantidadEnCarrito(datosProducto, cantidad) {
  const idProd = Number(datosProducto.id_producto);
  const cantEntera = Math.max(0, Math.floor(Number(cantidad) || 0));

  if (cantEntera <= 0) {
    carritoMap.delete(idProd);
  } else {
    carritoMap.set(idProd, {
      id_producto: idProd,
      id_drogueria: Number(datosProducto.id_drogueria),
      nombre_drogueria: datosProducto.nombre_drogueria,
      nombre: datosProducto.nombre,
      imagen_local: datosProducto.imagen_local || null,
      precio:
        datosProducto.precio !== null &&
        datosProducto.precio !== undefined &&
        !Number.isNaN(Number(datosProducto.precio))
          ? Number(datosProducto.precio)
          : null,
      fecha_vencimiento: datosProducto.fecha_vencimiento || null,
      codigo_barra: datosProducto.codigo_barra || null,
      cantidad: cantEntera,
    });
  }

  guardarCarritoEnStorage();
  actualizarVistaCarrito();
  sincronizarIndicadoresTabla();
}

function obtenerListaDrogueriasParaTotales() {
  const mapa = new Map();
  const idPlaceholderPorClave = new Map();

  catalogoDroguerias.forEach((d) => {
    const idNum = Number(d.id_drogueria);
    const nombreFmt = formatearNombreDrogueria(d.nombre);
    mapa.set(idNum, nombreFmt);
    if (idNum < 0) {
      idPlaceholderPorClave.set(normalizarClaveDrogueria(nombreFmt), idNum);
    }
  });

  carritoMap.forEach((item) => {
    const nombreFmt = formatearNombreDrogueria(item.nombre_drogueria);
    const clave = normalizarClaveDrogueria(nombreFmt);
    if (idPlaceholderPorClave.has(clave) && item.id_drogueria > 0) {
      mapa.delete(idPlaceholderPorClave.get(clave));
      idPlaceholderPorClave.delete(clave);
    }
    if (!mapa.has(item.id_drogueria)) {
      mapa.set(item.id_drogueria, nombreFmt);
    }
  });

  return Array.from(mapa.entries()).map(([id_drogueria, nombre]) => ({
    id_drogueria,
    nombre,
  }));
}

function extraerNombreArchivoDesdeHeader(contentDisposition, nombreFallback) {
  if (!contentDisposition) return nombreFallback;

  const matchUtf8 = contentDisposition.match(/filename\*=UTF-8''([^;\s]+)/i);
  if (matchUtf8 && matchUtf8[1]) {
    try {
      return decodeURIComponent(matchUtf8[1]);
    } catch {
      // Continuar con fallback estándar
    }
  }

  const matchSimple = contentDisposition.match(/filename="?([^";]+)"?/i);
  if (matchSimple && matchSimple[1]) {
    return matchSimple[1].trim();
  }

  return nombreFallback;
}

async function descargarExcelPedidoDrogueria(drog, listaItems, botonEl, errorEl) {
  if (!Array.isArray(listaItems) || listaItems.length === 0) return;

  const spanTexto = botonEl.querySelector('.btn-excel-texto');
  const textoOriginal = spanTexto ? spanTexto.textContent : 'Descargar Excel pedido';

  botonEl.disabled = true;
  if (spanTexto) {
    spanTexto.textContent = 'Generando Excel...';
  }
  if (errorEl) {
    errorEl.textContent = '';
    errorEl.classList.add('hidden');
  }

  try {
    const resp = await fetch('/api/pedidos/excel', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id_drogueria: drog.id_drogueria,
        nombre_drogueria: drog.nombre,
        items: listaItems,
      }),
    });

    if (!resp.ok) {
      let detalle = 'No se pudo generar el archivo Excel.';
      try {
        const errJson = await resp.json();
        if (errJson && errJson.mensaje) {
          detalle = errJson.mensaje;
        }
      } catch {
        // Mantener mensaje por defecto
      }
      throw new Error(detalle);
    }

    const blob = await resp.blob();
    const slugFallback = String(drog.nombre || 'Drogueria')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const nombreArchivo = extraerNombreArchivoDesdeHeader(
      resp.headers.get('Content-Disposition'),
      `Pedido_${slugFallback || 'Drogueria'}.xlsx`
    );

    const urlBlob = window.URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = urlBlob;
    enlace.download = nombreArchivo;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => window.URL.revokeObjectURL(urlBlob), 1500);
  } catch (err) {
    if (errorEl) {
      errorEl.textContent = err.message || 'Error al descargar el pedido en Excel.';
      errorEl.classList.remove('hidden');
    }
  } finally {
    botonEl.disabled = false;
    if (spanTexto) {
      spanTexto.textContent = textoOriginal;
    }
  }
}

function actualizarVistaCarrito() {
  const items = Array.from(carritoMap.values());
  const listaDroguerias = obtenerListaDrogueriasParaTotales();

  let totalUnidades = 0;
  let totalGeneral = 0;
  const totalesPorDrogueria = new Map();
  const itemsPorDrogueria = new Map();

  listaDroguerias.forEach((d) => {
    totalesPorDrogueria.set(d.id_drogueria, 0);
    itemsPorDrogueria.set(d.id_drogueria, []);
  });

  items.forEach((item) => {
    totalUnidades += item.cantidad;
    const subtotalItem = (item.precio || 0) * item.cantidad;
    totalGeneral += subtotalItem;

    totalesPorDrogueria.set(
      item.id_drogueria,
      (totalesPorDrogueria.get(item.id_drogueria) || 0) + subtotalItem
    );

    if (!itemsPorDrogueria.has(item.id_drogueria)) {
      itemsPorDrogueria.set(item.id_drogueria, []);
    }
    itemsPorDrogueria.get(item.id_drogueria).push(item);
  });

  // Actualizar botón superior del carrito
  cartBadgeCount.textContent = String(totalUnidades);
  cartTriggerTotal.textContent = formatearPrecio(totalGeneral);

  if (items.length === 0) {
    btnVaciarCarrito.classList.add('hidden');
    cartSubtitle.textContent = 'Sin productos seleccionados';
    cartBody.innerHTML = '<div class="cart-empty">No hay medicamentos agregados al carrito.</div>';
  } else {
    btnVaciarCarrito.classList.remove('hidden');
    cartSubtitle.textContent = `${items.length} producto(s) · ${totalUnidades} unidad(es)`;
    cartBody.innerHTML = '';

    listaDroguerias.forEach((drog) => {
      const listaItems = itemsPorDrogueria.get(drog.id_drogueria) || [];
      if (listaItems.length === 0) return;

      const subtotalDrog = totalesPorDrogueria.get(drog.id_drogueria) || 0;

      const grupoEl = document.createElement('section');
      grupoEl.className = 'cart-group';

      const headerEl = document.createElement('div');
      headerEl.className = 'cart-group-header';

      const nombreDrogEl = document.createElement('span');
      nombreDrogEl.className = 'cart-group-name';
      nombreDrogEl.textContent = drog.nombre;

      const subDrogEl = document.createElement('span');
      subDrogEl.className = 'cart-group-subtotal';
      subDrogEl.textContent = formatearPrecio(subtotalDrog);

      headerEl.appendChild(nombreDrogEl);
      headerEl.appendChild(subDrogEl);
      grupoEl.appendChild(headerEl);

      const contenedorItems = document.createElement('div');
      contenedorItems.className = 'cart-group-items';

      listaItems.forEach((item) => {
        const filaItem = document.createElement('div');
        filaItem.className = 'cart-item';

        // Miniatura
        const thumb = document.createElement('div');
        thumb.className = 'cart-item-thumb';
        if (item.imagen_local) {
          const img = document.createElement('img');
          img.src = item.imagen_local;
          img.alt = item.nombre;
          img.onerror = () => {
            thumb.textContent = 'S/I';
          };
          thumb.appendChild(img);
        } else {
          thumb.textContent = 'S/I';
        }
        filaItem.appendChild(thumb);

        // Contenido con toda la información del medicamento
        const content = document.createElement('div');
        content.className = 'cart-item-content';

        const titleRow = document.createElement('div');
        titleRow.className = 'cart-item-title-row';

        const nameEl = document.createElement('div');
        nameEl.className = 'cart-item-name';
        nameEl.textContent = item.nombre;

        const btnQuitar = document.createElement('button');
        btnQuitar.type = 'button';
        btnQuitar.className = 'btn-remove-item';
        btnQuitar.textContent = 'Quitar';
        btnQuitar.addEventListener('click', () => {
          establecerCantidadEnCarrito(item, 0);
        });

        titleRow.appendChild(nameEl);
        titleRow.appendChild(btnQuitar);
        content.appendChild(titleRow);

        const meta = document.createElement('div');
        meta.className = 'cart-item-meta';

        const metaPrecio = document.createElement('div');
        metaPrecio.textContent = formatearPrecio(item.precio);
        const lblP = document.createElement('span');
        lblP.textContent = 'Precio unit.: ';
        metaPrecio.prepend(lblP);

        const metaVenc = document.createElement('div');
        metaVenc.textContent = item.fecha_vencimiento || 'Sin registro';
        const lblV = document.createElement('span');
        lblV.textContent = 'Vencimiento: ';
        metaVenc.prepend(lblV);

        const metaCod = document.createElement('div');
        metaCod.textContent = item.codigo_barra || 'Sin registro';
        const lblC = document.createElement('span');
        lblC.textContent = 'Código: ';
        metaCod.prepend(lblC);

        meta.appendChild(metaPrecio);
        meta.appendChild(metaVenc);
        meta.appendChild(metaCod);
        content.appendChild(meta);

        // Controles de cantidad y subtotal del producto
        const bottomRow = document.createElement('div');
        bottomRow.className = 'cart-item-bottom';

        const controles = document.createElement('div');
        controles.className = 'cantidad-controles';

        const btnMenos = document.createElement('button');
        btnMenos.type = 'button';
        btnMenos.className = 'qty-btn';
        btnMenos.textContent = '−';
        btnMenos.addEventListener('click', () => {
          establecerCantidadEnCarrito(item, item.cantidad - 1);
        });

        const inputCant = document.createElement('input');
        inputCant.type = 'number';
        inputCant.className = 'qty-input';
        inputCant.min = '0';
        inputCant.step = '1';
        inputCant.value = String(item.cantidad);

        inputCant.addEventListener('change', () => {
          const nuevoValor = parseInt(inputCant.value, 10);
          establecerCantidadEnCarrito(item, Number.isNaN(nuevoValor) ? 0 : nuevoValor);
        });

        const btnMas = document.createElement('button');
        btnMas.type = 'button';
        btnMas.className = 'qty-btn';
        btnMas.textContent = '+';
        btnMas.addEventListener('click', () => {
          establecerCantidadEnCarrito(item, item.cantidad + 1);
        });

        controles.appendChild(btnMenos);
        controles.appendChild(inputCant);
        controles.appendChild(btnMas);

        const subtotalItemEl = document.createElement('div');
        subtotalItemEl.className = 'cart-item-total';
        subtotalItemEl.textContent = `Subtotal: ${formatearPrecio((item.precio || 0) * item.cantidad)}`;

        bottomRow.appendChild(controles);
        bottomRow.appendChild(subtotalItemEl);
        content.appendChild(bottomRow);

        filaItem.appendChild(content);
        contenedorItems.appendChild(filaItem);
      });

      grupoEl.appendChild(contenedorItems);

      // Pie del bloque de la droguería con resumen de unidades y botón "Descargar Excel pedido"
      const unidadesDrog = listaItems.reduce((acc, it) => acc + (it.cantidad || 0), 0);

      const footerDrogEl = document.createElement('div');
      footerDrogEl.className = 'cart-group-footer';

      const filaAccionEl = document.createElement('div');
      filaAccionEl.className = 'cart-group-footer-row';

      const resumenUnidadesEl = document.createElement('span');
      resumenUnidadesEl.className = 'cart-group-count';
      resumenUnidadesEl.textContent = `${listaItems.length} producto(s) · ${unidadesDrog} unid.`;

      const btnExcel = document.createElement('button');
      btnExcel.type = 'button';
      btnExcel.className = 'btn-excel-pedido';
      btnExcel.setAttribute('aria-label', `Descargar Excel pedido de ${drog.nombre}`);
      btnExcel.innerHTML = `
        <svg class="btn-excel-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <path d="M12 18v-6"></path>
          <path d="M9.5 15.5L12 18l2.5-2.5"></path>
        </svg>
        <span class="btn-excel-texto">Descargar Excel pedido</span>
      `;

      const msgErrorExcel = document.createElement('div');
      msgErrorExcel.className = 'cart-excel-error hidden';

      btnExcel.addEventListener('click', () => {
        descargarExcelPedidoDrogueria(drog, listaItems, btnExcel, msgErrorExcel);
      });

      filaAccionEl.appendChild(resumenUnidadesEl);
      filaAccionEl.appendChild(btnExcel);
      footerDrogEl.appendChild(filaAccionEl);
      footerDrogEl.appendChild(msgErrorExcel);
      grupoEl.appendChild(footerDrogEl);

      cartBody.appendChild(grupoEl);
    });
  }

  // Detalle inferior de totales por cada droguería y suma total general
  cartDrogueriasTotals.innerHTML = '';
  listaDroguerias.forEach((drog) => {
    const monto = totalesPorDrogueria.get(drog.id_drogueria) || 0;
    const filaTotalDrog = document.createElement('div');
    filaTotalDrog.className = `cart-drogueria-total-row${monto === 0 ? ' sin-monto' : ''}`;

    const spanNombre = document.createElement('span');
    spanNombre.textContent = drog.nombre;

    const spanMonto = document.createElement('span');
    spanMonto.textContent = formatearPrecio(monto);

    filaTotalDrog.appendChild(spanNombre);
    filaTotalDrog.appendChild(spanMonto);
    cartDrogueriasTotals.appendChild(filaTotalDrog);
  });

  cartGrandTotal.textContent = formatearPrecio(totalGeneral);
}

function abrirCarrito() {
  cartOverlay.classList.remove('hidden');
  cartDrawer.classList.remove('hidden');
}

function cerrarCarrito() {
  cartOverlay.classList.add('hidden');
  cartDrawer.classList.add('hidden');
}

/* =========================================================================
   Vista previa dinámica de imagen
   ========================================================================= */

function resetearVistaPrevia() {
  previewImg.classList.add('hidden');
  previewImg.removeAttribute('src');
  previewPlaceholder.classList.remove('hidden');
  previewPlaceholderText.textContent = 'Vista previa del producto';
  previewCaption.textContent = 'Pase el cursor sobre un medicamento';
}

function actualizarVistaPrevia(producto) {
  if (!producto) {
    resetearVistaPrevia();
    return;
  }

  previewCaption.textContent = producto.nombre || 'Medicamento';

  if (producto.imagen_local) {
    previewImg.onload = () => {
      previewPlaceholder.classList.add('hidden');
      previewImg.classList.remove('hidden');
    };
    previewImg.onerror = () => {
      previewImg.classList.add('hidden');
      previewPlaceholder.classList.remove('hidden');
      previewPlaceholderText.textContent = 'Sin imagen disponible';
    };
    previewImg.alt = producto.nombre || 'Imagen del medicamento';
    previewImg.src = producto.imagen_local;
  } else {
    previewImg.classList.add('hidden');
    previewImg.removeAttribute('src');
    previewPlaceholder.classList.remove('hidden');
    previewPlaceholderText.textContent = 'Sin imagen disponible';
  }
}

/* =========================================================================
   Tabla comparativa y selector de cantidad por droguería
   ========================================================================= */

function limpiarSeleccionActual() {
  if (estadoSeleccion) {
    estadoSeleccion.tr.classList.remove('seleccionada');
    estadoSeleccion.celdasPorDrogueria.forEach((td) => td.classList.remove('celda-activa'));
    const cuadroPrevio = estadoSeleccion.tdProducto.querySelector('.cuadro-cantidad');
    if (cuadroPrevio) {
      cuadroPrevio.remove();
    }
  }
  estadoSeleccion = null;
}

function construirEncabezadoComparativo(droguerias) {
  const thead = document.createElement('thead');
  const trHead = document.createElement('tr');

  const thProducto = document.createElement('th');
  thProducto.className = 'col-producto';
  thProducto.textContent = 'Producto';
  trHead.appendChild(thProducto);

  droguerias.forEach((drog) => {
    const thDrog = document.createElement('th');
    thDrog.className = 'col-drogueria';
    thDrog.textContent = formatearNombreDrogueria(drog.nombre);
    trHead.appendChild(thDrog);
  });

  thead.appendChild(trHead);
  return thead;
}

function renderizarTablaConMensaje(droguerias, mensaje, esError = false) {
  const columnas =
    Array.isArray(droguerias) && droguerias.length > 0 ? droguerias : catalogoDroguerias;

  const tabla = document.createElement('table');
  tabla.className = 'results-table tabla-vacia';
  tabla.appendChild(construirEncabezadoComparativo(columnas));

  const tbody = document.createElement('tbody');
  const tr = document.createElement('tr');
  tr.className = 'fila-estado-vacio';

  const td = document.createElement('td');
  td.className = 'celda-estado-vacio';
  td.colSpan = columnas.length + 1;

  const divEstado = document.createElement('div');
  divEstado.className = `empty-state${esError ? ' error-text' : ''}`;
  divEstado.textContent = mensaje;

  td.appendChild(divEstado);
  tr.appendChild(td);
  tbody.appendChild(tr);
  tabla.appendChild(tbody);

  cuadroResultados.innerHTML = '';
  cuadroResultados.appendChild(tabla);
}

function mostrarEstadoVacio() {
  limpiarSeleccionActual();
  resetearVistaPrevia();
  renderizarTablaConMensaje(
    catalogoDroguerias,
    'Escriba el nombre o código de barra de un medicamento para comparar disponibilidad y precios entre droguerías.'
  );
}

function sincronizarIndicadoresTabla() {
  // Actualizar etiquetas "En carrito: X" de todas las celdas visibles
  const badges = cuadroResultados.querySelectorAll('[data-badge-producto]');
  badges.forEach((badgeEl) => {
    const idProd = Number(badgeEl.getAttribute('data-badge-producto'));
    const cant = obtenerCantidadEnCarrito(idProd);
    if (cant > 0) {
      badgeEl.textContent = `En carrito: ${cant}`;
      badgeEl.classList.remove('hidden');
    } else {
      badgeEl.textContent = '';
      badgeEl.classList.add('hidden');
    }
  });

  // Si hay un cuadro de cantidad abierto, sincronizar su valor numérico
  if (estadoSeleccion && estadoSeleccion.inputCantidad) {
    const ofertaActiva =
      estadoSeleccion.prod.droguerias[estadoSeleccion.idDrogueriaActiva] || null;
    if (ofertaActiva && document.activeElement !== estadoSeleccion.inputCantidad) {
      estadoSeleccion.inputCantidad.value = String(
        obtenerCantidadEnCarrito(ofertaActiva.id_producto)
      );
    }
  }
}

function elegirDrogueriaPorDefecto(prod, droguerias) {
  const disponibles = droguerias.filter(
    (d) => prod.droguerias && prod.droguerias[d.id_drogueria]
  );
  if (disponibles.length === 0) return null;

  // Si alguna droguería de esta fila ya tiene unidades en el carrito, priorizarla
  const conCarrito = disponibles.find(
    (d) => obtenerCantidadEnCarrito(prod.droguerias[d.id_drogueria].id_producto) > 0
  );
  if (conCarrito) return conCarrito.id_drogueria;

  // Si no, elegir la droguería con el menor precio
  let mejor = disponibles[0];
  disponibles.forEach((d) => {
    const pActual = prod.droguerias[d.id_drogueria].precio;
    const pMejor = prod.droguerias[mejor.id_drogueria].precio;
    if (pActual !== null && (pMejor === null || pActual < pMejor)) {
      mejor = d;
    }
  });
  return mejor.id_drogueria;
}

function construirDatosCarritoDesdeOferta(prod, drog, oferta) {
  return {
    id_producto: oferta.id_producto,
    id_drogueria: drog.id_drogueria,
    nombre_drogueria: formatearNombreDrogueria(drog.nombre),
    nombre: prod.nombre,
    imagen_local: prod.imagen_local || null,
    precio: oferta.precio,
    fecha_vencimiento: oferta.fecha_vencimiento || null,
    codigo_barra: oferta.codigo_barra || null,
  };
}

function activarFilaYDrogueria(tr, tdProducto, prod, droguerias, celdasPorDrogueria, idDrogueriaElegida) {
  const disponibles = droguerias.filter(
    (d) => prod.droguerias && prod.droguerias[d.id_drogueria]
  );
  if (disponibles.length === 0) return;

  const idDrogFinal =
    idDrogueriaElegida && prod.droguerias[idDrogueriaElegida]
      ? idDrogueriaElegida
      : elegirDrogueriaPorDefecto(prod, droguerias);

  if (
    estadoSeleccion &&
    estadoSeleccion.tr === tr &&
    estadoSeleccion.idDrogueriaActiva === idDrogFinal
  ) {
    actualizarVistaPrevia(prod);
    return;
  }

  limpiarSeleccionActual();

  tr.classList.add('seleccionada');
  const celdaActiva = celdasPorDrogueria.get(idDrogFinal);
  if (celdaActiva) {
    celdaActiva.classList.add('celda-activa');
  }

  const drogObj = disponibles.find((d) => d.id_drogueria === idDrogFinal) || disponibles[0];
  const ofertaActiva = prod.droguerias[drogObj.id_drogueria];
  const datosItem = construirDatosCarritoDesdeOferta(prod, drogObj, ofertaActiva);

  // Construir cuadro de cantidad
  const contenedor = document.createElement('div');
  contenedor.className = 'cuadro-cantidad';

  // Selector rápido de droguería disponible para este medicamento
  const chipsRow = document.createElement('div');
  chipsRow.className = 'cantidad-droguerias-row';

  disponibles.forEach((d) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `drogueria-chip${d.id_drogueria === drogObj.id_drogueria ? ' activa' : ''}`;
    chip.textContent = formatearNombreDrogueria(d.nombre);
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      activarFilaYDrogueria(tr, tdProducto, prod, droguerias, celdasPorDrogueria, d.id_drogueria);
    });
    chipsRow.appendChild(chip);
  });
  contenedor.appendChild(chipsRow);

  // Fila del stepper numérico (- / número / +)
  const stepperRow = document.createElement('div');
  stepperRow.className = 'cantidad-stepper-row';

  const label = document.createElement('span');
  label.className = 'cantidad-label';
  label.textContent = 'Cantidad:';

  const controles = document.createElement('div');
  controles.className = 'cantidad-controles';

  const btnMenos = document.createElement('button');
  btnMenos.type = 'button';
  btnMenos.className = 'qty-btn';
  btnMenos.textContent = '−';
  btnMenos.setAttribute('aria-label', 'Disminuir cantidad');

  const inputCantidad = document.createElement('input');
  inputCantidad.type = 'number';
  inputCantidad.className = 'qty-input';
  inputCantidad.min = '0';
  inputCantidad.step = '1';
  inputCantidad.value = String(obtenerCantidadEnCarrito(ofertaActiva.id_producto));
  inputCantidad.setAttribute('aria-label', 'Cantidad del medicamento');

  const btnMas = document.createElement('button');
  btnMas.type = 'button';
  btnMas.className = 'qty-btn';
  btnMas.textContent = '+';
  btnMas.setAttribute('aria-label', 'Aumentar cantidad');

  btnMenos.addEventListener('click', () => {
    const actual = parseInt(inputCantidad.value, 10) || 0;
    const nuevo = Math.max(0, actual - 1);
    inputCantidad.value = String(nuevo);
    establecerCantidadEnCarrito(datosItem, nuevo);
  });

  btnMas.addEventListener('click', () => {
    const actual = parseInt(inputCantidad.value, 10) || 0;
    const nuevo = actual + 1;
    inputCantidad.value = String(nuevo);
    establecerCantidadEnCarrito(datosItem, nuevo);
  });

  inputCantidad.addEventListener('input', () => {
    const soloDigitos = inputCantidad.value.replace(/[^\d]/g, '');
    if (inputCantidad.value !== soloDigitos) {
      inputCantidad.value = soloDigitos;
    }
    const valor = soloDigitos === '' ? 0 : parseInt(soloDigitos, 10);
    establecerCantidadEnCarrito(datosItem, Number.isNaN(valor) ? 0 : valor);
  });

  inputCantidad.addEventListener('blur', () => {
    const valor = parseInt(inputCantidad.value, 10);
    const normalizado = Number.isNaN(valor) || valor < 0 ? 0 : valor;
    inputCantidad.value = String(normalizado);
    establecerCantidadEnCarrito(datosItem, normalizado);
  });

  contenedor.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  controles.appendChild(btnMenos);
  controles.appendChild(inputCantidad);
  controles.appendChild(btnMas);

  stepperRow.appendChild(label);
  stepperRow.appendChild(controles);
  contenedor.appendChild(stepperRow);

  tdProducto.appendChild(contenedor);

  estadoSeleccion = {
    tr,
    tdProducto,
    prod,
    idDrogueriaActiva: drogObj.id_drogueria,
    celdasPorDrogueria,
    inputCantidad,
  };

  actualizarVistaPrevia(prod);
}

async function cargarDrogueriasIniciales() {
  try {
    const resp = await fetch('/api/droguerias');
    const data = await resp.json();
    if (data.ok && Array.isArray(data.droguerias)) {
      catalogoDroguerias = normalizarCatalogoDroguerias(data.droguerias);
      actualizarVistaCarrito();
      if (!inputBusqueda.value.trim()) {
        mostrarEstadoVacio();
      }
    }
  } catch {
    // Se actualizará al realizar la primera búsqueda
  }
}

async function ejecutarBusqueda(termino) {
  const limpio = String(termino || '').trim();
  if (!limpio) {
    ultimoIdConsulta += 1;
    mostrarEstadoVacio();
    return;
  }

  const consultaId = ++ultimoIdConsulta;

  try {
    const url = `/api/buscar?q=${encodeURIComponent(limpio)}`;
    const response = await fetch(url);
    const data = await response.json();

    if (consultaId !== ultimoIdConsulta) {
      return;
    }

    if (inputBusqueda.value.trim() === '') {
      mostrarEstadoVacio();
      return;
    }

    if (!data.ok) {
      limpiarSeleccionActual();
      renderizarTablaConMensaje(
        catalogoDroguerias,
        `Error al consultar: ${data.error || data.mensaje}`,
        true
      );
      return;
    }

    const drogueriasNormalizadas = normalizarCatalogoDroguerias(data.droguerias || []);
    catalogoDroguerias = drogueriasNormalizadas;
    actualizarVistaCarrito();

    renderizarTablaComparativa(drogueriasNormalizadas, data.resultados || []);
  } catch (err) {
    if (consultaId !== ultimoIdConsulta) {
      return;
    }
    limpiarSeleccionActual();
    renderizarTablaConMensaje(
      catalogoDroguerias,
      `No se pudo conectar con el servidor: ${err.message}`,
      true
    );
  }
}

function renderizarTablaComparativa(droguerias, productos) {
  limpiarSeleccionActual();

  if (!productos || productos.length === 0) {
    resetearVistaPrevia();
    renderizarTablaConMensaje(
      droguerias,
      'No se encontraron medicamentos con ese nombre o código de barra.'
    );
    return;
  }

  const tabla = document.createElement('table');
  tabla.className = 'results-table';
  tabla.appendChild(construirEncabezadoComparativo(droguerias));

  const tbody = document.createElement('tbody');
  tbody.addEventListener('mouseleave', () => {
    if (estadoSeleccion && estadoSeleccion.prod) {
      actualizarVistaPrevia(estadoSeleccion.prod);
    }
  });

  productos.forEach((prod) => {
    const tr = document.createElement('tr');
    tr.className = 'fila-producto';

    const tdProducto = document.createElement('td');
    tdProducto.className = 'celda-producto';

    const divNombre = document.createElement('div');
    divNombre.className = 'producto-nombre';
    divNombre.textContent = prod.nombre || '-';
    tdProducto.appendChild(divNombre);

    tr.appendChild(tdProducto);

    const cantidadOfertasConPrecio = droguerias.filter((drog) => {
      const of = prod.droguerias ? prod.droguerias[drog.id_drogueria] : null;
      return of && of.precio !== null && of.precio !== undefined;
    }).length;

    const celdasPorDrogueria = new Map();

    droguerias.forEach((drog) => {
      const tdDrog = document.createElement('td');
      tdDrog.className = 'celda-drogueria';
      tdDrog.setAttribute('data-drogueria', formatearNombreDrogueria(drog.nombre));
      celdasPorDrogueria.set(drog.id_drogueria, tdDrog);

      const oferta = prod.droguerias ? prod.droguerias[drog.id_drogueria] : null;

      if (!oferta) {
        tdDrog.classList.add('celda-vacia');
      } else {
        const contenedorOferta = document.createElement('div');
        contenedorOferta.className = 'oferta-drogueria';

        // 1. Precio + indicadores sutiles
        const lineaPrecio = document.createElement('div');
        lineaPrecio.className = 'oferta-precio-linea';

        const spanPrecio = document.createElement('span');
        spanPrecio.className = 'oferta-precio';
        spanPrecio.textContent = formatearPrecio(oferta.precio);
        lineaPrecio.appendChild(spanPrecio);

        if (
          cantidadOfertasConPrecio > 1 &&
          oferta.precio !== null &&
          oferta.precio === prod.precio_minimo
        ) {
          const badgeMenor = document.createElement('span');
          badgeMenor.className = 'etiqueta-menor-precio';
          badgeMenor.textContent = 'Menor precio';
          lineaPrecio.appendChild(badgeMenor);
        }

        const cantActual = obtenerCantidadEnCarrito(oferta.id_producto);
        const badgeCarrito = document.createElement('span');
        badgeCarrito.className = `badge-en-carrito${cantActual > 0 ? '' : ' hidden'}`;
        badgeCarrito.setAttribute('data-badge-producto', String(oferta.id_producto));
        badgeCarrito.textContent = cantActual > 0 ? `En carrito: ${cantActual}` : '';
        lineaPrecio.appendChild(badgeCarrito);

        contenedorOferta.appendChild(lineaPrecio);

        // 2. Fecha de vencimiento
        const divVenc = document.createElement('div');
        divVenc.className = 'oferta-detalle';
        const lblVenc = document.createElement('span');
        lblVenc.textContent = 'Vencimiento: ';
        divVenc.appendChild(lblVenc);
        divVenc.appendChild(document.createTextNode(oferta.fecha_vencimiento || 'Sin registro'));
        contenedorOferta.appendChild(divVenc);

        // 3. Código de barra
        const divCod = document.createElement('div');
        divCod.className = 'oferta-detalle';
        const lblCod = document.createElement('span');
        lblCod.textContent = 'Código: ';
        divCod.appendChild(lblCod);
        divCod.appendChild(document.createTextNode(oferta.codigo_barra || 'Sin registro'));
        contenedorOferta.appendChild(divCod);

        tdDrog.appendChild(contenedorOferta);

        // Clic directo en una celda de droguería selecciona esa droguería para el carrito
        tdDrog.addEventListener('click', (e) => {
          e.stopPropagation();
          activarFilaYDrogueria(
            tr,
            tdProducto,
            prod,
            droguerias,
            celdasPorDrogueria,
            drog.id_drogueria
          );
        });
      }

      tr.appendChild(tdDrog);
    });

    tr.addEventListener('mouseenter', () => {
      actualizarVistaPrevia(prod);
    });

    tr.addEventListener('click', () => {
      activarFilaYDrogueria(tr, tdProducto, prod, droguerias, celdasPorDrogueria, null);
    });

    tbody.appendChild(tr);
  });

  tabla.appendChild(tbody);
  cuadroResultados.innerHTML = '';
  cuadroResultados.appendChild(tabla);
}

/* =========================================================================
   Eventos globales
   ========================================================================= */

inputBusqueda.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  const termino = inputBusqueda.value.trim();

  if (!termino) {
    ultimoIdConsulta += 1;
    mostrarEstadoVacio();
    return;
  }

  debounceTimer = setTimeout(() => {
    ejecutarBusqueda(termino);
  }, 150);
});

formBusqueda.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(debounceTimer);
  ejecutarBusqueda(inputBusqueda.value);
});

btnAbrirCarrito.addEventListener('click', abrirCarrito);
btnCerrarCarrito.addEventListener('click', cerrarCarrito);
cartOverlay.addEventListener('click', cerrarCarrito);

btnVaciarCarrito.addEventListener('click', () => {
  carritoMap.clear();
  guardarCarritoEnStorage();
  actualizarVistaCarrito();
  sincronizarIndicadoresTabla();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !cartDrawer.classList.contains('hidden')) {
    cerrarCarrito();
  }
});

window.addEventListener('DOMContentLoaded', enfocarBuscador);
window.addEventListener('load', enfocarBuscador);

cargarCarritoDesdeStorage();
actualizarVistaCarrito();
cargarDrogueriasIniciales();
mostrarEstadoVacio();
enfocarBuscador();
