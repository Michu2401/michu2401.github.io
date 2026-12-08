// =========================================================
//  ▼▼▼ NIE USUWAJ – symulacja sieci dla panelu testów ▼▼▼
//  Panel może „wyłączyć sieć” albo ją spowolnić. Działa to na
//  każde wywołanie fetch() w tym pliku, więc testuje TWOJE strategie.
// =========================================================
let symulacja = { offline: false, opoznienieMs: 0 };
const prawdziwyFetch = self.fetch.bind(self);
self.fetch = async (...argumenty) => {
  if (symulacja.offline) throw new TypeError('Symulowany brak sieci (panel testów)');
  if (symulacja.opoznienieMs) await new Promise((r) => setTimeout(r, symulacja.opoznienieMs));
  return prawdziwyFetch(...argumenty);
};
const prawdziweRespondWith = FetchEvent.prototype.respondWith;
FetchEvent.prototype.respondWith = function (odpowiedz) {
  this.__obsluzone = true;
  return prawdziweRespondWith.call(this, odpowiedz);
};
self.addEventListener('message', (event) => {
  if (event.data?.typ === 'symulacja') {
    symulacja = { offline: Boolean(event.data.offline), opoznienieMs: Number(event.data.opoznienieMs) || 0 };
    event.ports[0]?.postMessage('ok');
  }
});
// ▲▲▲ koniec bloku NIE USUWAJ ▲▲▲

// =========================================================
//  sw.js – Ptasi Dziennik – TWOJE ZADANIE
//
//  Na razie ten Service Worker przepuszcza wszystko do sieci,
//  więc bez internetu aplikacja nie działa. Zrób z niej offline-first.
//  Pracuj po kolei według poziomów z panelu testów (TODO 1–6).
// =========================================================

importScripts('./js/db.js');   // BONUS: odkomentuj, jeśli robisz Background Sync

// TODO 1 (poziom 1–2): stałe
//   - WERSJA, np. 'v1'
//   - osobne nazwy cache Z WERSJĄ na końcu, np. `ptasi-statyczny-${WERSJA}`,
//     `ptasi-dane-${WERSJA}`, `ptasi-obrazy-${WERSJA}` (słowo „obrazy” jest ważne dla panelu)
//   - APP_SHELL: lista plików potrzebnych do startu bez sieci
//     (strona, offline.html, CSS, wszystkie pliki JS, data/gatunki.json, img/zastepczy.svg…)

const WERSJA = 'v1';
const CACHE_STATYCZNY = `ptasi-statyczny-${WERSJA}`;
const PLIKI_DO_PRECACHE = [
'./', './index.html', './offline.html',
'./css/style.css', './js/app.js', './js/db.js', './js/panel-testow.js', './data/gatunki.json', './img/zastepczy.svg']
const CACHE_OBRAZY = `ptasi-obrazy-${WERSJA}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_STATYCZNY)
      .then((cache) => cache.addAll(PLIKI_DO_PRECACHE))
  );
  self.skipWaiting(); // opcjonalnie
})
// TODO 2 (poziom 1): install – zapisz APP_SHELL w cache (event.waitUntil + cache.addAll)


// TODO 3 (poziom 2): activate – usuń wszystkie cache, których nazwy nie są aktualne
//   (caches.keys() + caches.delete()). Panel sprawdzi, czy zniknął „ptasi-statyczny-v0”.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_STATYCZNY)
          .map((name) => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

// TODO 4: fetch – router
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin
  ) return;

  // API – network first (TODO 6)
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(networkFirstZLimitem(request));
    return;
  }

  // Obrazki – cache first (TODO 5)
  if (request.destination === 'image') {
    event.respondWith(imageCacheFirst(request));
    return;
  }

  

  // Nawigacja – App Shell, sieć, offline.html
  // Nawigacja – App Shell → sieć → offline.html
if (request.mode === 'navigate') {
  event.respondWith(
    caches.match(request, { ignoreSearch: true })
      .then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;

        return fetch(request).catch(() => {
          return caches.match('./offline.html');
        });
      })
  );
  return;
}

  // CSS, JS, JSON – cache first
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      return cachedResponse || fetch(request);
    })
  );
});


async function imageCacheFirst(request) {
  const cache = await caches.open(CACHE_OBRAZY);

  // Cache first
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);

    if (response.ok) {
      // Zapis obrazka do osobnego cache
      await cache.put(request, response.clone());

      // Maksymalnie 10 obrazków
      await przytnijCache(CACHE_OBRAZY, 10);
    }

    return response;

  } catch (error) {
    // Obraz zastępczy
    return await cache.match('./img/zastepczy.svg')
      || await caches.match('./img/zastepczy.svg');
  }
}
// TODO 5 (poziom 2): funkcja przytnijCache(nazwa, max) – usuń najstarsze wpisy,
//   gdy w cache jest ich więcej niż max (cache.keys() zwraca je w kolejności dodania)

async function przytnijCache(nazwa, max) {
  const cache = await caches.open(nazwa);
  const klucze = await cache.keys();

  if (klucze.length > max) {
    const stare = klucze.slice(0, klucze.length - max);

    await Promise.all(
      stare.map((request) => cache.delete(request))
    );
  }
}

// TODO 6 (poziom 3): funkcja networkFirstZLimitem(request)
//   - wyślij żądanie do sieci; udaną odpowiedź zapisz w cache (pamiętaj o res.clone())
//   - jeśli sieć nie odpowie w 3 s (Promise.race) albo zgłosi błąd – oddaj kopię z cache
//   - brak kopii i brak sieci → new Response('[]', { headers: { 'Content-Type': 'application/json' } })
//   - wskazówka: dopisz do odpowiedzi z cache nagłówek 'X-Z-Cache', a app.js pokaże
//     „Brak połączenia – pokazuję ostatnio zapisane dane”

// TODO 6: network first z limitem czasu 3 sekund
async function networkFirstZLimitem(request) {
  const cache = await caches.open(CACHE_STATYCZNY);

  try {
    const timeout = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Timeout')), 3000);
    });

    const response = await Promise.race([
      fetch(request),
      timeout
    ]);

    if (response.ok) {
      await cache.put(request, response.clone());
    }

    return response;

  } catch (error) {
    // Brak sieci lub przekroczony limit czasu
    const cachedResponse = await cache.match(request);

    if (cachedResponse) {
      // Dodaj nagłówek informujący o danych z cache
      const headers = new Headers(cachedResponse.headers);
      headers.set('X-Z-Cache', 'true');

      return new Response(await cachedResponse.blob(), {
        status: cachedResponse.status,
        statusText: cachedResponse.statusText,
        headers: headers
      });
    }

    // Brak sieci i brak zapisanych danych
    return new Response('[]', {
      headers: {
        'Content-Type': 'application/json'
      }
    });
  }
}

// BONUS: zdarzenie 'sync' z tagiem 'wyslij-kolejke' – wyślij obserwacje z kolejkaDB
//   (event.waitUntil; odrzucona obietnica = przeglądarka spróbuje ponownie później)

// =========================================================
//  ▼▼▼ NIE USUWAJ – musi zostać NA KOŃCU pliku ▼▼▼
//  Żądania, których nie obsłużył Twój kod, w trybie symulacji
//  offline kończą się błędem sieci – tak jak naprawdę bez internetu.
// =========================================================
self.addEventListener('fetch', (event) => {
  if (symulacja.offline && !event.__obsluzone && new URL(event.request.url).origin === self.location.origin) {
    event.respondWith(Response.error());
  }
});
// ▲▲▲ koniec bloku NIE USUWAJ ▲▲▲
