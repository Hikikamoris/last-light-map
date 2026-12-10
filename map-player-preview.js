/* A read-only view of map visibility; it never changes the signed-in user. */
(function () {
  'use strict';
  const panel = document.getElementById('map-player-preview');
  const select = document.getElementById('map-preview-player');
  const summary = panel.querySelector('summary');
  const status = document.getElementById('map-preview-status');
  const retry = document.getElementById('map-preview-retry');
  const exit = document.getElementById('map-preview-exit');
  let owner = '', selected = '', players = new Map(), markers = [];
  let stop = null, streamGeneration = 0, directoryGeneration = 0, masterLayers = null;

  function masterUid() {
    return isMaster() ? window.LLAuthState?.user?.uid || '' : '';
  }
  function selectedUid() { return owner && owner === masterUid() ? selected : ''; }
  function canSeeRecon() { return players.get(selectedUid())?.status === 'active'; }
  function changed(perspective = false) {
    if (perspective) {
      map.closePopup();
      if (selectedUid() && !masterLayers) {
        masterLayers = Object.values(groups).map(layer => [layer,map.hasLayer(layer)]);
        for (const [layer] of masterLayers) if (!map.hasLayer(layer)) layer.addTo(map);
      } else if (!selectedUid() && masterLayers) {
        for (const [layer,wasVisible] of masterLayers) {
          if (wasVisible && !map.hasLayer(layer)) layer.addTo(map);
          else if (!wasVisible && map.hasLayer(layer)) map.removeLayer(layer);
        }
        masterLayers = null;
      }
      window.dispatchEvent(new Event('ll:map-preview-perspective'));
      drawLeg();
    }
    window.dispatchEvent(new Event('ll:map-preview-change'));
  }
  function setStatus(message, failed = false) {
    status.textContent = message;
    retry.hidden = !failed;
  }
  function stopMarkers() {
    ++streamGeneration;
    if (stop) stop();
    stop = null;
    markers = [];
  }
  function renderSelection() {
    select.value = selected;
    summary.textContent = selected ? 'Глазами игрока: ' + (select.selectedOptions[0]?.textContent || players.get(selected)?.name) : 'Глазами игрока';
    panel.classList.toggle('map-preview-active', Boolean(selected));
    exit.hidden = !selected;
  }
  function stopPreview() {
    const active = Boolean(selected);
    stopMarkers();
    selected = '';
    setStatus('');
    renderSelection();
    if (active) changed(true);
  }
  function selectPlayer(uid) {
    if (!uid || !owner || owner !== masterUid() || !players.has(uid)) {stopPreview(); return;}
    stopMarkers();
    selected = uid;
    renderSelection();
    setStatus('Загружаем личные метки игрока…');
    changed(true);
    const generation = streamGeneration;
    const current = () => generation === streamGeneration && selectedUid() === uid;
    const failed = () => {
      if (!current()) return;
      markers = [];
      setStatus('Личные метки не загрузились.', true);
      panel.open = true;
      changed();
    };
    try {
      stop = window.LLAuth.watchMapPreviewMarkers(uid, entries => {
        if (!current()) return;
        markers = entries.filter(marker => Array.isArray(marker.visibleTo) && marker.visibleTo.includes(uid));
        setStatus('');
        changed();
      }, failed);
    } catch (error) { failed(); }
  }
  function loadPlayers() {
    if (!owner || owner !== masterUid()) return;
    const generation = ++directoryGeneration;
    const current = () => generation === directoryGeneration && owner === masterUid();
    select.disabled = true;
    if (!selected) setStatus('Загружаем игроков…');
    (async () => {
      try {
        const entries = await window.LLAuth.listMapPreviewPlayers();
        if (!current()) return;
        const previousRecon = canSeeRecon();
        players = new Map(entries.filter(player => player.id && player.role === 'player')
          .map(player => [player.id, {name:String(player.displayName || 'Игрок'), status:player.status}]));
        const sorted = [...players].sort((a,b) => a[1].name.localeCompare(b[1].name, 'ru') || a[0].localeCompare(b[0]));
        const counts = new Map();
        sorted.forEach(([,player]) => counts.set(player.name, (counts.get(player.name) || 0) + 1));
        select.replaceChildren(new Option('Обычный вид мастера',''));
        for (const [id,player] of sorted) {
          const label = player.name + (counts.get(player.name)>1 ? ' ('+id.slice(-6)+')' : '') +
            (player.status === 'active' ? '' : ' · наблюдатель');
          select.add(new Option(label,id));
        }
        if (selected && !players.has(selected)) stopPreview();
        else if (selected && previousRecon !== canSeeRecon()) changed(true);
        renderSelection();
        select.disabled = !players.size;
        if (!selected) setStatus(players.size ? '' : 'Нет зарегистрированных игроков.');
      } catch (error) {
        if (!current()) return;
        // Don't leave a previous player's preview active if the list can't be verified.
        stopPreview();
        setStatus('Не удалось загрузить игроков.', true);
      }
    })();
  }
  function syncAccount() {
    const next = masterUid();
    panel.hidden = !next;
    if (next === owner) return;
    owner = next;
    ++directoryGeneration;
    players.clear();
    panel.open = false;
    select.replaceChildren(new Option('Обычный вид мастера',''));
    select.disabled = true;
    stopPreview();
  }
  panel.addEventListener('toggle', () => { if (panel.open) loadPlayers(); });
  select.addEventListener('change', () => { selectPlayer(select.value); if (selected && !retry.hidden) return; panel.open = false; });
  retry.addEventListener('click', () => { if (selected) selectPlayer(selected); else loadPlayers(); });
  exit.addEventListener('click', () => {stopPreview();panel.open = false;summary.focus();});
  window.addEventListener('ll:auth-state', syncAccount);
  window.addEventListener('hashchange', () => {
    if (currentView === 'map') return;
    panel.open = false;
    ++directoryGeneration;
    stopPreview();
  });
  window.LLMapPreview = { uid: selectedUid, canSeeRecon, markers: () => (selectedUid() ? markers : []) };
  syncAccount();
}());
