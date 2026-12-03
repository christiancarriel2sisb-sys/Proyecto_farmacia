// Referencias a los elementos del HTML (DOM)
const estadoConexion = document.getElementById('estado-conexion');
const infoServidor = document.getElementById('info-servidor');
const formBusqueda = document.getElementById('form-busqueda');
const inputBusqueda = document.getElementById('input-busqueda');
const btnLimpiar = document.getElementById('btn-limpiar');
const contadorResultados = document.getElementById('contador-resultados');
const cuadroResultados = document.getElementById('cuadro-resultados');

let debounceTimer = null;

// 1. Verificar estado del catálogo en memoria RAM (y hacer polling mientras carga)
async function verificarEstadoCatalogo() {
  try {
    const response = await fetch('/api/estado-catalogo');
    const data = await response.json();

    if (data.error) {
      estadoConexion.className = 'badge error';
      estadoConexion.textContent = 'Error en scraper';
      infoServidor.textContent = data.error;
      return;
    }

    if (data.cargando) {
      estadoConexion.className = 'badge';
      estadoConexion.textContent = 'Cargando catálogo...';
      infoServidor.textContent = `Extrayendo medicamentos (${data.total} en memoria)`;
      setTimeout(verificarEstadoCatalogo, 3000);
      return;
    }

    estadoConexion.className = 'badge exito';
    estadoConexion.textContent = `Catálogo listo (${data.total})`;
    infoServidor.textContent = 'Búsqueda en tiempo real activa';
  } catch {
    estadoConexion.className = 'badge error';
    estadoConexion.textContent = 'Servidor desconectado';
    infoServidor.textContent = '';
  }
}

// Restaura el cuadro vacío cuando no hay texto en la barra de búsqueda
function mostrarEstadoVacio() {
  contadorResultados.textContent = 'Sin consulta activa';
  cuadroResultados.innerHTML =
    '<div class="empty-state">Ingresa un término en la barra de búsqueda y presiona <strong>Buscar</strong> para visualizar los datos.</div>';
}

// 2. Ejecuta la búsqueda contra /api/buscar?q=...
async function ejecutarBusqueda(termino) {
  const limpio = String(termino || '').trim();
  if (!limpio) {
    mostrarEstadoVacio();
    return;
  }

  try {
    const url = `/api/buscar?q=${encodeURIComponent(limpio)}`;
    const response = await fetch(url);
    const data = await response.json();

    // Evitar sobrescribir si el usuario ya borró el input mientras llegaba la respuesta
    if (inputBusqueda.value.trim() === '') {
      mostrarEstadoVacio();
      return;
    }

    if (!data.ok) {
      contadorResultados.textContent = 'Error en consulta';
      cuadroResultados.innerHTML = `<div class="empty-state error-text">Error al consultar: ${data.error || data.mensaje}</div>`;
      return;
    }

    renderizarTablaProductos(data.resultados || []);
  } catch (err) {
    contadorResultados.textContent = 'Error';
    cuadroResultados.innerHTML = `<div class="empty-state error-text">No se pudo conectar con el servidor: ${err.message}</div>`;
  }
}

function formatearPrecio(precio) {
  if (precio === null || precio === undefined || Number.isNaN(Number(precio))) {
    return '-';
  }
  return `$${Number(precio).toLocaleString('es-CL')}`;
}

// 3. Dibuja la tabla de medicamentos en el cuadro inferior
function renderizarTablaProductos(productos) {
  if (!productos || productos.length === 0) {
    contadorResultados.textContent = '0 resultados';
    cuadroResultados.innerHTML =
      '<div class="empty-state">No se encontraron medicamentos con ese nombre o código de barra.</div>';
    return;
  }

  contadorResultados.textContent = `${productos.length} medicamento(s) encontrado(s)`;

  const tabla = document.createElement('table');
  tabla.className = 'results-table';

  const thead = document.createElement('thead');
  thead.innerHTML = `
    <tr>
      <th>Imagen</th>
      <th>Nombre</th>
      <th>Código de Barra</th>
      <th>Precio</th>
      <th>Vencimiento</th>
    </tr>
  `;
  tabla.appendChild(thead);

  const tbody = document.createElement('tbody');
  productos.forEach((prod) => {
    const tr = document.createElement('tr');

    // Imagen
    const tdImg = document.createElement('td');
    if (prod.imagen_local) {
      const img = document.createElement('img');
      img.src = prod.imagen_local;
      img.alt = prod.nombre || 'Medicamento';
      img.className = 'thumb-producto';
      tdImg.appendChild(img);
    } else {
      const span = document.createElement('span');
      span.className = 'sin-imagen';
      span.textContent = 'S/I';
      tdImg.appendChild(span);
    }
    tr.appendChild(tdImg);

    // Nombre
    const tdNombre = document.createElement('td');
    tdNombre.textContent = prod.nombre || '-';
    tr.appendChild(tdNombre);

    // Códigos de barra
    const tdEan = document.createElement('td');
    tdEan.textContent =
      Array.isArray(prod.codigos_barra) && prod.codigos_barra.length > 0
        ? prod.codigos_barra.join(', ')
        : '-';
    tr.appendChild(tdEan);

    // Precio
    const tdPrecio = document.createElement('td');
    tdPrecio.textContent = formatearPrecio(prod.precio);
    tr.appendChild(tdPrecio);

    // Fecha de vencimiento
    const tdVenc = document.createElement('td');
    tdVenc.textContent = prod.fecha_vencimiento || '-';
    tr.appendChild(tdVenc);

    tbody.appendChild(tr);
  });

  tabla.appendChild(tbody);
  cuadroResultados.innerHTML = '';
  cuadroResultados.appendChild(tabla);
}

// Búsqueda en tiempo real mientras escribe el usuario
inputBusqueda.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  const termino = inputBusqueda.value.trim();

  if (!termino) {
    mostrarEstadoVacio();
    return;
  }

  debounceTimer = setTimeout(() => {
    ejecutarBusqueda(termino);
  }, 150);
});

// Soporte para enviar con Enter o clic en "Buscar"
formBusqueda.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(debounceTimer);
  ejecutarBusqueda(inputBusqueda.value);
});

// Botón "Limpiar"
btnLimpiar.addEventListener('click', () => {
  clearTimeout(debounceTimer);
  inputBusqueda.value = '';
  mostrarEstadoVacio();
  inputBusqueda.focus();
});

// Inicialización: cuadro vacío y verificación del catálogo
mostrarEstadoVacio();
verificarEstadoCatalogo();
