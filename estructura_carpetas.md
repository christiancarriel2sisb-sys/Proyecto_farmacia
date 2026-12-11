# Estructura de Carpetas y Arquitectura del Proyecto

Este documento describe la organización de **Proyecto Farmacia**, estructurado en **dos sistemas Node.js independientes** que pueden ejecutarse y desplegarse en servidores separados por seguridad, aislamiento de recursos y escalabilidad, comunicándose a través de **MariaDB**:

1. **`farmacia_scraper/`:** Motor autónomo de autenticación, scraping e ingesta hacia MariaDB (Playwright + APIs de droguerías).
2. **`farmacia_web/`:** Servidor web liviano e interfaz de búsqueda en tiempo real en modo de solo consulta (Fastify + Vanilla JS, sin Playwright).

---

## 1. Diagrama del Árbol de Directorios

```text
Proyecto_farmacia/
├── farmacia_scraper/               # SISTEMA 1: MOTOR INDEPENDIENTE DE SCRAPING E INGESTA
│   ├── data/
│   │   └── sessions/               # Sesiones persistentes por proveedor (ignorado en Git)
│   │       ├── provefarma.json
│   │       ├── mediven.json
│   │       └── drogueriatoledo.json
│   ├── scripts/                    # Ejecutores individuales por droguería
│   │   ├── run-mediven-scraper.js
│   │   └── run-drogueriatoledo-scraper.js
│   ├── src/
│   │   ├── adapters/               # 1 conector aislado por cada droguería
│   │   │   ├── provefarma.adapter.js
│   │   │   ├── mediven.adapter.js
│   │   │   └── drogueriatoledo.adapter.js
│   │   ├── config/                 # Variables de entorno y pool MariaDB del scraper
│   │   │   ├── env.js
│   │   │   └── db.js
│   │   ├── models/                 # Escritura transaccional (INSERT / UPDATE) en MariaDB
│   │   │   └── producto.model.js
│   │   ├── services/               # Servicios globales reutilizados por todos los adapters
│   │   │   ├── session.service.js  # Gestión global de Playwright y sesiones JSON
│   │   │   └── imagen.service.js   # Descarga y validación de fotografías reales (.jpg)
│   │   ├── workers/                # Orquestación por bloques y progreso limpio en consola
│   │   │   └── scraper.worker.js
│   │   └── index.js                # Punto de entrada principal del sistema scraper
│   ├── .env                        # Credenciales de BD y portales B2B (ignorado en Git)
│   └── package.json                # Dependencias exclusivas de scraping (playwright, mysql2, etc.)
│
├── farmacia_web/                   # SISTEMA 2: SERVIDOR WEB E INTERFAZ DE CONSULTA
│   ├── public/                     # Capa de presentación servida por Fastify
│   │   ├── css/
│   │   │   └── styles.css
│   │   ├── img/
│   │   │   └── medicamentos/       # Fotografías locales (.jpg) de los productos
│   │   ├── js/
│   │   │   └── main.js             # Buscador en tiempo real (fetch API + debounce)
│   │   └── index.html              # Interfaz web principal
│   ├── src/
│   │   ├── config/                 # Variables de entorno y pool MariaDB del servidor web
│   │   │   ├── env.js
│   │   │   └── db.js
│   │   ├── controllers/            # Preparada para controladores HTTP de nuevos módulos
│   │   ├── models/                 # Modelo SQL de SOLO LECTURA (buscarProductos, contarProductos)
│   │   │   └── producto.model.js
│   │   ├── routes/                 # Preparada para endpoints REST adicionales
│   │   └── app.js                  # Servidor Fastify y endpoints de búsqueda
│   ├── .env                        # Configuración exclusiva de BD y puerto web (ignorado en Git)
│   └── package.json                # Dependencias livianas (fastify, mysql2, dotenv)
│
├── docs/
│   └── flujo_capas.svg             # Diagrama vectorial de arquitectura de ambos sistemas
├── iteraciones/                    # Bitácora técnica de avances del proyecto (ignorada en Git)
├── .gitignore                      # Reglas globales de exclusión para Git / GitHub
├── estructura_carpetas.md          # Este documento de arquitectura
└── guia_archivos_y_diccionario.md  # Guía detallada de archivos, tablas SQL y diccionario de código
```

---

## 2. Flujo entre Sistemas y Capas

![Diagrama de Flujo entre Sistemas y Capas](./docs/flujo_capas.svg)

---

## 3. Detalle y Propósito de Cada Sistema

### Sistema 1: Motor de Extracción (`farmacia_scraper/`)
Diseñado para ejecutarse como proceso independiente o tarea programada en su propio servidor, sin exponer puertos HTTP y aislando completamente el consumo de CPU/RAM de Playwright y las credenciales de proveedores B2B.

| Carpeta / Archivo | ¿Para qué sirve? | Archivos actuales |
| :--- | :--- | :--- |
| **`farmacia_scraper/src/config/`** | Carga el `.env` propio del scraper y organiza las credenciales por dominio (`db`, `provefarma`, `mediven`, `drogueriatoledo`), además de inicializar el `pool` de MariaDB. | `env.js`, `db.js` |
| **`farmacia_scraper/src/services/`** | **Funciones globales compartidas por todos los scrapers:** gestión de navegadores headless con camuflaje, reutilización de sesiones JSON y descarga validada de imágenes. | `session.service.js`, `imagen.service.js` |
| **`farmacia_scraper/src/adapters/`** | **1 archivo independiente por proveedor.** Cada adapter sabe cómo autenticarse, interceptar JSONs o consultar la API privada de su droguería y normalizar los datos al formato común. | `provefarma.adapter.js`, `mediven.adapter.js`, `drogueriatoledo.adapter.js` |
| **`farmacia_scraper/src/workers/`** | Orquesta la extracción, descarga de fotos e inserción incremental en MariaDB por bloques (10 páginas o 100 productos), mostrando el progreso en vivo en una sola línea de consola. | `scraper.worker.js` |
| **`farmacia_scraper/src/models/`** | Gestiona el registro de proveedores en `droguerias` y el guardado transaccional (`INSERT` / `UPDATE` sin duplicar) en `productos`. | `producto.model.js` |
| **`farmacia_scraper/scripts/`** | Scripts directos para ejecutar el scraping de una droguería puntual (`npm run scrape:mediven`, `npm run scrape:toledo`) sin correr los demás proveedores. | `run-mediven-scraper.js`, `run-drogueriatoledo-scraper.js` |
| **`farmacia_scraper/data/sessions/`** | Almacena localmente los estados autenticados (`cookies` + `localStorage`) para evitar repetir el formulario de login mientras la sesión siga vigente. | `provefarma.json`, `mediven.json`, `drogueriatoledo.json` |

---

### Sistema 2: Servidor Web y Buscador (`farmacia_web/`)
Aplicación web rápida y liviana que no instala Playwright ni guarda credenciales de droguerías. Solo se conecta a MariaDB para consultar el catálogo consolidado y servir la interfaz al usuario.

| Carpeta / Archivo | ¿Para qué sirve? | Archivos actuales |
| :--- | :--- | :--- |
| **`farmacia_web/public/`** | Interfaz web estática servida por Fastify: barra de búsqueda en tiempo real, tabla dinámica de resultados y carpeta `img/medicamentos/` con las fotos locales. | `index.html`, `css/styles.css`, `js/main.js` |
| **`farmacia_web/src/config/`** | Carga únicamente las variables necesarias para el servidor web (`PORT` y conexión `db` a MariaDB). | `env.js`, `db.js` |
| **`farmacia_web/src/models/`** | Modelo SQL **exclusivo de lectura** (`contarProductos` y `buscarProductos` con `INNER JOIN` entre `productos` y `droguerias`). No contiene métodos de escritura. | `producto.model.js` |
| **`farmacia_web/src/app.js`** | Levanta Fastify, sirve `public/` y expone los endpoints de consulta `GET /api/buscar`, `GET /api/estado-catalogo` y `GET /api/databases`. | `app.js` |
| **`farmacia_web/src/routes/` y `controllers/`** | Carpetas listas para separar nuevos módulos web del negocio (comparador, pedidos, facturación). | — |

---

### Archivos Raíz del Repositorio

| Archivo / Carpeta | ¿Para qué sirve? |
| :--- | :--- |
| **`.gitignore`** | Protege el repositorio público evitando subir cualquier `node_modules/`, `.env`, `.env.*`, `*.log`, `data/` o `iteraciones` de ambos subsistemas. |
| **`docs/flujo_capas.svg`** | Imagen vectorial con el diagrama de arquitectura de ambos sistemas conectados a MariaDB. |
| **`guia_archivos_y_diccionario.md`** | Documentación completa de archivos, tablas relacionales en MariaDB y diccionario de funciones/variables de `farmacia_scraper` y `farmacia_web`. |
