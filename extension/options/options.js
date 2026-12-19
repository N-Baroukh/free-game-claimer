// Réglages : lit et écrit chrome.storage.local par le même module que le service worker (mêmes règles de validation).
(function () {
  'use strict';
  const FGC = globalThis.FGC;
  const C = FGC.constants;
  const store = FGC.store.create(chrome.storage.local);

  const $ = (id) => document.getElementById(id);

  function show(settings) {
    for (const p of C.PLATFORMS) $(`p-${p}`).checked = settings.platforms[p];
    $('interval').value = settings.intervalHours;
    $('country').value = settings.epicCountry;
    $('notifications').checked = settings.notifications;
    $('dry-run').checked = settings.dryRun;
  }

  async function save() {
    const patch = {
      platforms: Object.fromEntries(C.PLATFORMS.map((p) => [p, $(`p-${p}`).checked])),
      notifications: $('notifications').checked,
      dryRun: $('dry-run').checked,
    };
    // Un champ vide ou en cours de saisie ne doit pas écraser la valeur enregistrée.
    const hours = Number($('interval').value);
    if ($('interval').value !== '' && Number.isFinite(hours)) patch.intervalHours = hours;
    if (/^[A-Za-z]{2}$/.test($('country').value.trim())) patch.epicCountry = $('country').value.trim();

    const saved = await store.saveSettings(patch);
    $('saved').textContent = 'Enregistré.';
    return saved;
  }

  // Les champs numérique et texte sont renormalisés (1–24, 2 lettres majuscules) une fois la saisie terminée.
  $('form').addEventListener('input', save);
  $('form').addEventListener('change', async () => show(await save()));
  $('form').addEventListener('submit', (e) => e.preventDefault());

  store.getSettings().then(show);
})();
