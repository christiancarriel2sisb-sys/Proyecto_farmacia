# Guía de Estructura del Proyecto y Diccionario de Datos

Preparé este documento para explicar cómo dejé organizado el proyecto tras separarlo en **dos sistemas independientes** (`farmacia_scraper` y `farmacia_web`), qué función cumple cada archivo, cómo está diseñada la base de datos relacional en MariaDB y el diccionario técnico con todas las variables y funciones implementadas en ambos sistemas.

---

## Parte 1: Organización en Dos Sistemas Independientes

Por motivos de seguridad, orden e independencia de recursos (pensando en desplegarlos en dos servidores separados), dividí la solución en dos aplicaciones autónomas que comparten únicamente la base de datos MariaDB:

1. **Sistema 1 — `farmacia_scraper/` (Motor de Scraping e Ingesta):**
   Ejecuta Playwright en segundo plano (`headless: true`) y consume las APIs de cada proveedor (**Provefarma**, **Mediven** y **Droguería Toledo**). Es el único sistema que conoce las credenciales de las droguerías y que tiene lógica de escritura (`INSERT` / `UPDATE`) sobre MariaDB.
2. **Sistema 2 — `farmacia_web/` (Servidor Web y Buscador en Tiempo Real):**
   Servidor Fastify liviano sin Playwright ni credenciales de proveedores. Sirve la interfaz web (`http://localhost:3000`) y realiza únicamente consultas de lectura (`SELECT`) sobre MariaDB para responder búsquedas instantáneas por nombre o código de barra.

---

### 1. Archivos Globales en la Raíz (`a:\Proyecto_farmacia\`)

| Archivo / Carpeta | Función dentro del repositorio | Cuándo se modifica |
| :--- | :--- | :--- |
| **[`.gitignore`](file:///a:/Proyecto_farmacia/.gitignore)** | Filtro global de seguridad para Git. Excluye `node_modules/`, `.env`, `.env.*`, `*.log`, `data/` e `iteraciones` en todo el repositorio. | Si se agregan nuevas carpetas temporales o archivos privados. |
| **[`estructura_carpetas.md`](file:///a:/Proyecto_farmacia/estructura_carpetas.md)** y **[`docs/flujo_capas.svg`](file:///a:/Proyecto_farmacia/docs/flujo_capas.svg)** | Documentación arquitectónica y diagrama vectorial de cómo interactúan `farmacia_scraper`, `farmacia_web` y MariaDB. | Si cambia la arquitectura de carpetas o se añade un tercer subsistema. |
| **[`guia_archivos_y_diccionario.md`](file:///a:/Proyecto_farmacia/guia_archivos_y_diccionario.md)** | Este documento: guía completa de archivos, tablas SQL y diccionario de código de ambos sistemas. | Al incorporar nuevos proveedores, tablas o módulos. |
| **`iteraciones/`** | Carpeta local (ignorada en Git) donde llevo la bitácora histórica de cada etapa de desarrollo. | Al cerrar cada nueva iteración del proyecto. |

---

### 2. Archivos del Sistema 1: `farmacia_scraper/`

|Ruta en `farmacia_scraper/` | Función dentro del sistema | Propósito técnico |
| :--- | :--- | :--- |
| **[`.env`](file:///a:/Proyecto_farmacia/farmacia_scraper/.env)** | Credenciales privadas de MariaDB y de los portales B2B (`PROVEFARMA_*`, `MEDIVEN_*`, `DROGUERIATOLEDO_*`). | Configuración aislada del servidor de scraping. |
| **[`package.json`](file:///a:/Proyecto_farmacia/farmacia_scraper/package.json)** | Define dependencias de extracción (`playwright`, `mysql2`, `dotenv`, `axios`, `node-cron`) y scripts (`npm start`, `npm run scrape:mediven`, `npm run scrape:toledo`). | Ejecutar el motor completo o un proveedor individual. |
| **[`src/config/env.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/config/env.js)** | Ordena y exporta las variables de entorno agrupadas en los objetos `server`, `db`, `provefarma`, `mediven` y `drogueriatoledo`. | Evitar el uso disperso de `process.env` en el código. |
| **[`src/config/db.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/config/db.js)** | Crea y exporta el `pool` de conexiones a MariaDB usando el objeto `db` de `env.js`. | Conexión compartida para transacciones de guardado. |
| **[`src/services/session.service.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/services/session.service.js)** | **Servicio global de sesiones Playwright.** Lanza Chromium con camuflaje anti-bots y `--disable-quic`, guarda sesiones en `data/sessions/<proveedor>.json` y reutiliza el contexto si sigue vigente. | Reutilizado por Provefarma, Mediven, Droguería Toledo y futuros proveedores. |
| **[`src/services/imagen.service.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/services/imagen.service.js)** | **Servicio global de descarga de imágenes.** Valida que las respuestas sean fotos reales (no SVG/HTML) y las guarda como `.jpg` evitando descargas duplicadas entre proveedores. | Compartido por todos los proveedores que disponen de imágenes. |
| **[`src/adapters/provefarma.adapter.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/adapters/provefarma.adapter.js)** | Conector de **Provefarma** (Salesforce LWR): login, conteo de páginas, extracción por bloques interceptando JSONs internos y resolución de imágenes CMS (`/sfsites/c`). | Extracción aislada de Provefarma. |
| **[`src/adapters/mediven.adapter.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/adapters/mediven.adapter.js)** | Conector de **Mediven** (SPA Syncfusion / ASP.NET): login seleccionando perfil `"Cliente"`, intercepción del JSON único `/api/Orders/GetOrderInventory` (~12.396 productos) tomando `Precio` base sin descuento. | Extracción aislada de Mediven. |
| **[`src/adapters/drogueriatoledo.adapter.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/adapters/drogueriatoledo.adapter.js)** | Conector de **Droguería Toledo**: login, extracción del token JWT `auth_token` y paginación concurrente vía `POST /api/ecommerce/productos/grilla` (50 productos por página). | Extracción aislada de Droguería Toledo. |
| **[`src/models/producto.model.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/models/producto.model.js)** | Modelo SQL de ingesta: registra automáticamente la droguería en `droguerias` y hace `INSERT` o `UPDATE` por bloques transaccionales en `productos`. | Persistencia relacional sin duplicar medicamentos. |
| **[`src/workers/scraper.worker.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/workers/scraper.worker.js)** | Orquestador de los 3 proveedores (`ejecutarScrapingProvefarma`, `ejecutarScrapingMediven`, `ejecutarScrapingDrogueriaToledo`) con guardado por bloques y línea única de progreso en consola. | Ejecución ordenada con estimación de tiempo restante (`ETA`). |
| **[`src/index.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/index.js)** y **[`scripts/`](file:///a:/Proyecto_farmacia/farmacia_scraper/scripts/run-mediven-scraper.js)** | Puntos de ejecución por consola que verifican/usan el pool de MariaDB y lo cierran limpiamente (`pool.end()`) al finalizar. | Ejecución manual o mediante tareas programadas (cron). |

---

### 3. Archivos del Sistema 2: `farmacia_web/`

| Ruta en `farmacia_web/` | Función dentro del sistema | Propósito técnico |
| :--- | :--- | :--- |
| **[`.env`](file:///a:/Proyecto_farmacia/farmacia_web/.env)** | Contiene únicamente `PORT` y las credenciales `DB_*` hacia MariaDB (sin credenciales de droguerías). | Aislamiento de seguridad en el servidor web. |
| **[`package.json`](file:///a:/Proyecto_farmacia/farmacia_web/package.json)** | Dependencias livianas (`fastify`, `@fastify/cors`, `@fastify/static`, `mysql2`, `dotenv`) y script `npm run dev`. | Levantar el servidor web con bajo consumo de recursos. |
| **[`src/config/env.js`](file:///a:/Proyecto_farmacia/farmacia_web/src/config/env.js)** y **[`src/config/db.js`](file:///a:/Proyecto_farmacia/farmacia_web/src/config/db.js)** | Exportan `server`, `db`, `dbConfig` y el `pool` de conexiones hacia MariaDB. | Configuración de base de datos del backend web. |
| **[`src/models/producto.model.js`](file:///a:/Proyecto_farmacia/farmacia_web/src/models/producto.model.js)** | Modelo SQL **de solo lectura**: expone únicamente `contarProductos()` y `buscarProductos(query, limite)`. | Garantizar que la capa web solo consulte datos. |
| **[`src/app.js`](file:///a:/Proyecto_farmacia/farmacia_web/src/app.js)** | Servidor Fastify que entrega la carpeta `public/` y expone `GET /api/databases`, `GET /api/estado-catalogo` y `GET /api/buscar`. | API REST para el buscador en tiempo real. |
| **[`public/index.html`](file:///a:/Proyecto_farmacia/farmacia_web/public/index.html)**, **[`css/styles.css`](file:///a:/Proyecto_farmacia/farmacia_web/public/css/styles.css)** y **[`js/main.js`](file:///a:/Proyecto_farmacia/farmacia_web/public/js/main.js)** | Interfaz de usuario con barra de búsqueda en tiempo real (`debounce` de `150 ms`) y tabla inferior de resultados inicialmente vacía. | Consulta rápida por nombre del producto o código de barra. |
| **`public/img/medicamentos/`** | Repositorio estático de fotografías `.jpg` servidas en `/img/medicamentos/<archivo>.jpg`. | Visualización de miniaturas en la tabla de resultados. |

---

## Parte 2: Diccionario de Base de Datos Relacional (MariaDB)

Base de datos compartida por ambos sistemas: **`farmacia_local`** (`utf8mb4_unicode_ci`), con relación **1 a muchos (`1:N`)** entre `droguerias` y `productos`.

### 1. Tabla `droguerias` (Tabla Padre)

| Columna | Tipo SQL | Restricciones | Descripción |
| :--- | :--- | :--- | :--- |
| `id_drogueria` | `INT` | `PRIMARY KEY`, `AUTO_INCREMENT` | Identificador único del proveedor (ej. `1` = `Provefarma`, `2` = `Mediven`, `3` = `Drogueria Toledo`). |
| `nombre` | `VARCHAR(100)` | `NOT NULL`, `UNIQUE` | Nombre único de la droguería registrado automáticamente por el scraper. |

### 2. Tabla `productos` (Tabla Hija)

| Columna | Tipo SQL | Restricciones / Índices | Descripción |
| :--- | :--- | :--- | :--- |
| `id_producto` | `INT` | `PRIMARY KEY`, `AUTO_INCREMENT` | Identificador interno único de cada fila de producto. |
| `id_drogueria` | `INT` | `NOT NULL`, `FOREIGN KEY -> droguerias(id_drogueria)` (`ON DELETE CASCADE`) | Indica a qué droguería pertenece ese registro y precio. |
| `nombre` | `VARCHAR(255)` | `NOT NULL`, `INDEX idx_nombre` | Nombre descriptivo del medicamento. |
| `codigo_barra` | `VARCHAR(150)` | `NULL`, `INDEX idx_codigo_barra` | Código(s) de barra EAN del producto (o `NULL` si el proveedor no lo informa). |
| `fecha_vencimiento` | `DATE` | `NULL` | Fecha de vencimiento del lote en formato `YYYY-MM-DD`. |
| `precio` | `DECIMAL(10,2)` | `NULL` | Precio registrado en pesos chilenos según la regla de negocio de cada proveedor. |
| `imagen_local` | `VARCHAR(255)` | `NULL` | Ruta relativa de la imagen (`/img/medicamentos/<ean>.jpg`) o `NULL` si no tiene foto. |
| `actualizado_en` | `TIMESTAMP` | `DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | Marca de tiempo automática de la última carga o actualización. |

---

## Parte 3: Diccionario de Variables y Funciones por Sistema

### A. Sistema `farmacia_scraper/`

#### 1. Configuración ([`src/config/env.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/config/env.js) y [`src/config/db.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/config/db.js))

| Nombre | Tipo | Descripción y función |
| :--- | :--- | :--- |
| `server` | `Object` | `{ port }`: puerto general configurado en `.env`. |
| `db` | `Object` | `{ host, port, user, password, database }`: parámetros de conexión a MariaDB. |
| `provefarma` | `Object` | `{ url, user, pass }`: credenciales del portal Provefarma. |
| `mediven` | `Object` | `{ url, user, pass }`: credenciales del portal Mediven. |
| `drogueriatoledo` | `Object` | `{ url, user, pass }`: credenciales del portal Droguería Toledo. |
| `dbConfig` / `pool` | `Object` / `Pool` | Configuración e instancia del pool `mysql2/promise` hacia MariaDB. |

#### 2. Servicios Globales ([`session.service.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/services/session.service.js) e [`imagen.service.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/services/imagen.service.js))

| Nombre de Constante / Función | Archivo | Descripción y función |
| :--- | :--- | :--- |
| `BROWSER_ARGS` | `session.service.js` | `['--disable-blink-features=AutomationControlled', '--disable-quic']` para camuflaje anti-bots y estabilidad HTTP/2. |
| `CONTEXT_OPTIONS` | `session.service.js` | Configuración regional de Chile (`es-CL`, `America/Santiago`) y User-Agent de Chrome en Windows. |
| `obtenerRutaSesion(proveedor)` | `session.service.js` | Devuelve la ruta `farmacia_scraper/data/sessions/<proveedor>.json`. |
| `crearNavegadorBase({ headless, storageState })` | `session.service.js` | Inicia Chromium (`headless: true` por defecto), oculta `navigator.webdriver` y carga `storageState` si existe. |
| `guardarSesionContexto(context, proveedor)` | `session.service.js` | Exporta cookies + `localStorage` en el JSON del proveedor indicado. |
| `eliminarSesionGuardada(proveedor)` | `session.service.js` | Borra el JSON de sesión cuando un portal indica que el token expiró. |
| `sesionEsValida(proveedor, opciones)` | `session.service.js` | Verifica vigencia por tiempo (`90 min`), por cookie requerida (ej. `'sid'`, `'IsLogged'`, `'auth_token'`) o por clave en `localStorage`. |
| `obtenerContextoAutenticado(opciones)` | `session.service.js` | Función global que reutiliza la sesión guardada o dispara `fnIniciarSesion` automáticamente si caducó. |
| `IMG_MEDICAMENTOS_DIR` | `imagen.service.js` | Ruta hacia `farmacia_web/public/img/medicamentos/` donde se depositan las fotos `.jpg`. |
| `esArchivoNoRaster(buffer)` | `imagen.service.js` | Filtra respuestas XML, SVG o HTML para asegurar que solo se guarden fotografías reales. |
| `descargarImagenProducto(context, imagenUrl, nombreArchivo)` | `imagen.service.js` | Descarga la imagen `.jpg` si aún no está en disco y devuelve `/img/medicamentos/<nombre>.jpg`. |

#### 3. Adapters de Droguerías (`src/adapters/`)

| Archivo | Funciones principales exportadas | Detalle técnico de extracción |
| :--- | :--- | :--- |
| **[`provefarma.adapter.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/adapters/provefarma.adapter.js)** | `iniciarSesionProvefarma`, `obtenerContextoProvefarma`, `contarPaginasProvefarma`, `extraerBloqueProvefarma`, `normalizarProductoProvefarma` | Valida cookie `'sid'`, intercepta `/products?ids=` y `/pricing/products` de Salesforce LWR y resuelve imágenes CMS bajo `/sfsites/c`. |
| **[`mediven.adapter.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/adapters/mediven.adapter.js)** | `iniciarSesionMediven`, `obtenerContextoMediven`, `extraerCatalogoMediven`, `normalizarProductoMediven` | Selecciona perfil `"Cliente"`, valida cookie `'IsLogged'`, intercepta `/api/Orders/GetOrderInventory` (`text/plain`) y extrae `Descripcion`, `Barcode`, `Precio` (sin descuento) y `Fecha_Vencimiento`. |
| **[`drogueriatoledo.adapter.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/adapters/drogueriatoledo.adapter.js)** | `iniciarSesionDrogueriaToledo`, `obtenerContextoDrogueriaToledo`, `extraerCatalogoDrogueriaToledo`, `normalizarProductoDrogueriaToledo` | Extrae JWT `'auth_token'` y pagina con concurrencia `4` sobre `POST /api/ecommerce/productos/grilla`, normalizando `nombre`, `codbarra`, `precio_final`, `vence_lote` e `imagen`. |

#### 4. Modelo SQL y Worker ([`producto.model.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/models/producto.model.js) y [`scraper.worker.js`](file:///a:/Proyecto_farmacia/farmacia_scraper/src/workers/scraper.worker.js))

| Nombre | Archivo | Descripción y función |
| :--- | :--- | :--- |
| `obtenerOCrearDrogueria(nombre, dbConn)` | `producto.model.js` | Obtiene el `id_drogueria` existente o inserta el nuevo proveedor en `droguerias`. |
| `guardarProductos(productos, nombreDrogueria)` | `producto.model.js` | Guarda un bloque dentro de una transacción SQL comparando por `id_drogueria + codigo_barra` (o `nombre` si no tiene EAN) para hacer `UPDATE` o `INSERT` sin duplicar. |
| `contarProductos()` / `buscarProductos()` | `producto.model.js` | Conteo total y consulta de verificación en MariaDB. |
| `dibujarLineaConsola(texto, saltoFinal)` | `scraper.worker.js` | Actualiza el progreso en vivo sobre una única línea de terminal ajustada a `process.stdout.columns - 1`. |
| `ejecutarScrapingProvefarma(...)` | `scraper.worker.js` | Fase 1 de conteo de páginas + Fase 2 en bloques de `10` páginas con descarga de fotos e inserción en MariaDB. |
| `ejecutarScrapingMediven(...)` | `scraper.worker.js` | Descarga el JSON completo de Mediven e inserta en MariaDB en bloques de `100` productos bajo `'Mediven'`. |
| `ejecutarScrapingDrogueriaToledo(...)` | `scraper.worker.js` | Consulta la API paginada de Toledo, descarga imágenes con concurrencia `8` e inserta en bloques de `100` bajo `'Drogueria Toledo'`. |

---

### B. Sistema `farmacia_web/`

#### 1. Backend Web ([`src/config/env.js`](file:///a:/Proyecto_farmacia/farmacia_web/src/config/env.js), [`src/config/db.js`](file:///a:/Proyecto_farmacia/farmacia_web/src/config/db.js), [`src/models/producto.model.js`](file:///a:/Proyecto_farmacia/farmacia_web/src/models/producto.model.js) y [`src/app.js`](file:///a:/Proyecto_farmacia/farmacia_web/src/app.js))

| Nombre / Endpoint | Archivo | Descripción y función |
| :--- | :--- | :--- |
| `server` y `db` | `env.js` | Configuración exclusiva del puerto web (`PORT`) y conexión a MariaDB (`db`). |
| `pool` y `dbConfig` | `db.js` | Pool de conexiones `mysql2/promise` hacia MariaDB. |
| `contarProductos()` | `producto.model.js` | Consulta `SELECT COUNT(*) AS total FROM productos`. |
| `buscarProductos(query, limite)` | `producto.model.js` | Consulta de solo lectura (`INNER JOIN` entre `productos` y `droguerias`) filtrando por `nombre` o `codigo_barra` (hasta `200` resultados). |
| `GET /api/databases` | `app.js` | Endpoint de verificación de conexión con el servidor MariaDB. |
| `GET /api/estado-catalogo` | `app.js` | Devuelve la disponibilidad de la base de datos y el total actual de medicamentos (`contarProductos()`). |
| `GET /api/buscar?q=...` | `app.js` | Devuelve `resultados: []` si `q` está vacío, o las coincidencias encontradas en MariaDB. |
| `start()` | `app.js` | Levanta Fastify en `server.port` e imprime en consola el total de productos disponibles en el catálogo. |

#### 2. Frontend Web ([`public/index.html`](file:///a:/Proyecto_farmacia/farmacia_web/public/index.html) y [`public/js/main.js`](file:///a:/Proyecto_farmacia/farmacia_web/public/js/main.js))

| Variable / Función en JS | ID en `index.html` | Descripción y función |
| :--- | :--- | :--- |
| `estadoConexion` / `infoServidor` | `#estado-conexion` / `#info-servidor` | Indicadores superiores con el estado de conexión y total de medicamentos disponibles en MariaDB. |
| `formBusqueda` / `inputBusqueda` / `btnLimpiar` | `#form-busqueda` / `#input-busqueda` / `#btn-limpiar` | Controles de la barra de búsqueda en tiempo real. |
| `contadorResultados` / `cuadroResultados` | `#contador-resultados` / `#cuadro-resultados` | Contador y contenedor inferior donde se dibuja dinámicamente la tabla de resultados. |
| `verificarEstadoCatalogo()` | — | Consulta `/api/estado-catalogo` al abrir la página para mostrar el total disponible en MariaDB. |
| `mostrarEstadoVacio()` | — | Mantiene limpio el cuadro inferior cuando no hay texto en el buscador. |
| `ejecutarBusqueda(termino)` | — | Consulta `/api/buscar?q=...` (con debounce de `150 ms` mientras el usuario escribe). |
| `renderizarTablaProductos(productos)` | — | Construye la tabla HTML con miniatura (`imagen_local` o `S/I`), `nombre`, `codigo_barra`, `precio` en CLP y `fecha_vencimiento`. |
