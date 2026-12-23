# Apache & nginx

Siga sus servidores web **Apache httpd** y **nginx** en Gladys, mediante sus páginas de estado oficiales:
`mod_status` para Apache, `stub_status` para nginx (el nginx libre, no nginx Plus). Para cada servidor: en línea
o no, conexiones activas, peticiones por segundo, y para Apache los workers ocupados y libres, el tráfico, el
tiempo de actividad y la carga de la máquina. Alertas en escenas cuando un servidor deja de responder o cuando
sus peticiones se disparan, un widget de panel y una acción de escena que pone las cifras en un mensaje.

La integración solo lee: no cambia nada en sus servidores. Los lee en su red local, nada pasa por Internet.

Probada con Apache httpd 2.4 y nginx 1.31 reales (imágenes Docker oficiales), todavía no en una instalación
real de Gladys: sus comentarios son bienvenidos en
[GitHub](https://github.com/guim31/gladys-apache-nginx/issues).

## Lo que necesita

- Gladys Assistant 5.1 o posterior.
- Hasta tres servidores Apache httpd 2.4 o nginx que Gladys pueda alcanzar en la red.
- Su página de estado activada y abierta a la dirección de Gladys (ver abajo).

## Primeros pasos

### 1. Activar la página de estado

**Apache httpd** (`mod_status`, cargado por defecto en la mayoría de los sistemas):

```apache
<Location "/server-status">
    SetHandler server-status
    Require ip 192.168.1.0/24
</Location>
```

En Debian y Ubuntu, `a2enmod status` lo activa, y `/etc/apache2/mods-enabled/status.conf` contiene este bloque
con `Require local`: añada la dirección de Gladys. Mantenga `ExtendedStatus On` (el valor por defecto desde
Apache 2.3.6): sin él, las peticiones por segundo y el tráfico no están disponibles.

**nginx** (`stub_status`, incluido en los paquetes oficiales; `nginx -V` muestra
`--with-http_stub_status_module`):

```nginx
location = /nginx_status {
    stub_status;
    allow 192.168.1.0/24;
    deny all;
}
```

Una autenticación básica (`AuthType Basic` para Apache, `auth_basic` para nginx) también funciona: indique el
usuario y la contraseña en la configuración.

### 2. Configurar la integración

Para cada servidor (hasta tres):

- **Dirección**: el host solo (`192.168.1.2`, `web.lan:8080`), y la integración prueba `/server-status`,
  `/nginx_status`, `/stub_status` y `/basic_status`; o la URL de la página de estado, como en su navegador
  (`http://192.168.1.2/server-status`). Use `https://` para HTTPS.
- **Servidor**: «Reconocer» por defecto, o Apache httpd o nginx.
- **Usuario** y **Contraseña**: solo para una página de estado protegida por una autenticación básica.
- **Nombre**: el nombre del dispositivo, en el widget y los mensajes. Vacío: el tipo y el host.

Opciones: el **Intervalo de actualización** (30 segundos por defecto), **Aceptar certificados autofirmados**
(solo para sus propios servidores en HTTPS) y el **Idioma de los nombres** de las funciones.

El botón **Probar la conexión** lee todos los servidores a la vez y dice lo que ha encontrado, o lo que falla.

### 3. Añadir los dispositivos

Abra la pestaña **Descubrir** de la integración: cada servidor que ha respondido una vez aparece propuesto.
Añada los que quiera seguir.

## Los dispositivos

Un dispositivo por servidor. Para todos:

- **En línea**: 1 cuando la página de estado responde, 0 tras dos lecturas fallidas seguidas.
- **Conexiones activas**: las conexiones abiertas en el servidor, sin la de la integración. Apache:
  `ConnsTotal` (MPM event y worker), o los workers ocupados (prefork).
- **Peticiones por segundo**: calculadas entre dos lecturas, sin las lecturas de la integración.

Solo Apache httpd:

- **Workers ocupados** y **Workers libres**: tal como los da Apache (el worker que responde a la lectura cuenta
  como ocupado).
- **Tráfico**: kilobytes por segundo enviados, entre dos lecturas.
- **Tiempo de actividad**: en días, desde el último arranque o reinicio de Apache.
- **Carga (1 min)**, **Carga (5 min)**, **Carga (15 min)**: la carga media de la máquina (Apache 2.4.35 o
  posterior).

Los ritmos aparecen a partir de la segunda lectura. Tras un reinicio del servidor, faltan durante una lectura.

## Panel

El widget **Servidores web** muestra las peticiones por segundo y las conexiones de los servidores en línea, y
después una fila por servidor, primero los que no responden, con el motivo. Sus ajustes: los servidores que se
muestran (todos por defecto) y dos casillas para ocultar los totales y el botón **Actualizar**.

## Escenas

### Disparadores

- **Un servidor web no es accesible**: su página de estado ya no responde, dos lecturas seguidas. Información:
  el nombre del servidor y el motivo.
- **Un servidor web responde de nuevo**: con la duración de la caída, en minutos.
- **Pico de peticiones**: las peticiones por segundo de un servidor alcanzan el nivel elegido (10, 50, 100,
  500, 1.000 o 5.000). Se avisa de nuevo cuando el ritmo ha bajado un 20 % por debajo del nivel. Información:
  el nombre, el ritmo, el nivel.

Cada disparador puede limitarse a algunos servidores (vacío: todos, añadidos a Gladys o no).

### Acciones

- **Estado de un servidor web**: lee un servidor para las siguientes acciones: en línea o no, el tipo de
  servidor, las conexiones, las peticiones por segundo, los workers ocupados (Apache) y una frase lista como
  `Blog: nginx, en línea, 12,5 pet./s, 3 conexión(es).` Un servidor que no responde es una respuesta, no un
  fallo: la frase dice por qué.

### Ideas de escenas

- Un mensaje en Telegram cuando el servidor de su blog deja de responder, y cuando responde de nuevo.
- Un pico de peticiones por la noche en un servidor de casa: una notificación, quizá un robot o un ataque.
- Cada mañana, el estado de sus servidores en un mensaje.

## Solución de problemas

- **No se encuentra la página de estado (404)**: la página de estado no está activada en esa ruta. Indique su URL
  completa.
- **Acceso denegado (403)**: la página de estado rechaza la dirección de Gladys. Añádala a `Require ip` (Apache)
  o `allow` (nginx).
- **Usuario o contraseña rechazados o ausentes**: la página pide una autenticación básica; compruebe el usuario
  y la contraseña.
- **Esta página no es una página de estado de Apache o nginx**: la dirección lleva a otra página, como la
  portada del sitio. Indique la URL de la página de estado.
- **Certificado rechazado**: un certificado autofirmado; marque «Aceptar certificados autofirmados».
- **Sin peticiones por segundo en Apache**: `ExtendedStatus Off` en la configuración de Apache.

## Límites

- Hasta tres servidores. nginx Plus (su API) y los otros servidores web (Caddy, Traefik, lighttpd…) no se leen.
- Las peticiones por segundo son una media sobre el intervalo de actualización: una ráfaga breve entre dos
  lecturas queda suavizada.
- Las cifras de Apache son las del servidor entero, todos los hosts virtuales juntos.
- La integración envía una petición por servidor en cada lectura: aparece en los registros del servidor.
