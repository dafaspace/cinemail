// Cinemail. © Daniel Fainberg. All rights reserved. Copying the code, design or data is not permitted.
// ── Cache version — bump this string on every deploy to force refresh ──────────
// It is not optional and forgetting it is invisible. On 7 Sep 2026 v0.57.10 went to the
// domain with this left at v226: cinemail.app served the new file, every browser that had
// ever opened the app kept serving the old one from cache, and an import was debugged for
// an hour against code that was not running. Verifying the version on the domain is NOT
// enough - the domain was right. Check what a browser actually loads.
//
// Keep this in step with the app version in index.html, so the two can be compared at a
// glance and a missed bump is visible rather than silent.
const CACHE_VERSION = "v320-0.71.59";
const CACHE_NAME = "cinemail-" + CACHE_VERSION;

// НЕИЗМЕНЯЕМОЕ ЖИВЁТ ОТДЕЛЬНО И ПЕРЕЖИВАЕТ РЕЛИЗЫ.
// name-map.json - 121 635 имён, 1331 КБ в gzip, и он не меняется от версии к версии.
// В версионном кэше он перекачивался бы при КАЖДОМ обновлении приложения, потому что
// activate стирает всё, кроме текущего CACHE_NAME. На мобильной связи это мегабайт за
// правку одной строки, и заметить это было бы нечем.
//
// НЕИЗМЕНЯЕМО ОНО ТОЛЬКО ПО АДРЕСУ (проверка кода 9 окт, #124). Карту можно пересобрать
// (docs/build-name-map.py), а этот кэш переживает любую активацию и отдаёт файл без сети,
// так что под старым адресом установленные копии не получили бы новую карту никогда, и
// смена CACHE_VERSION тут не помогает. Поэтому страница просит
// name-map.json?v=<NAME_MAP_VER> - первые 10 знаков sha1 файла, - и новая карта это новый
// адрес. Сверка ниже идёт по полному адресу с ?v=, промах качает новую, а записи того же
// файла с другим ?v= удаляются, чтобы мегабайт старой карты не копился. Что NAME_MAP_VER
// совпадает с файлом, проверяет docs/promote.py: без этого забытая версия была бы так же
// невидима, как забытый CACHE_VERSION 7 сентября.
const STATIC_CACHE = "cinemail-static-v1";
const STATIC_PATHS = ["name-map.json"];
const isStatic = (url) => STATIC_PATHS.some(x => url.pathname.endsWith("/" + x) || url.pathname.endsWith(x));

// Сколько навигация ждёт заголовков из сети, прежде чем отдать копию из кэша (#122, ниже).
const NAV_TIMEOUT_MS = 4000;
// Корень области воркера: та страница, которая лежит в PRECACHE под двумя ключами, "./" и
// "./index.html" (#122, ниже).
const ROOT_PATH = new URL("./", self.location).pathname;

// Files to cache for offline use
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.json",
  "./logo.png",
  "./cinemail-mark-512.png", "./cinemail-icon-512.png", "./cinemail-maskable-512.png", "./cinemail-icon-180.png",
  "./cinemail-icon-16.png", "./cinemail-icon-32.png", "./cinemail-icon-48.png",   // the mark of 10 Oct (brand/); the tab icon and the home-screen icon
  "./exceljs.min.js",
  "./emoji.js?v=0.53.3",
  "./qr.js?v=0.52.0",
  "./supabase.js?v=2.112.4",
  "./tmdb-logo.svg",
  // Свои шрифты (перенос 1 дек): с ними продакшен больше не ходит в Google Fonts, и без сети
  // заголовки и текст остаются своими. partners.css - латиница/кириллица/грузинский партнёров
  // семьи; сами файлы партнёров (и 120 японских кусков) берёт рантайм-кэш при первом показе.
  "./fonts/bebas-neue-latin.woff2", "./fonts/bebas-neue-latin-ext.woff2",
  "./fonts/dm-sans-latin.woff2", "./fonts/dm-sans-latin-ext.woff2",
  "./fonts/partners/partners.css",   // TMDB attribution in About (see the comment in index.html); the app starts without it - what it cannot start without is the shell list in install
  // The 547 KB and 224 KB avatar SHEETS are deliberately not here any more. Avatars are
  // cut into one file per character now (./av/<key>-ink.webp and -fill.webp, about 13 KB
  // the pair), so precaching the sheets would download 771 KB at install for images
  // nothing asks for. The individual cells are picked up by the runtime cache-first
  // handler on first use.
];

// Minimal branded offline page — last-resort fallback so a home-screen launch with
// no network AND an evicted cache shows a friendly screen (auto-reloading when back
// online) instead of the browser's error page. Never replaces the cached app shell.
//
// ЯЗЫКИ ПРИЛОЖЕНИЯ (было восемь, pt/tr/ja добавлены при переносе 1 дек), ЗНАЧОК ИЗ ICONS, И ПЕРЕЗАГРУЗКА ТОЛЬКО КОГДА СЕРВЕР ОТВЕТИЛ
// (проверка кода 9 окт, #121). Раньше здесь были английский текст, эмодзи-хлопушка и
// setInterval, который раз в 3 секунды перезагружал страницу при navigator.onLine.
// onLine говорит только "есть сеть", а не "есть интернет": на Wi-Fi гостиницы с
// captive-порталом он true всё время, и заглушка мигала каждые 3 секунды бесконечно.
// Теперь раз в 3 секунды уходит HEAD на этот же адрес - не GET, поэтому воркер его не
// перехватывает (см. первую строку fetch) и он идёт в настоящую сеть, - и перезагрузка
// случается только когда пришёл хоть какой-то ответ сервера. Через портал HTTPS до
// cinemail.app не проходит, fetch падает, страница стоит спокойно.
// Язык - тот же ключ 'lang' в localStorage, что пишет setLang в index.html (страница с
// того же адреса, хранилище общее), и та же подмена по navigator.language. Тексты живут
// здесь, а не в I18N: эта страница собирается воркером, когда index.html как раз недоступен.
// Значок - "film" из ICONS в index.html, та же геометрия, что у icon('film').
const OFFLINE_TEXT = {
  en: ["You're offline", "Cinemail will open by itself as soon as the connection is back."],
  ru: ["Нет подключения", "Cinemail откроется сам, как только вернётся связь."],
  uk: ["Немає з'єднання", "Cinemail відкриється сам, щойно повернеться зв'язок."],
  ka: ["კავშირი არ არის", "Cinemail თავად გაიხსნება, როგორც კი კავშირი აღდგება."],
  es: ["Sin conexión", "Cinemail se abrirá solo en cuanto vuelva la conexión."],
  fr: ["Pas de connexion", "Cinemail s'ouvrira tout seul dès que la connexion reviendra."],
  de: ["Keine Verbindung", "Cinemail öffnet sich von selbst, sobald die Verbindung wieder da ist."],
  it: ["Nessuna connessione", "Cinemail si aprirà da solo appena torna la connessione."],
  pt: ["Sem conexão", "O Cinemail abre sozinho assim que a conexão voltar."],
  tr: ["Bağlantı yok", "Bağlantı geri gelince Cinemail kendiliğinden açılacak."],
  ja: ["オフラインです", "接続が戻ると、Cinemail は自動で開きます。"],
  he: ["אין חיבור", "Cinemail תיפתח מעצמה ברגע שהחיבור יחזור."],
  ar: ["لا يوجد اتصال", "سيفتح Cinemail تلقائيًا فور عودة الاتصال."],
};
const OFFLINE_ICON = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M7 3v18" /><path d="M3 7.5h4" /><path d="M3 12h18" /><path d="M3 16.5h4" /><path d="M17 3v18" /><path d="M17 7.5h4" /><path d="M17 16.5h4" /></svg>';
function offlineFallback() {
  // '<' в JSON экранирован, чтобы ни одна строка не могла закрыть <script>.
  const text = JSON.stringify(OFFLINE_TEXT).replace(/</g, "\\u003c");
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cinemail</title><body style="margin:0;background:#0e081c;color:#e8e8ee;font-family:-apple-system,BlinkMacSystemFont,'Noto Sans Georgian',sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center"><div style="padding:24px"><div style="color:#f5c518;display:flex;justify-content:center">${OFFLINE_ICON}</div><h2 id="h" style="font-weight:600;margin:10px 0 6px">${OFFLINE_TEXT.en[0]}</h2><p id="p" style="color:#8a8a96;font-size:14px;margin:0">${OFFLINE_TEXT.en[1]}</p></div><script>(function(){var T=${text},l="en";try{l=localStorage.getItem("lang")||(navigator.language||"en").slice(0,2).toLowerCase()}catch(e){}if(l==="iw")l="he";if(!T[l])l="en";document.documentElement.lang=l;document.documentElement.dir=(l==="he"||l==="ar")?"rtl":"ltr";document.getElementById("h").textContent=T[l][0];document.getElementById("p").textContent=T[l][1];var busy=false;function probe(){if(busy)return;busy=true;fetch(location.href,{method:"HEAD",cache:"no-store"}).then(function(){location.reload()},function(){busy=false})}addEventListener("online",probe);setInterval(probe,3000)})()</script>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

// ПЕРЕНАПРАВЛЕННЫЙ ОТВЕТ КЛАДЁТСЯ БЕЗ ПОМЕТКИ О РЕДИРЕКТЕ (переезд на Cloudflare, 10 дек).
// Статика воркера Cloudflare отвечает на ./index.html редиректом 307 на ./ (privacy.html - на
// /privacy). fetch идёт за редиректом, и ответ помечен redirected. Такой ответ браузер не
// отдаёт на загрузку страницы (у навигации redirect: "manual"). Копия ./index.html - запасная
// для любой навигации, которой нет в кэше, и без сети ссылка /?film=550 показывала ошибку
// Chrome вместо приложения. Проверено в headless Chrome на cinemail.dafa4me.workers.dev:
// до правки ошибка, на GitHub Pages и после правки - приложение. Тело и заголовки те же.
const unredirect = r => r.redirected
  ? new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers })
  : r;

// ── Install: cache core files ─────────────────────────────────────────────────
self.addEventListener("install", event => {
  // Skip waiting — activate immediately without waiting for old SW to die
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      // Cache each item independently. addAll() is atomic: one failed or oversized
      // asset (e.g. exceljs) would otherwise silently prevent index.html — the app
      // shell — from being cached at all, leaving nothing to fall back to offline.
      Promise.allSettled(PRECACHE.map(url =>
        fetch(url, { cache: "reload" }).then(r => {
          if (r && r.ok) return cache.put(url, unredirect(r));
          throw new Error("HTTP " + (r && r.status));
        })
      )).then(results => {
        // НО ОБОЛОЧКА ОБЯЗАНА СКАЧАТЬСЯ, ИНАЧЕ УСТАНОВКИ НЕТ (проверка кода 9 окт, #121).
        // allSettled делал установку успешной всегда, даже когда index.html оборвался на
        // середине. Новый воркер активировался, activate стирал старый кэш - а оболочка
        // была только в нём, - и приложение, открытое секунду назад, без сети становилось
        // заглушкой. Теперь без оболочки установка падает: браузер выбрасывает новый
        // воркер, старый остаётся вместе со своим кэшем, а reg.update при следующем
        // возврате во вкладку пробует снова.
        // Оболочка - то, без чего приложение не стартует: index.html и supabase.js
        // (createClient вызывается при запуске, без него экран пустой - см. комментарий
        // у его <script> в index.html). Остальное по-прежнему необязательно: значки,
        // emoji.js и qr.js доберёт рантайм-обработчик, exceljs грузится по требованию и
        // имеет запасной CDN. Ищем по началу адреса, а не по полному: ?v= у supabase.js
        // меняется с релизом, и список, забытый при смене версии, требовал бы файл, которого
        // в PRECACHE больше нет, - установка не проходила бы никогда.
        const isShell = url => url === "./index.html" || url.startsWith("./supabase.js");
        const missing = PRECACHE.filter((url, i) => isShell(url) && results[i].status !== "fulfilled");
        if (missing.length) throw new Error("[SW] shell not cached, install aborted: " + missing.join(", "));
      })
    )
  );
});

// ── Activate: delete ALL old caches ──────────────────────────────────────────
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== CACHE_NAME && key !== STATIC_CACHE)
          .map(key => {
            console.log("[SW] Deleting old cache:", key);
            return caches.delete(key);
          })
      )
    ).then(() => self.clients.claim()) // take control of all open pages immediately
  );
});

// ── Fetch: network-first strategy for HTML, cache-first for assets ────────────
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);

  // ONLY handle same-origin GET requests. Never intercept cross-origin calls
  // (Supabase API, TMDB proxy, Google Fonts, etc.) — let the browser handle them
  // natively. Intercepting them and falling back to an uncached match returns
  // `undefined`, which crashes the request ("Failed to convert value to 'Response'").
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  // Always fetch HTML fresh from network (never serve stale app shell).
  //
  // `cache: "reload"` is what makes that sentence true. The browser's HTTP cache sits
  // UNDERNEATH the service worker, so a plain fetch() in here is answered from it
  // without the network being touched - and GitHub Pages serves our HTML with
  // `cache-control: max-age=600`. For ten minutes after any load this handler was
  // network-first in name only. Tunemail, on the same host, measured the result: the
  // running page was build v56 while sw.js said v57 and the server was serving v57.
  //
  // СЕТЬ ПЕРВОЙ, НО НЕ БЕСКОНЕЧНО (проверка кода 9 окт, #122). Раньше кэш достигался только
  // когда fetch ПАДАЛ, а не когда сеть молчала: при подключении, которое есть, но не
  // отвечает (метро, слабый сигнал), запуск стоял пустым, пока TCP не отвалится сам, - это
  // десятки секунд при живой копии в кэше. Ровно та ошибка, которую ниже чинили для картинок.
  // Теперь сеть получает NAV_TIMEOUT_MS на заголовки ответа; не успела - отдаём копию ЭТОЙ
  // же страницы из кэша, а запрос в сеть продолжается и кладёт свежую в кэш к следующему
  // запуску. Свежесть оболочки при работающей сети не страдает: GitHub Pages отвечает
  // заголовками за доли секунды, тело в 940 КБ таймаут не считает - fetch резолвится на
  // заголовках. Если копии этой страницы нет - ждём сеть, как раньше: чужая оболочка под
  // этим адресом (например, продакшен под /test-1/) хуже ожидания.
  // 4 секунды - выбор, а не замер: дольше, чем отвечает любая живая сеть, и короче, чем
  // человек готов смотреть на пустой экран.
  // Копия корня - это и "./", и "./index.html": один файл под двумя ключами (#122, второй
  // круг). Обязательна при установке только вторая (#121, isShell), поэтому искать по
  // таймауту надо и по ней. Иначе установка, потерявшая одну "./", проходила, activate
  // стирал прежний кэш, где "./" была, и следующий запуск на медленной сети снова ждал
  // сеть - ровно то, что здесь чинится. Для других адресов (/test-1/) замены по-прежнему нет.
  //
  // И в кэш кладётся только ответ 200 (тот же пункт: кэш не должен терять рабочую
  // оболочку). Раньше клался любой: один 404 или 503 от хостинга записывался поверх
  // предзагруженной "./", и следующий запуск без сети показывал страницу ошибки.
  if (event.request.mode === "navigate" || url.pathname.endsWith(".html")) {
    const network = fetch(event.request, { cache: "reload" });
    // clone() здесь, в первом подписчике: до того, как страница начнёт читать тело.
    event.waitUntil(network.then(response => {
      if (!response || !response.ok) return;
      const clone = response.clone();
      // Под адресом без запроса: ?film=, ?friend=, ?join= иначе каждый клали отдельной копией
      // оболочки в 940 КБ, которую никто больше не спросит - страница сразу убирает запрос
      // (третий круг, 14 окт). Поиск ниже и так ищет с ignoreSearch.
      return caches.open(CACHE_NAME).then(cache => cache.put(url.origin + url.pathname, unredirect(clone)));
    }).catch(() => {}));
    const cachedThis = () => caches.match(event.request)
      .then(r => r || caches.match(event.request, { ignoreSearch: true }))
      .then(r => r || (url.pathname === ROOT_PATH ? caches.match("./index.html") : undefined));
    // ОШИБКА ХОСТИНГА НЕ ПОБЕЖДАЕТ СВОЮ КОПИЮ (проверка 28 ноя, #122). Ответ 5xx - 503 от GitHub
    // Pages или 526 от Cloudflare, как 18 окт, когда сайт лежал 2,5 дня, - приходит быстрее
    // таймаута, и race отдавал страницу ошибки, хотя рабочая оболочка лежала в кэше, а Supabase
    // и воркер отвечали. Теперь при 5xx отдаётся копия ЭТОЙ страницы (то же правило, что у
    // таймаута: чужая оболочка хуже), а нет копии - сам ответ с ошибкой, как раньше. 4xx
    // отдаётся как есть: «нет такой страницы» - правдивый ответ, не сбой.
    const fresh = network.then(res => (res && res.status >= 500) ? cachedThis().then(r => r || res) : res);
    const slow = new Promise(resolve => setTimeout(resolve, NAV_TIMEOUT_MS))
      .then(() => cachedThis())
      .then(r => r || fresh);
    event.respondWith(
      Promise.race([fresh, slow])
        .catch(() => caches.match(event.request)
          .then(r => r || caches.match("./index.html"))
          .then(r => r || offlineFallback())) // never return undefined → never a raw browser error
    );
    return;
  }

  // Other same-origin assets: cache-first, then refresh in the background.
  //
  // This used to be network-first, with the cache reached only when the network
  // FAILED - never when it was merely slow. So every reload made logo.png, icon.png
  // and avatars.webp wait for a full round-trip before they could paint, even though
  // the identical bytes were already sitting in the cache. That is why the images took
  // so long to appear after every single reload, and why it happened every time rather
  // than once.
  //
  // Serving from cache first is safe here because CACHE_NAME carries the version and
  // `activate` deletes every older cache, so a release always lands on fresh assets.
  // The background fetch keeps the cache current within a release too.
  // Неизменяемое: из своего кэша, и если оно там есть - в сеть не ходим вовсе.
  if (isStatic(url)) {
    event.respondWith(caches.open(STATIC_CACHE).then(cache =>
      // Лишняя копия с тем же ETag (голый адрес от страницы прежней сборки) остаётся до следующей
      // пересборки карты: удалять её на попадании - значит качать 1.3 МБ заново всякий раз, когда
      // старая и новая страницы чередуются (третий круг, 14 окт, проверено sw-test2). Одна копия
      // лишнего места дешевле повторных загрузок.
      cache.match(event.request).then(hit => {
        if (hit) return hit;
        return fetch(event.request).then(res => {
        if (res && res.ok) {
          // Новая версия легла - прежние копии этого же файла больше не нужны (#124, выше).
          // УДАЛЯЕТСЯ ДРУГОЙ ФАЙЛ, А НЕ ДРУГОЙ АДРЕС (#124, второй круг). Тестовая сборка и
          // продакшен живут на одном домене, с одним воркером и этим одним кэшем, а между
          // пересборкой карты и переносом просят разные ?v=, и сервер отдаёт на оба один и тот
          // же файл. Пока удалялся любой другой ?v=, каждое переключение между сборками стирало
          // запись соседки и качало 1.3 МБ заново; так же старая страница, ещё не
          // перезагруженная (#117), с голым адресом. Поэтому копия с тем же ETag, что у только
          // что скачанной, остаётся - это тот же файл того же выката. Удаляется копия с другим
          // ETag или без него: другой файл или неизвестно какой, как и раньше.
          const etag = res.headers.get("ETag");
          cache.put(event.request, res.clone())
            .then(() => cache.keys())
            .then(keys => Promise.all(keys
              .filter(k => { const u = new URL(k.url); return u.pathname === url.pathname && u.search !== url.search; })
              .map(k => cache.match(k).then(old => (etag && old && old.headers.get("ETag") === etag) ? false : cache.delete(k)))))
            .catch(() => {});
        }
        return res;
      });
      })));
    return;
  }
  event.respondWith(
    caches.match(event.request).then(cached => {
      const network = fetch(event.request)
        .then(response => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => cached || Response.error());
      // Cached copy wins the race outright; nothing waits on the network to paint.
      return cached || network;
    })
  );
});

// ── Message: force update from page ──────────────────────────────────────────
self.addEventListener("message", event => {
  if (event.data === "skipWaiting") self.skipWaiting();
});
