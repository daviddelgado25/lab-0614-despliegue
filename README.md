# 0614 — Despliegue seguro en capas con Docker Compose

Autor: David Delgado Alonso

## 1. Descripción

Despliegue de una aplicación web en dos capas independientes con Docker Compose:

- **proxy (Nginx 1.27 Alpine):** único servicio expuesto al exterior (puertos 80 y 443). Redirige HTTP a HTTPS con un 301, termina TLS 1.2/1.3 con un certificado autofirmado con SAN, añade cabeceras de seguridad y registra los accesos en JSON.
- **app (Node.js 20 Alpine + Express):** aislada en una red interna, sin puertos publicados en el host, ejecutada con el usuario sin privilegios `node` y con `HEALTHCHECK`.

## 2. Flujo de red

```text
Cliente --HTTPS (443)--> Proxy (Nginx) --backend_net (internal)--> Backend (Node:3000)
Cliente --HTTP  (80)---> Proxy (Nginx) --301--> HTTPS
```

| Red | Función |
|---|---|
| `frontend_net` | Conecta el proxy con el exterior. |
| `backend_net` | Red interna (`internal: true`) entre Nginx y Node.js. Sin salida al exterior. |

## 3. Estructura del proyecto

```text
lab-0614-despliegue/
├── .gitattributes
├── .gitignore
├── docker-compose.yml
├── generar-certificado.sh
├── README.md
├── app/
│   ├── Dockerfile
│   ├── package.json
│   └── server.js
├── nginx/
│   ├── certs/        (.crt versionado; .key generada en local y NO versionada)
│   └── conf.d/
│       └── app.conf
└── logs/
    └── nginx/        (app_access.json.log, ignorado por Git)
```

## 4. Generación del certificado y despliegue

```bash
git clone https://github.com/daviddelgado25/lab-0614-despliegue.git
cd lab-0614-despliegue
sh generar-certificado.sh
docker compose up -d --build
docker compose ps
```

La clave privada `nginx/certs/app.daw.local.key` no está en el repositorio (está en `.gitignore`), por eso hay que generar el certificado en cada equipo. En Git Bash para Windows el script ya incluye `MSYS_NO_PATHCONV=1` para que no altere el parámetro `-subj`.

Para resolver el dominio sin tocar el fichero `hosts` se usa `curl --resolve app.daw.local:443:127.0.0.1`.

## 5. Pruebas de verificación

| ID | Prueba | Comando | Resultado esperado | Estado |
|---|---|---|---|---|
| 1 | Estado y salud | `docker compose ps` | app `Up (healthy)`; proxy `Up` con 80 y 443 | OK |
| 2 | Redirección 301 | `curl -I --resolve app.daw.local:80:127.0.0.1 http://app.daw.local/api/health` | 301 y `Location` HTTPS | OK |
| 3 | TLS y cabeceras | `curl -kIv --resolve app.daw.local:443:127.0.0.1 https://app.daw.local/api/health` | TLS 1.2/1.3, CN correcto, HTTP/2 200, HSTS, nosniff, DENY | OK |
| 4 | Proxy → app | `curl -ks --resolve app.daw.local:443:127.0.0.1 https://app.daw.local/api/info` | `https` y `x-forwarded-proto: https` | OK |
| 5 | Aislamiento y usuario | `curl -I http://127.0.0.1:3000/api/health` y `docker exec daw0614_app whoami` | Conexión rechazada y `node` | OK |
| 6 | Logs JSON | `tail -n 5 logs/nginx/app_access.json.log` | JSON con `request_time`, `upstream_addr`, `status` | OK |

### Prueba 1. Estado y salud de los contenedores

```bash
docker compose ps
```

NAME            IMAGE                     COMMAND                  SERVICE   CREATED         STATUS                   PORTS
daw0614_app     lab-0614-despliegue-app   "docker-entrypoint.s…"   app       2 minutes ago   Up 2 minutes (healthy)   3000/tcp
daw0614_proxy   nginx:1.27-alpine         "/docker-entrypoint.…"   proxy     2 minutes ago   Up 2 minutes             0.0.0.0:80->80/tcp, [::]:80->80/tcp, 0.0.0.0:443->443/tcp, [::]:443->443/tcp

**Interpretación:** `daw0614_app` figura como `healthy`, lo que significa que el `HEALTHCHECK` del Dockerfile consulta `/api/health` con éxito. Su puerto `3000/tcp` aparece sin flecha hacia el host: solo está expuesto dentro de la red de Docker, no publicado. El proxy es el único que mapea los puertos 80 y 443.

### Prueba 2. Redirección HTTP a HTTPS

```bash
curl -I --resolve app.daw.local:80:127.0.0.1 http://app.daw.local/api/health
```

  % Total    % Received % Xferd  Average Speed  Time    Time    Time   Current
                                 Dload  Upload  Total   Spent   Left   Speed

  0      0   0      0   0      0      0      0                              0
  0    162   0      0   0      0      0      0                              0
  0    162   0      0   0      0      0      0                              0
  0    162   0      0   0      0      0      0                              0
HTTP/1.1 301 Moved Permanently
Server: nginx
Date: Fri, 11 Dec 2026 08:31:38 GMT
Content-Type: text/html
Content-Length: 162
Connection: keep-alive
Location: https://app.daw.local/api/health



**Interpretación:** Nginx responde `301 Moved Permanently` y la cabecera `Location` apunta a la misma ruta por HTTPS. El `Server: nginx` no muestra versión porque `server_tokens off` está definido a nivel global, así que también afecta al puerto 80.

### Prueba 3. Handshake TLS, certificado y cabeceras de seguridad

```bash
curl -kIv --resolve app.daw.local:443:127.0.0.1 https://app.daw.local/api/health
```

* Added app.daw.local:443:127.0.0.1 to DNS cache
* Hostname app.daw.local was found in DNS cache
* Host app.daw.local:443 was resolved.
* IPv6: (none)
* IPv4: 127.0.0.1
*   Trying 127.0.0.1:443...
* schannel: disabled automatic use of client certificate
* ALPN: curl offers http/1.1
* ALPN: server accepted http/1.1
* Established connection to app.daw.local (127.0.0.1 port 443) from 127.0.0.1 port 62881 
  % Total    % Received % Xferd  Average Speed  Time    Time    Time   Current
                                 Dload  Upload  Total   Spent   Left   Speed

  0      0   0      0   0      0      0      0                              0* using HTTP/1.x
> HEAD /api/health HTTP/1.1

> Host: app.daw.local

> User-Agent: curl/8.21.0

> Accept: */*

> 

* Request completely sent off
* schannel: remote party requests renegotiation
* schannel: renegotiating SSL/TLS connection
* schannel: SSL/TLS connection renegotiated
* schannel: remote party requests renegotiation
* schannel: renegotiating SSL/TLS connection
* schannel: SSL/TLS connection renegotiated
< HTTP/1.1 200 OK

< Server: nginx

< Date: Fri, 11 Dec 2026 08:31:44 GMT

< Content-Type: application/json; charset=utf-8

< Content-Length: 76

< Connection: keep-alive

< ETag: W/"4c-9RIelaiFEb1UFbjFJ8OnZ34OSbA"

< Strict-Transport-Security: max-age=31536000; includeSubDomains

< X-Content-Type-Options: nosniff

< X-Frame-Options: DENY

< 


  0     76   0      0   0      0      0      0                              0
  0     76   0      0   0      0      0      0                              0
  0     76   0      0   0      0      0      0                              0
* Connection #0 to host app.daw.local:443 left intact
HTTP/1.1 200 OK
Server: nginx
Date: Fri, 11 Dec 2026 08:31:44 GMT
Content-Type: application/json; charset=utf-8
Content-Length: 76
Connection: keep-alive
ETag: W/"4c-9RIelaiFEb1UFbjFJ8OnZ34OSbA"
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
X-Frame-Options: DENY



**Interpretación:** se negocia TLS 1.2/1.3 (`ssl_protocols`) y el certificado tiene `CN=app.daw.local`. Se usa `-k` porque es autofirmado y no está en el almacén de confianza. La respuesta llega por HTTP/2 con estas cabeceras:

- `Strict-Transport-Security`: obliga al navegador a usar HTTPS.
- `X-Content-Type-Options: nosniff`: evita que el navegador adivine el tipo MIME.
- `X-Frame-Options: DENY`: impide cargar el sitio en un iframe (clickjacking).

`add_header ... always` las incluye también en respuestas de error. `proxy_hide_header` evita que `nosniff` salga duplicado cuando Express también lo envía.

### Prueba 4. Cooperación proxy → aplicación

```bash
curl -ks --resolve app.daw.local:443:127.0.0.1 https://app.daw.local/api/info
```

{"modulo":"0614 - Despliegue de Aplicaciones Web","entorno":"Laboratorio Integrador","hostname":"9d2a2a1a644f","protocolo_recibido":"https","ip_cliente_propagada":"172.22.0.1","headers":{"host":"app.daw.local","x-forwarded-for":"172.22.0.1","x-forwarded-proto":"https"}}

**Interpretación:** Express sabe que el cliente llegó por HTTPS (`protocolo_recibido: https`) aunque Nginx hable con él por HTTP. Esto funciona porque Nginx envía `X-Forwarded-Proto` y `X-Forwarded-For`, y la aplicación declara `trust proxy`. La IP propagada es la del gateway de Docker Desktop, no una IP pública, porque la petición se hace desde el propio equipo.

### Prueba 5. Aislamiento de red y usuario sin privilegios

```bash
curl -I --connect-timeout 3 http://127.0.0.1:3000/api/health
docker exec daw0614_app whoami
```

a. curl: (7) Failed to connect to 127.0.0.1:3000 after 2035 ms: Could not connect to server

b. node

**Interpretación:** la conexión directa al puerto 3000 del host falla porque `app` no tiene `ports:` y solo está en `backend_net` (`internal: true`). El proceso corre como `node`, no como `root`, lo que limita el daño si la aplicación fuera comprometida.

### Prueba 6. Registros estructurados en JSON

```bash
tail -n 5 logs/nginx/app_access.json.log
```

{"time":"2026-12-11T08:30:48+00:00","remote_addr":"172.22.0.1","request_method":"GET","request_uri":"/api/health","status":200,"body_bytes_sent":76,"request_time":0.001,"http_referrer":"","http_user_agent":"curl/8.21.0","upstream_addr":"172.23.0.2:3000","upstream_response_time":"0.001","upstream_status":"200"}
{"time":"2026-12-11T08:31:38+00:00","remote_addr":"172.22.0.1","request_method":"HEAD","request_uri":"/api/health","status":301,"body_bytes_sent":0,"request_time":0.000,"http_referrer":"","http_user_agent":"curl/8.21.0","upstream_addr":"","upstream_response_time":"","upstream_status":""}
{"time":"2026-12-11T08:31:44+00:00","remote_addr":"172.22.0.1","request_method":"HEAD","request_uri":"/api/health","status":200,"body_bytes_sent":0,"request_time":0.002,"http_referrer":"","http_user_agent":"curl/8.21.0","upstream_addr":"172.23.0.2:3000","upstream_response_time":"0.002","upstream_status":"200"}
{"time":"2026-12-11T08:31:50+00:00","remote_addr":"172.22.0.1","request_method":"GET","request_uri":"/api/info","status":200,"body_bytes_sent":270,"request_time":0.003,"http_referrer":"","http_user_agent":"curl/8.21.0","upstream_addr":"172.23.0.2:3000","upstream_response_time":"0.003","upstream_status":"200"}

**Interpretación:** cada línea es un objeto JSON válido (`log_format ... escape=json`). Incluye `request_time`, `status`, `upstream_addr` y `upstream_status`. En las redirecciones 301 `upstream_addr` sale vacío porque la petición no llega al backend. Este formato se puede ingerir directamente en Loki o ELK sin expresiones regulares. El `error_log` se mantiene separado, en `error.log`, porque tiene otro formato y otro uso (diagnóstico, no métricas).

## 6. Medidas de seguridad aplicadas

- Separación en capas: solo el proxy está expuesto.
- Red `backend_net` interna y puerto 3000 sin publicar.
- TLS 1.2/1.3, redirección 301 y HSTS.
- Cabeceras `X-Content-Type-Options` y `X-Frame-Options`, con `always`.
- `server_tokens off` (sin versión de Nginx).
- Certificados y configuración montados en solo lectura (`:ro`).
- Contenedor de la app con usuario `node`, `read_only: true`, `tmpfs` en `/tmp` y `no-new-privileges`.
- `.gitignore` protege la clave privada y los logs.

## 7. Recomendaciones para producción real

- **Certificados:** sustituir el autofirmado por uno de Let's Encrypt con certbot, con renovación automática.
- **Secretos:** gestionar claves y credenciales con Docker Secrets o HashiCorp Vault, nunca en el repositorio ni en variables en claro.
- **Logs:** enviar `app_access.json.log` a Loki (con Promtail) o a ELK para monitorización y alertas.
- **Hardening adicional:** limitar peticiones (`limit_req`), añadir `Content-Security-Policy`, fijar versiones de imágenes por digest y escanearlas en CI.
- **Resolución DNS:** usar un dominio real en lugar de `--resolve` o del fichero `hosts`.

## 8. Gestión del entorno

```bash
docker compose up -d --build   # arrancar
docker compose ps              # estado
docker compose logs -f proxy   # logs
docker compose exec proxy nginx -t   # validar configuración
docker compose down            # detener
```