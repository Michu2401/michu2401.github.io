// =========================================================
//  app.js – Ptasi Dziennik – TWOJE ZADANIE
//
//  Aplikacja działa, ale tylko z siecią: przy awarii obserwacja
//  przepada. Poziom 4 panelu testów wymaga zapisu offline:
//  kolejka w IndexedDB (gotowy moduł kolejkaDB w js/db.js)
//  i wysłanie jej, gdy sieć wróci. TODO 7–10 poniżej.
//
//  kolejkaDB.dodaj(obiekt)  – dodaje obserwację (obiekt musi mieć pole id)
//  kolejkaDB.wszystkie()    – zwraca tablicę obserwacji w kolejce
//  kolejkaDB.usun(id)       – usuwa obserwację z kolejki
// =========================================================

const $ = (sel) => document.querySelector(sel);
let gatunkiPoId = {};

// ---------- 1. Service Worker ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .catch((err) => console.error('[app] Błąd rejestracji SW:', err));
}

// ---------- 2. Status sieci ----------
function pokazStatus() {
  const el = $('#status-sieci');
  el.textContent = navigator.onLine ? 'online' : 'offline';
  el.className = `znaczek ${navigator.onLine ? 'online' : 'offline'}`;
}

window.addEventListener('online', async () => {
  pokazStatus();
  await wyslijKolejke();
});

window.addEventListener('offline', pokazStatus);

pokazStatus();

// TODO 9 (poziom 4): gdy sieć wróci (zdarzenie 'online'), wywołaj wyslijKolejke()

function komunikat(tekst, typ = '') {
  const el = $('#komunikat');
  el.textContent = tekst;
  el.className = `komunikat ${typ}`;
}

// ---------- 3. Gatunki (atlas + lista wyboru) ----------
async function wczytajGatunki() {
  const res = await fetch('data/gatunki.json');
  const gatunki = await res.json();
  gatunkiPoId = Object.fromEntries(gatunki.map((g) => [g.id, g]));

  $('#gatunek').innerHTML = gatunki
    .map((g) => `<option value="${g.id}">${g.nazwa}</option>`).join('');

  const atlas = $('#gatunki');
  atlas.innerHTML = '';
  for (const g of gatunki) {
    const fig = document.createElement('figure');
    fig.innerHTML = `<img src="${g.obrazek}" alt="" loading="lazy"><figcaption></figcaption>`;
    fig.querySelector('figcaption').innerHTML = `${g.nazwa}<i>${g.lacina}</i>`;
    atlas.append(fig);
  }
}

// ---------- 4. Obserwacje ----------
async function wczytajObserwacje() {
  let zSerwera = [];
  try {
    const res = await fetch('api/obserwacje');
    zSerwera = await res.json();
    $('#ostatnia-aktualizacja').textContent = res.headers.get('X-Z-Cache')
      ? 'Brak połączenia – pokazuję ostatnio zapisane dane.'
      : `Zaktualizowano: ${new Date().toLocaleTimeString('pl-PL')}`;
  } catch {
    $('#ostatnia-aktualizacja').textContent = 'Nie udało się pobrać obserwacji.';
  }

  // TODO 8 (poziom 4): pobierz obserwacje oczekujące z kolejki (kolejkaDB.wszystkie())
  const oczekujace = await kolejkaDB.wszystkie();

  rysujObserwacje(zSerwera, oczekujace);
}

// Rysuje listę: najpierw oczekujące (data-status="oczekuje"), potem te z serwera
function rysujObserwacje(zSerwera, oczekujace) {
  const lista = $('#lista-obserwacji');
  lista.innerHTML = '';
  const idSerwera = new Set(zSerwera.map((o) => o.id));
  const wszystkie = [
    ...oczekujace.filter((o) => !idSerwera.has(o.id)).map((o) => ({ ...o, oczekuje: true })),
    ...zSerwera,
  ];
  for (const o of wszystkie) {
    const g = gatunkiPoId[o.gatunek];
    const li = document.createElement('li');
    li.dataset.status = o.oczekuje ? 'oczekuje' : 'wyslana';
    li.innerHTML = `<img src="${g ? g.obrazek : 'img/zastepczy.svg'}" alt="">
      <div><strong></strong><div class="szczegoly"></div></div>
      ${o.oczekuje ? '<span class="stan">oczekuje na wysłanie</span>' : ''}`;
    li.querySelector('strong').textContent = `${g ? g.nazwa : o.gatunek} × ${o.liczba}`;
    li.querySelector('.szczegoly').textContent =
      `${o.miejsce} · ${new Date(o.data).toLocaleString('pl-PL')}`;
    lista.append(li);
  }
  // BONUS: pokaż liczbę oczekujących w #licznik-kolejki
}

// ---------- 5. Zapis obserwacji ----------
$('#formularz').addEventListener('submit', async (e) => {
  e.preventDefault();
  const obserwacja = {
    // TODO 10 (poziom 4): nadaj obserwacji stałe id (crypto.randomUUID()),
    id: crypto.randomUUID(),
    //   żeby ponowne wysłanie z kolejki nie tworzyło duplikatów na serwerze
    gatunek: $('#gatunek').value,
    liczba: Number($('#liczba').value),
    miejsce: $('#miejsce').value.trim(),
    data: new Date().toISOString(),
  };
  const przycisk = e.submitter || $('#formularz button');
  przycisk.disabled = true;
  try {
    await wyslij(obserwacja);
    komunikat('Zapisano obserwację.', 'ok');
  } catch {
    await kolejkaDB.dodaj(obserwacja);
    // TODO 7 (poziom 4): zamiast porzucać obserwację – dodaj ją do kolejki
    //   (kolejkaDB.dodaj) i pokaż komunikat, że zostanie wysłana później
    komunikat('Brak internetu. Obserwacja oczekuje na wysłanie.', 'ok');
  } finally {
    przycisk.disabled = false;
  }
  $('#miejsce').value = '';
  await wczytajObserwacje();
});

async function wyslij(obserwacja) {
  const res = await fetch('api/obserwacje', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(obserwacja),
  });

  if (!res.ok) {
    throw new Error('Błąd wysyłania: ' + res.status);
  }

  return res.json();
}

// TODO 9 (poziom 4): funkcja wyslijKolejke()
//   - dla każdej obserwacji z kolejki: wyslij(), a po sukcesie kolejkaDB.usun(id)
//   - przy błędzie przerwij – reszta poczeka na następną okazję
//   - na końcu odśwież listę (wczytajObserwacje)
//   - uważaj, żeby nie wysyłać kolejki dwa razy jednocześnie

let wysylanieKolejki = false;

async function wyslijKolejke() {
  if (wysylanieKolejki || !navigator.onLine) return;

  wysylanieKolejki = true;

  try {
    const kolejka = await kolejkaDB.wszystkie();

    for (const obserwacja of kolejka) {
      try {
        await wyslij(obserwacja);
        await kolejkaDB.usun(obserwacja.id);
      } catch (blad) {
        console.error(blad);
        break;
      }
    }
  } finally {
    wysylanieKolejki = false;
    await wczytajObserwacje();
  }
}



// BONUS: navigator.storage.estimate() → pokaż zajętość pamięci w #pamiec (w MB)
// BONUS: po dodaniu do kolejki zarejestruj Background Sync: reg.sync.register('wyslij-kolejke')

// ---------- Start ----------
(async () => {
  try {
    await wczytajGatunki();
  } catch {
    komunikat('Nie udało się wczytać listy gatunków.', 'blad');
  }
  await wczytajObserwacje();
})();
