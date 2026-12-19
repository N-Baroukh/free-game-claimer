// Libellés et dates affichés dans le popup et les options (pur, sans accès au DOM).
(function (root) {
  'use strict';
  const FGC = (root.FGC = root.FGC || {});

  const MIN = 60 * 1000;
  const H = 60 * MIN;
  const D = 24 * H;

  const STATUS_LABELS = {
    claimed: 'Ajouté',
    'already-owned': 'Déjà possédé',
    'needs-login': 'Connexion requise',
    'needs-human': 'À toi de jouer',
    unavailable: 'Indisponible',
    error: 'Erreur',
    'dry-run': 'Simulation',
    'logged-in': 'Connecté',
  };

  const LOGIN_LABELS = { 'logged-in': 'Connecté', 'logged-out': 'Non connecté', unknown: 'Indéterminée' };

  const STATE_LABELS = {
    ok: 'OK',
    'needs-login': 'Connexion requise',
    'needs-human': 'Action requise',
    error: 'Erreur',
  };

  const PLATFORM_LABELS = { epic: 'Epic Games', steam: 'Steam', gog: 'GOG' };

  function ago(at, now) {
    if (typeof at !== 'number') return 'jamais';
    const diff = now - at;
    if (diff < MIN) return 'à l’instant'; // inclut une horloge légèrement en avance
    if (diff < H) return `il y a ${Math.floor(diff / MIN)} min`;
    if (diff < D) return `il y a ${Math.floor(diff / H)} h`;
    return `il y a ${Math.floor(diff / D)} j`;
  }

  const statusLabel = (status) => STATUS_LABELS[status] || String(status);
  const stateLabel = (state) => STATE_LABELS[state] || 'Pas encore vérifié';
  const loginLabel = (entry) => (entry && LOGIN_LABELS[entry.state]) || 'Pas encore vérifiée';
  const platformLabel = (platform) => PLATFORM_LABELS[platform] || String(platform);

  // Les plus récents d'abord ; une entrée sans date passe après les autres.
  function recentHistory(history, limit) {
    if (!Array.isArray(history)) return [];
    const at = (e) => (typeof e.at === 'number' ? e.at : -Infinity);
    return [...history].sort((a, b) => at(b) - at(a)).slice(0, limit);
  }

  FGC.format = { ago, statusLabel, stateLabel, loginLabel, platformLabel, recentHistory };
  if (typeof module === 'object' && module.exports) module.exports = FGC.format;
})(globalThis);
