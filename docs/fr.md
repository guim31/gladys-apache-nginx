# Apache & nginx

Suivez vos serveurs web **Apache httpd** et **nginx** dans Gladys, par leurs pages de statut officielles :
`mod_status` pour Apache, `stub_status` pour nginx (le nginx libre, pas nginx Plus). Pour chaque serveur : en
ligne ou non, connexions actives, requêtes par seconde, et pour Apache les workers occupés et libres, le trafic,
le temps de fonctionnement et la charge de la machine. Des alertes en scène quand un serveur ne répond plus ou
quand ses requêtes s'envolent, un widget de tableau de bord, et une action de scène qui met les chiffres dans un
message.

L'intégration ne fait que lire : elle ne modifie rien sur vos serveurs. Elle les lit sur votre réseau local,
rien ne passe par Internet.

Testée contre de vrais Apache httpd 2.4 et nginx 1.31 (images Docker officielles), pas encore dans une vraie
installation de Gladys : vos retours sont les bienvenus sur
[GitHub](https://github.com/guim31/gladys-apache-nginx/issues).

## Ce qu'il vous faut

- Gladys Assistant 5.1 ou plus récent.
- Jusqu'à trois serveurs Apache httpd 2.4 ou nginx que Gladys peut joindre sur le réseau.
- Leur page de statut activée et ouverte à l'adresse de Gladys (voir ci-dessous).

## Mise en route

### 1. Activer la page de statut

**Apache httpd** (`mod_status`, chargé par défaut sur la plupart des systèmes) :

```apache
<Location "/server-status">
    SetHandler server-status
    Require ip 192.168.1.0/24
</Location>
```

Sur Debian et Ubuntu, `a2enmod status` l'active, et `/etc/apache2/mods-enabled/status.conf` contient ce bloc
avec `Require local` : ajoutez-y l'adresse de Gladys. Gardez `ExtendedStatus On` (le défaut depuis Apache
2.3.6) : sans lui, les requêtes par seconde et le trafic ne sont pas disponibles.

**nginx** (`stub_status`, compris dans les paquets officiels ; `nginx -V` affiche
`--with-http_stub_status_module`) :

```nginx
location = /nginx_status {
    stub_status;
    allow 192.168.1.0/24;
    deny all;
}
```

Une authentification basique (`AuthType Basic` pour Apache, `auth_basic` pour nginx) fonctionne aussi :
renseignez l'utilisateur et le mot de passe dans la configuration.

### 2. Configurer l'intégration

Pour chaque serveur (trois au plus) :

- **Adresse** : l'hôte seul (`192.168.1.2`, `web.lan:8080`), et l'intégration essaie `/server-status`,
  `/nginx_status`, `/stub_status` et `/basic_status` ; ou l'URL de la page de statut, comme dans votre
  navigateur (`http://192.168.1.2/server-status`). Utilisez `https://` pour le HTTPS.
- **Serveur** : « Reconnaître » par défaut, ou Apache httpd ou nginx.
- **Utilisateur** et **Mot de passe** : seulement pour une page de statut protégée par une authentification
  basique.
- **Nom** : le nom de l'appareil, dans le widget et les messages. Vide : le type et l'hôte.

Options : l'**Intervalle de rafraîchissement** (30 secondes par défaut), **Accepter les certificats
auto-signés** (seulement pour vos propres serveurs en HTTPS), et la **Langue des noms** donnés aux
fonctionnalités.

Le bouton **Tester la connexion** lit tous les serveurs d'un coup et dit ce qu'il a trouvé, ou ce qui ne va pas.

### 3. Ajouter les appareils

Ouvrez l'onglet **Découverte** de l'intégration : chaque serveur qui a répondu une fois y est proposé. Ajoutez
ceux à suivre.

## Les appareils

Un appareil par serveur. Pour tous :

- **En ligne** : 1 quand la page de statut répond, 0 après deux lectures en échec de suite.
- **Connexions actives** : les connexions ouvertes sur le serveur, sans celle de l'intégration. Apache :
  `ConnsTotal` (MPM event et worker), ou les workers occupés (prefork).
- **Requêtes par seconde** : calculées entre deux lectures, sans les lectures de l'intégration.

Apache httpd seulement :

- **Workers occupés** et **Workers libres** : tels qu'Apache les donne (le worker qui répond à la lecture
  compte comme occupé).
- **Trafic** : kilo-octets par seconde envoyés, entre deux lectures.
- **Temps de fonctionnement** : en jours, depuis le dernier démarrage ou redémarrage d'Apache.
- **Charge (1 min)**, **Charge (5 min)**, **Charge (15 min)** : la charge moyenne de la machine (Apache
  2.4.35 ou plus récent).

Les débits apparaissent à partir de la deuxième lecture. Après un redémarrage du serveur, ils sautent une lecture.

## Tableau de bord

Le widget **Serveurs web** affiche les requêtes par seconde et les connexions des serveurs en ligne, puis une
ligne par serveur, ceux qui ne répondent pas en premier, avec la raison. Ses réglages : les serveurs à afficher
(tous par défaut), et deux cases pour masquer les totaux et le bouton **Actualiser**.

## Scènes

### Déclencheurs

- **Un serveur web est injoignable** : sa page de statut ne répond plus, deux lectures de suite. Informations :
  le nom du serveur et la raison.
- **Un serveur web répond de nouveau** : avec la durée de la panne, en minutes.
- **Pic de requêtes** : les requêtes par seconde d'un serveur atteignent le palier choisi (10, 50, 100, 500,
  1 000 ou 5 000). Annoncé de nouveau une fois le débit redescendu 20 % sous le palier. Informations : le nom,
  le débit, le palier.

Chaque déclencheur peut se limiter à certains serveurs (vide : tous, ajoutés à Gladys ou non).

### Actions

- **État d'un serveur web** : lit un serveur pour les actions suivantes : en ligne ou non, le type de serveur,
  les connexions, les requêtes par seconde, les workers occupés (Apache), et une phrase toute prête comme
  `Blog : nginx, en ligne, 12,5 req/s, 3 connexion(s).` Un serveur qui ne répond pas est une réponse, pas un
  échec : la phrase dit pourquoi.

### Idées de scènes

- Un message sur Telegram quand le serveur de votre blog ne répond plus, puis quand il répond de nouveau.
- Un pic de requêtes la nuit sur un serveur de la maison : une notification, c'est peut-être un robot ou une
  attaque.
- Chaque matin, l'état de vos serveurs dans un message.

## Dépannage

- **Aucune page de statut trouvée (404)** : la page de statut n'est pas activée à ce chemin. Donnez son URL
  complète.
- **Accès refusé (403)** : la page de statut refuse l'adresse de Gladys. Ajoutez-la à `Require ip` (Apache) ou
  `allow` (nginx).
- **Utilisateur ou mot de passe refusé ou manquant** : la page demande une authentification basique ; vérifiez
  l'utilisateur et le mot de passe.
- **Cette page n'est pas une page de statut Apache ou nginx** : l'adresse mène à une autre page, comme l'accueil
  du site. Donnez l'URL de la page de statut.
- **Certificat refusé** : un certificat auto-signé ; cochez « Accepter les certificats auto-signés ».
- **Pas de requêtes par seconde pour Apache** : `ExtendedStatus Off` dans la configuration d'Apache.

## Limites

- Trois serveurs au plus. nginx Plus (son API) et les autres serveurs web (Caddy, Traefik, lighttpd…) ne sont
  pas lus.
- Les requêtes par seconde sont une moyenne sur l'intervalle de rafraîchissement : une rafale brève entre deux
  lectures est lissée.
- Les chiffres d'Apache sont ceux du serveur entier, tous hôtes virtuels confondus.
- L'intégration envoie une requête par serveur à chaque lecture : elle compte dans les journaux du serveur.
