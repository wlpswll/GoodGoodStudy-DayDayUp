/* 英语跟读播放页。分组和断点在 catalog.js / progress.js，这里只绑定页面。 */
(function () {
  var catalog = window.EnglishCatalog;
  var progressApi = window.EnglishProgress;
  var platform = window.EnglishPlatform;
  var state = {
    items: [],
    groups: [],
    current: null,
    rate: progressApi.DEFAULT_RATE,
    playMode: progressApi.DEFAULT_PLAY_MODE,
    storage: platform.createStorage(),
    pendingSeek: null,
    scrubbing: false,
    writingSeek: false,
    maxWindow: false,
    usingFullscreen: false,
    leaveRequested: false,
    collapsed: {},
    scrubTime: null,
    seekAttempts: 0,
    restored: false,
    catalogOpen: false,
    listView: 'list',
    lastWrite: 0,
    autoplayPending: false,
    switchingSource: false
  };
  var VIEW_MODE_KEY = 'english-catalog-view-v1';
  var ENGLISH_CDN = 'https://goodgoodstudy-daydayup.pages.dev/english';
  var frameCoverCache = {};
  var frameCoverPending = {};
  var el = {};

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function closest(node, selector) {
    while (node && node.nodeType === 1) {
      if (node.matches && node.matches(selector)) return node;
      node = node.parentNode;
    }
    return null;
  }
  function withSC(url) {
    return window.__withSC ? window.__withSC(url) : url;
  }
  function activeMedia() {
    return state.current && state.current.kind === 'video' ? el.video : el.audio;
  }
  function kindQueue() {
    if (!state.current) return [];
    return catalog.flattenKind(state.groups, state.current.kind);
  }
  function findById(id) {
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].id === id) return state.items[i];
    }
    return null;
  }

  function cache() {
    ['library', 'player', 'loading', 'libraryList', 'librarySearch', 'catalogList', 'catalogSearch',
      'catalog', 'catalogBtn', 'closeCatalog', 'catCount', 'viewToggle', 'homeBtn', 'counter', 'stage', 'video',
      'audio', 'playBtn', 'prevBtn', 'nextBtn', 'seek', 'curTime', 'durTime', 'modeBtn', 'speedBtn', 'speedMenu',
      'speedWrap', 'maxBtn', 'nowTitle', 'nowFolder', 'nowKind', 'resumeHint', 'mediaError', 'offlineHint', 'mediaLoader', 'resumeCard',
      'resumeTitle', 'resumeTime', 'libSub'].forEach(function (id) {
      el[id] = $(id);
    });
    el.audio = document.createElement('audio');
    el.audio.id = 'audio';
    el.audio.setAttribute('preload', 'metadata');
    el.audio.setAttribute('playsinline', '');
    el.audio.setAttribute('webkit-playsinline', '');
    /* 部分课源 CDN 会校验 Referer；不带 referer 才能拉到媒体。 */
    el.audio.setAttribute('referrerpolicy', 'no-referrer');
    el.audio.referrerPolicy = 'no-referrer';
    el.audio.style.display = 'none';
    document.body.appendChild(el.audio);
    el.video.playsInline = true;
    el.video.setAttribute('referrerpolicy', 'no-referrer');
    el.video.referrerPolicy = 'no-referrer';
  }

  function showLibrary() {
    el.player.classList.remove('active');
    el.library.classList.add('active');
    closeCatalog();
    updateResumeCard();
  }
  function showPlayer() {
    el.library.classList.remove('active');
    el.player.classList.add('active');
  }

  function foldKey(kind, folder) {
    return kind + '/' + folder;
  }
  function normalizeViewMode(mode) {
    return mode === 'card' ? 'card' : 'list';
  }
  function readViewMode() {
    try {
      return normalizeViewMode(state.storage.get(VIEW_MODE_KEY));
    } catch (err) {
      return 'list';
    }
  }
  function writeViewMode(mode) {
    state.listView = normalizeViewMode(mode);
    try { state.storage.set(VIEW_MODE_KEY, state.listView); } catch (err) { /* 忽略存储失败 */ }
    applyViewMode();
  }
  function applyViewMode() {
    var mode = normalizeViewMode(state.listView);
    state.listView = mode;
    if (el.catalog) el.catalog.setAttribute('data-view', mode);
    if (el.library) el.library.setAttribute('data-view', mode);
    if (el.libraryList) el.libraryList.setAttribute('data-view', mode);
    if (el.catalogList) el.catalogList.setAttribute('data-view', mode);
    if (el.viewToggle) {
      var buttons = el.viewToggle.querySelectorAll('[data-view]');
      for (var i = 0; i < buttons.length; i++) {
        var active = buttons[i].getAttribute('data-view') === mode;
        buttons[i].classList.toggle('is-active', active);
        buttons[i].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }
  }
  function itemDurationLabel(item) {
    var seconds = Number(item && item.duration);
    if (isFinite(seconds) && seconds > 0) return progressApi.formatClock(seconds);
    return String(item && item.ext || '').toUpperCase() || 'MEDIA';
  }
  function resolveCoverUrl(item) {
    if (!item) return '';
    if (frameCoverCache[item.id]) return frameCoverCache[item.id];
    var cover = String(item.cover || '');
    if (!cover) return '';
    if (/^https?:\/\//i.test(cover) || cover.indexOf('blob:') === 0 || cover.indexOf('data:') === 0) {
      return cover;
    }
    return withSC(catalog.resolveSrc({ src: cover }, ''));
  }
  /* 无静态封面时，用同页可访问的本地/远端视频抽一帧做封面。 */
  function frameSourceFor(item) {
    if (!item || item.kind !== 'video') return '';
    var id = String(item.id || '');
    if (id && !/^https?:\/\//i.test(id)) return withSC(catalog.resolveSrc({ src: id }, ''));
    var src = String(item.src || '');
    if (!src) return '';
    if (/^https?:\/\//i.test(src)) return src;
    return withSC(catalog.resolveSrc(item, ''));
  }
  function captureFrameCover(item, img) {
    if (!item || !img || frameCoverCache[item.id] || frameCoverPending[item.id]) return;
    var source = frameSourceFor(item);
    if (!source) return;
    frameCoverPending[item.id] = true;
    var video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.setAttribute('crossorigin', 'anonymous');
    var cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      delete frameCoverPending[item.id];
      try { video.removeAttribute('src'); video.load(); } catch (err) { /* ignore */ }
    }
    function fail() {
      cleanup();
    }
    function done() {
      try {
        var canvas = document.createElement('canvas');
        var width = video.videoWidth || 480;
        var height = video.videoHeight || 640;
        if (!width || !height) { fail(); return; }
        canvas.width = Math.min(480, width);
        canvas.height = Math.round(canvas.width * height / width);
        var ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        var url = canvas.toDataURL('image/jpeg', 0.72);
        frameCoverCache[item.id] = url;
        img.src = url;
        img.hidden = false;
        var cover = closest(img, '.cat-card-cover');
        if (cover) cover.classList.add('has-cover');
      } catch (err) {
        fail();
        return;
      }
      cleanup();
    }
    video.addEventListener('loadeddata', function () {
      try {
        if (video.readyState >= 2) {
          if (video.currentTime < 0.2) video.currentTime = Math.min(0.8, (video.duration || 1) * 0.05);
          else done();
        }
      } catch (err) { fail(); }
    }, { once: true });
    video.addEventListener('seeked', function () { done(); }, { once: true });
    video.addEventListener('error', fail, { once: true });
    setTimeout(fail, 8000);
    video.src = source;
  }
  function hydrateCardCovers(container) {
    if (!container) return;
    var images = container.querySelectorAll('.cat-card-img[data-frame="1"]');
    for (var i = 0; i < images.length; i++) {
      var img = images[i];
      var id = img.getAttribute('data-id');
      var item = findById(id);
      if (!item) continue;
      if (frameCoverCache[item.id]) {
        img.src = frameCoverCache[item.id];
        img.hidden = false;
        var cover = closest(img, '.cat-card-cover');
        if (cover) cover.classList.add('has-cover');
        continue;
      }
      captureFrameCover(item, img);
    }
  }
  function renderItemButton(item, useCard) {
    var current = state.current && state.current.id === item.id ? ' current' : '';
    if (useCard && item.kind === 'video') {
      var coverUrl = resolveCoverUrl(item);
      var coverClass = 'cat-card-cover tone-' + catalog.coverTone(item.id || item.title) + (coverUrl ? ' has-cover' : '');
      var cover = '<img class="cat-card-img" alt=""' +
        (coverUrl ? ' src="' + esc(coverUrl) + '"' : ' hidden data-frame="1" data-id="' + esc(item.id) + '"') + '>';
      return '<button type="button" class="cat-card' + current + '" data-id="' + esc(item.id) + '">' +
        '<span class="' + coverClass + '">' +
        cover +
        '<span class="cat-card-glyph" aria-hidden="true">' + esc(catalog.coverGlyph(item.title)) + '</span>' +
        '<span class="cat-card-play" aria-hidden="true"></span></span>' +
        '<span class="cat-card-foot"><span class="t">' + esc(item.title) + '</span>' +
        '<span class="a">' + esc(itemDurationLabel(item)) + '</span></span></button>';
    }
    return '<button type="button" class="cat-item' + current + '" data-id="' + esc(item.id) + '">' +
      '<span class="badge">' + (item.kind === 'video' ? '视频' : '音频') + '</span>' +
      '<span class="meta"><span class="t">' + esc(item.title) + '</span>' +
      '<span class="a">' + esc(itemDurationLabel(item)) + '</span></span></button>';
  }
  function renderList(container, query) {
    var html = '';
    var searching = !!String(query || '').trim();
    var useCard = state.listView === 'card';
    state.groups.forEach(function (group) {
      var foldersHtml = '';
      var visible = 0;
      group.folders.forEach(function (folder) {
        var items = folder.items.filter(function (item) {
          return catalog.matchesQuery(item, query);
        });
        if (!items.length) return;
        visible += items.length;
        var key = foldKey(group.kind, folder.name);
        var folded = !searching && !!state.collapsed[key];
        var gridClass = useCard && group.kind === 'video' ? 'cat-grid is-cards' : 'cat-grid';
        foldersHtml += '<div class="cat-group' + (folded ? ' is-folded' : '') + '">' +
          '<button type="button" class="cat-fold" data-fold="' + esc(key) + '" aria-expanded="' + (folded ? 'false' : 'true') + '">' +
          '<span>' + esc(folder.name) + '</span>' +
          '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>' +
          '<div class="' + gridClass + '">';
        items.forEach(function (item) {
          foldersHtml += renderItemButton(item, useCard);
        });
        foldersHtml += '</div></div>';
      });
      if (!visible) return;
      html += '<section class="kind-block" data-kind="' + group.kind + '"><h3>' + esc(group.label) +
        ' <em>' + visible + '</em></h3>' + foldersHtml + '</section>';
    });
    container.innerHTML = html || '<div class="cat-empty">没有找到相关内容</div>';
    if (useCard) hydrateCardCovers(container);
  }
  function renderLists() {
    applyViewMode();
    var libraryTop = el.libraryList.scrollTop;
    var catalogTop = el.catalogList.scrollTop;
    renderList(el.libraryList, el.librarySearch.value);
    renderList(el.catalogList, el.catalogSearch.value);
    el.libraryList.scrollTop = libraryTop;
    el.catalogList.scrollTop = catalogTop;
  }

  function saveTime() {
    if (state.reportZero) return 0;
    if (state.scrubbing && Number.isFinite(state.scrubTime)) return state.scrubTime;
    if (state.pendingSeek != null) return state.pendingSeek;
    try {
      var time = activeMedia().currentTime;
      return isFinite(time) && time > 0 ? time : 0;
    } catch (err) { return 0; }
  }
  function saveNow(force) {
    if (!state.current) return;
    var now = Date.now();
    if (!force && now - state.lastWrite < 1000) return;
    state.lastWrite = now;
    progressApi.writeProgress(state.storage, progressApi.createSnapshot(state.current, saveTime(), state.rate, now, state.playMode));
    updateResumeCard();
  }
  function updateResumeCard() {
    var saved = progressApi.readProgress(state.storage);
    var resume = progressApi.resolveResume(saved, state.items);
    if (!resume || !resume.media) {
      el.resumeCard.hidden = true;
      return;
    }
    el.resumeCard.hidden = false;
    el.resumeTitle.textContent = resume.media.title;
    el.resumeTime.textContent = progressApi.formatClock(resume.currentTime);
  }

  function clearError() {
    el.mediaError.hidden = true;
    el.mediaError.textContent = '';
  }
  function showOffline(text) {
    if (!el.offlineHint) return;
    el.offlineHint.hidden = !text;
    el.offlineHint.textContent = text || '';
  }
  function primaryRemoteUrl(item) {
    var sources = catalog.playSources(item, ENGLISH_CDN);
    for (var i = 0; i < sources.length; i++) {
      if (/^https?:\/\//i.test(sources[i])) return sources[i];
    }
    return sources[0] || '';
  }
  function retainCurrent() {
    if (!window.OfflineMedia || !state.current) return;
    var remote = withSC(primaryRemoteUrl(state.current));
    if (!remote) return;
    window.OfflineMedia.retain(remote, {
      id: remote,
      app: 'english',
      kind: state.current.kind
    }).then(function (saved) {
      if (saved) showOffline('已保存到本机，断网后仍可播放');
    });
  }
  function showError(message) {
    el.mediaError.hidden = false;
    el.mediaError.textContent = message;
  }
  function setMediaLoading(loading) {
    var active = Boolean(loading && state.current);
    el.stage.classList.toggle('is-loading', active);
    el.stage.setAttribute('aria-busy', active ? 'true' : 'false');
    el.mediaLoader.hidden = !active;
  }
  function setPlaying(playing) {
    el.playBtn.classList.toggle('playing', playing);
    el.stage.classList.toggle('playing', playing);
    el.playBtn.setAttribute('aria-label', playing ? '暂停' : '播放');
  }
  function updateProgress(forced) {
    var media = activeMedia();
    var duration = media.duration || 0;
    if (state.scrubbing && forced == null) {
      el.durTime.textContent = progressApi.formatClock(duration);
      return;
    }
    var time = forced != null ? forced : (media.currentTime || 0);
    var max = isFinite(duration) && duration > 0 ? duration : 100;
    state.writingSeek = true;
    if (Number(el.seek.max) !== max) el.seek.max = max;
    el.seek.value = time;
    setTimeout(function () { state.writingSeek = false; }, 0);
    el.seek.style.setProperty('--pct', (duration ? (time / duration * 100) : 0) + '%');
    el.curTime.textContent = progressApi.formatClock(time);
    el.durTime.textContent = progressApi.formatClock(duration);
  }
  function updateNav() {
    var queue = kindQueue();
    var index = -1;
    for (var i = 0; i < queue.length; i++) {
      if (state.current && queue[i].id === state.current.id) index = i;
    }
    var label = state.current && state.current.kind === 'video' ? '视频' : '音频';
    el.counter.textContent = label + ' ' + (index + 1) + ' / ' + queue.length;
    var loopOrRandom = state.playMode !== 'sequence' && queue.length > 1;
    el.prevBtn.disabled = !loopOrRandom && index <= 0;
    el.nextBtn.disabled = !loopOrRandom && (index < 0 || index >= queue.length - 1);
  }
  function renderMeta(item) {
    el.nowKind.textContent = item.kind === 'video' ? '视频' : '音频';
    el.nowTitle.textContent = item.title;
    el.nowFolder.textContent = item.folder;
    el.resumeHint.hidden = !state.restored;
    updateMaxButton();
  }

  function fullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.webkitCurrentFullScreenElement || null;
  }
  function updateMaxButton() {
    var video = !!(state.current && state.current.kind === 'video');
    el.maxBtn.hidden = !video;
    el.maxBtn.setAttribute('aria-pressed', state.maxWindow ? 'true' : 'false');
    el.maxBtn.setAttribute('aria-label', state.maxWindow ? '退出全屏' : '全屏');
  }
  function nativeVideoFullscreen() {
    var ua = navigator.userAgent || '';
    var touchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return (/iPhone|iPad|iPod/.test(ua) || touchMac) && typeof el.video.webkitEnterFullscreen === 'function';
  }
  function enterMax() {
    if (!state.current || state.current.kind !== 'video') return;
    closeCatalog();
    if (nativeVideoFullscreen()) {
      try {
        el.video.webkitEnterFullscreen();
        return;
      } catch (err) { /* 继续尝试标准全屏 */ }
    }
    var target = el.player;
    var request = target.requestFullscreen || target.webkitRequestFullscreen || target.webkitRequestFullScreen;
    state.maxWindow = true;
    el.player.classList.add('is-max');
    updateMaxButton();
    if (!request) return;
    var pending;
    try { pending = request.call(target); } catch (err) { pending = null; }
    if (pending && pending.then) {
      pending.then(function () { state.usingFullscreen = true; }).catch(function () {
        state.usingFullscreen = false;
      });
    }
  }
  function finishExit() {
    state.leaveRequested = false;
    state.maxWindow = false;
    state.usingFullscreen = false;
    el.player.classList.remove('is-max');
    updateMaxButton();
  }
  function exitMax() {
    if (!state.maxWindow && !fullscreenElement()) {
      updateMaxButton();
      return;
    }
    state.leaveRequested = true;
    state.maxWindow = false;
    state.usingFullscreen = false;
    el.player.classList.remove('is-max');
    updateMaxButton();
    var exit = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
    if (exit) {
      try {
        var pending = exit.call(document);
        if (pending && pending.then) {
          pending.then(function () {
            if (!fullscreenElement()) finishExit();
          }).catch(function () {
            if (!fullscreenElement()) finishExit();
          });
        }
      } catch (err) { /* 系统全屏退出失败时仍还原页面布局 */ }
    }
    if (el.video.webkitExitFullscreen) {
      try { el.video.webkitExitFullscreen(); } catch (err) { /* 视频自己的全屏可能已经结束 */ }
    }
    if (!fullscreenElement()) finishExit();
  }
  function toggleMax() {
    if (state.maxWindow || fullscreenElement()) exitMax();
    else enterMax();
  }
  function onFullscreenChange() {
    if (state.leaveRequested) {
      if (!fullscreenElement()) finishExit();
      return;
    }
    if (fullscreenElement()) {
      state.usingFullscreen = true;
      state.maxWindow = true;
      el.player.classList.add('is-max');
    } else if (state.usingFullscreen) {
      state.usingFullscreen = false;
      state.maxWindow = false;
      el.player.classList.remove('is-max');
    }
    updateMaxButton();
  }

  function seekableHas(media, time) {
    var ranges = media.seekable;
    if (!ranges || !ranges.length) return media.readyState >= 1;
    for (var i = 0; i < ranges.length; i++) {
      if (time >= ranges.start(i) - 0.05 && time <= ranges.end(i) + 0.35) return true;
    }
    return false;
  }
  var applyingSeek = false;
  function applyPendingSeek() {
    if (applyingSeek || state.pendingSeek == null || state.scrubbing || !state.current) return;
    var media = activeMedia();
    if (media.seeking) return;
    var duration = media.duration;
    if (!isFinite(duration) || duration <= 0) return;
    var time = progressApi.clampResumeTime(state.pendingSeek, duration);
    if (time <= 0.2) {
      state.pendingSeek = null;
      state.seekAttempts = 0;
      state.reportZero = true;
      saveNow(true);
      state.reportZero = false;
      updateProgress(0);
      return;
    }
    if (Math.abs((media.currentTime || 0) - time) <= 0.5) {
      state.pendingSeek = null;
      state.seekAttempts = 0;
      updateProgress();
      if (state.restored) el.resumeHint.hidden = false;
      return;
    }
    if (!seekableHas(media, time) || state.seekAttempts > 12) return;
    state.seekAttempts += 1;
    applyingSeek = true;
    try { media.currentTime = time; } catch (err) { /* 等下一次 progress 再试 */ }
    applyingSeek = false;
  }

  function loadSource(item, seekTime, autoplay) {
    var media = item.kind === 'video' ? el.video : el.audio;
    var other = item.kind === 'video' ? el.audio : el.video;
    try { other.pause(); } catch (err) { /* 另一路可能还没有地址 */ }
    other.removeAttribute('src');
    try { other.load(); } catch (err) { /* 清空失败时忽略 */ }
    state.pendingSeek = seekTime > 0.2 ? seekTime : null;
    state.seekAttempts = 0;
    state.autoplayPending = !!autoplay;
    state.switchingSource = false;
    el.stage.classList.toggle('is-video', item.kind === 'video');
    el.stage.classList.toggle('is-audio', item.kind === 'audio');
    clearError();
    setMediaLoading(true);
    setPlaying(false);
    media.playbackRate = state.rate;
    state.playSources = catalog.playSources(item, ENGLISH_CDN).map(withSC);
    state.playSourceIndex = 0;
    var remote = state.playSources[0] || '';
    state.loadToken = (state.loadToken || 0) + 1;
    var token = state.loadToken;
    var known = remote && window.OfflineMedia && window.OfflineMedia.has(remote);
    var apply = function (src, cached) {
      if (token !== state.loadToken) return;
      showOffline(cached ? '正在使用本机缓存' : '');
      if (media.getAttribute('src') === src) {
        if (state.autoplayPending && media.paused) tryPlay();
        return;
      }
      media.src = src;
      try { media.load(); } catch (err) { /* 部分浏览器在赋值 src 时已经开始加载 */ }
      if (state.autoplayPending) tryPlay();
    };
    if (!remote) {
      setMediaLoading(false);
      state.autoplayPending = false;
      showError('没有可播放的地址');
      return;
    }
    if (!known) {
      media.src = remote;
      try { media.load(); } catch (err) { /* 先用网络地址，保证点击手势里能开始播放 */ }
      if (state.autoplayPending) tryPlay();
    }
    if (window.OfflineMedia) {
      window.OfflineMedia.resolve(remote).then(function (src) {
        apply(src, src !== remote);
      }).catch(function () { apply(remote, false); });
    } else if (known) {
      apply(remote, false);
    }
  }
  function advancePlaySource() {
    var sources = state.playSources || [];
    var next = (state.playSourceIndex || 0) + 1;
    if (!state.current || next >= sources.length) return false;
    state.playSourceIndex = next;
    state.switchingSource = true;
    state.autoplayPending = true;
    var media = activeMedia();
    var src = sources[next];
    clearError();
    setMediaLoading(true);
    /* 静默换源，避免一上来就打扰；真正播起来后提示会清掉。 */
    showOffline('');
    media.src = src;
    try { media.load(); } catch (err) { /* ignore */ }
    return true;
  }

  function openItem(item, options) {
    var opts = options || {};
    var same = state.current && state.current.id === item.id && activeMedia().getAttribute('src');
    if (state.current && state.current.id !== item.id) saveNow(true);
    state.reportZero = false;
    var seekTime = opts.seekTime;
    if (seekTime == null) seekTime = progressApi.timeFor(progressApi.readProgress(state.storage), item.id);
    state.current = item;
    state.restored = Number(seekTime) > 0.2 && (!!opts.restored || opts.seekTime == null);
    showPlayer();
    renderMeta(item);
    if (!same) loadSource(item, seekTime || 0, !!opts.autoplay);
    else if (opts.seekTime != null) {
      state.pendingSeek = opts.seekTime;
      applyPendingSeek();
    }
    updateNav();
    renderLists();
    closeCatalog();
    closeSpeed();
    if (!item || item.kind !== 'video') exitMax();
    else updateMaxButton();
    if (opts.autoplay && same) tryPlay();
    saveNow(true);
    if (!opts.fromRoute) setLessonHash(item.id);
  }

  function setLessonHash(id) {
    var nextId = id ? String(id) : '';
    var current = catalog.parseLessonHash(location.hash);
    if (nextId && current.id === nextId) return;
    if (!nextId && (location.hash === '#/' || location.hash === '#')) return;
    var path = catalog.lessonHash(nextId);
    try { history.pushState(null, '', location.pathname + location.search + path); }
    catch (err) { location.hash = path; }
  }

  function route() {
    if (!state.items.length) return;
    var parsed = catalog.parseLessonHash(location.hash);
    if (parsed.type === 'item') {
      var item = catalog.findLesson(state.items, parsed.id);
      if (item) {
        if (state.current && state.current.id === item.id) return;
        var time = progressApi.timeFor(progressApi.readProgress(state.storage), item.id);
        openItem(item, {
          seekTime: time,
          restored: time > 0.2,
          autoplay: false,
          fromRoute: true
        });
        return;
      }
    }
    if (state.current) {
      saveNow(true);
      try { activeMedia().pause(); } catch (err) { /* 尚未加载 */ }
      exitMax();
    }
    showLibrary();
  }

  function step(delta, fromEnded) {
    var queue = kindQueue();
    if (!queue.length || !state.current) return;
    var index = -1;
    for (var i = 0; i < queue.length; i++) {
      if (queue[i].id === state.current.id) index = i;
    }
    var reason = fromEnded ? 'ended' : (delta < 0 ? 'prev' : 'next');
    var decision = progressApi.pickNextIndex(index, queue.length, state.playMode, reason);
    if (decision.index < 0) {
      if (fromEnded) {
        try { activeMedia().currentTime = 0; } catch (err) {}
        updateProgress(0);
      }
      return;
    }
    if (decision.replay) {
      var media = activeMedia();
      try { media.currentTime = 0; } catch (err) {}
      tryPlay();
      return;
    }
    var next = queue[decision.index];
    if (next) openItem(next, { seekTime: fromEnded ? 0 : undefined, autoplay: fromEnded ? true : !activeMedia().paused });
  }
  function applyPlayMode(mode, persist) {
    state.playMode = progressApi.normalizePlayMode(mode);
    if (el.modeBtn) {
      var label = progressApi.formatPlayMode(state.playMode);
      el.modeBtn.setAttribute('data-mode', state.playMode);
      el.modeBtn.setAttribute('aria-label', '播放模式：' + label);
      el.modeBtn.setAttribute('title', label);
      el.modeBtn.classList.toggle('active', state.playMode !== 'sequence');
    }
    updateNav();
    if (persist) saveNow(true);
  }
  function tryPlay() {
    var media = activeMedia();
    if (!media) return;
    var pending = media.play();
    if (pending && pending.catch) {
      pending.catch(function (err) {
        var name = err && err.name;
        if (name === 'AbortError') return;
        if (state.switchingSource || state.autoplayPending) return;
        showError('没能开始播放，请再按一次播放');
      });
    }
  }
  function maybeResumeAfterReady() {
    if (!state.autoplayPending) return;
    var media = activeMedia();
    if (!media || !media.paused) {
      if (media && !media.paused) {
        state.autoplayPending = false;
        state.switchingSource = false;
      }
      return;
    }
    tryPlay();
  }
  function togglePlay() {
    if (!state.current) return;
    if (activeMedia().paused) tryPlay();
    else activeMedia().pause();
  }

  function applyRate(rate, persist) {
    state.rate = progressApi.normalizeRate(rate);
    el.audio.playbackRate = state.rate;
    el.video.playbackRate = state.rate;
    el.speedBtn.textContent = progressApi.formatRate(state.rate);
    el.speedBtn.classList.toggle('active', state.rate !== 1);
    el.speedBtn.setAttribute('aria-label', '选择倍速，当前 ' + state.rate + ' 倍');
    var buttons = el.speedMenu.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-selected', Number(buttons[i].getAttribute('data-rate')) === state.rate ? 'true' : 'false');
    }
    if (persist) saveNow(true);
  }
  function closeSpeed() {
    el.speedMenu.hidden = true;
    el.speedBtn.setAttribute('aria-expanded', 'false');
  }
  function toggleSpeed() {
    var open = el.speedMenu.hidden;
    el.speedMenu.hidden = !open;
    el.speedBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function ensureCurrentFolderOpen() {
    if (!state.current) return;
    var key = foldKey(state.current.kind, state.current.folder);
    if (state.collapsed[key]) delete state.collapsed[key];
  }
  function scrollCatalogToCurrent() {
    if (!state.current || !el.catalogList) return;
    var target = el.catalogList.querySelector('.cat-card.current, .cat-item.current');
    if (!target) {
      var nodes = el.catalogList.querySelectorAll('[data-id]');
      var want = String(state.current.id);
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].getAttribute('data-id') === want) {
          target = nodes[i];
          break;
        }
      }
    }
    if (!target || typeof target.scrollIntoView !== 'function') return;
    try {
      target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
    } catch (err) {
      target.scrollIntoView(true);
    }
  }
  function openCatalog() {
    state.catalogOpen = true;
    el.catalog.classList.add('open');
    el.catalog.setAttribute('aria-hidden', 'false');
    el.catalogSearch.value = '';
    ensureCurrentFolderOpen();
    renderLists();
    requestAnimationFrame(function () {
      scrollCatalogToCurrent();
      requestAnimationFrame(scrollCatalogToCurrent);
    });
  }
  function closeCatalog() {
    state.catalogOpen = false;
    el.catalog.classList.remove('open');
    el.catalog.setAttribute('aria-hidden', 'true');
  }

  function onMediaEvent(event, handler) {
    el.audio.addEventListener(event, function (ev) {
      if (!state.current || state.current.kind === 'video') return;
      handler(ev);
    });
    el.video.addEventListener(event, function (ev) {
      if (!state.current || state.current.kind !== 'video') return;
      handler(ev);
    });
  }

  function bindList(container) {
    container.addEventListener('click', function (event) {
      var fold = closest(event.target, '.cat-fold');
      if (fold) {
        var key = fold.getAttribute('data-fold');
        state.collapsed[key] = !state.collapsed[key];
        renderLists();
        return;
      }
      var button = closest(event.target, '.cat-item, .cat-card');
      if (!button) return;
      var item = findById(button.getAttribute('data-id'));
      if (item) openItem(item, { autoplay: true, restored: false });
    });
  }
  function finishScrub() {
    var time = state.scrubTime;
    state.scrubbing = false;
    state.scrubTime = null;
    if (!Number.isFinite(time) || !state.current) return;
    seekTo(time);
  }

  /* 拖动进度条只改 currentTime，保持当前播放地址。
   * 离线缓存由 play 事件后台写入，只用于下次打开时离线播放，不参与跳转。 */
  function seekTo(time) {
    if (!state.current) return;
    var media = activeMedia();
    if (!media) return;
    var now = Date.now();
    /* pointerup 与 change 会连着上报同一次拖动，合并成一次跳转 */
    if (state.lastSeek && state.lastSeek.time === time && now - state.lastSeek.at < 400) return;
    state.lastSeek = { time: time, at: now };
    state.pendingSeek = null;
    try { media.currentTime = time; } catch (err) { /* 极少数格式不支持时保持原位 */ }
    updateProgress(time);
    saveNow(true);
  }

  function bind() {
    progressApi.RATES.forEach(function (rate) {
      var button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'option');
      button.setAttribute('data-rate', String(rate));
      button.textContent = progressApi.formatRate(rate);
      button.addEventListener('click', function () {
        applyRate(rate, true);
        closeSpeed();
      });
      el.speedMenu.appendChild(button);
    });
    applyRate(state.rate, false);

    el.homeBtn.addEventListener('click', function () {
      saveNow(true);
      exitMax();
      try { activeMedia().pause(); } catch (err) { /* 尚未加载 */ }
      setLessonHash('');
      showLibrary();
    });
    el.maxBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      toggleMax();
    });
    el.resumeCard.addEventListener('click', function () {
      var resume = progressApi.resolveResume(progressApi.readProgress(state.storage), state.items);
      if (resume && resume.media) openItem(resume.media, { seekTime: resume.currentTime, restored: true, autoplay: true });
    });
    el.catalogBtn.addEventListener('click', openCatalog);
    el.closeCatalog.addEventListener('click', closeCatalog);
    el.catalog.addEventListener('click', function (event) {
      if (event.target === el.catalog) closeCatalog();
    });
    if (el.viewToggle) {
      el.viewToggle.addEventListener('click', function (event) {
        var button = closest(event.target, '[data-view]');
        if (!button) return;
        writeViewMode(button.getAttribute('data-view'));
        renderLists();
      });
    }
    el.librarySearch.addEventListener('input', renderLists);
    el.catalogSearch.addEventListener('input', renderLists);
    bindList(el.libraryList);
    bindList(el.catalogList);
    el.playBtn.addEventListener('click', togglePlay);
    el.stage.addEventListener('click', togglePlay);
    el.prevBtn.addEventListener('click', function () { step(-1); });
    el.nextBtn.addEventListener('click', function () { step(1); });
    if (el.modeBtn) {
      el.modeBtn.addEventListener('click', function () {
        applyPlayMode(progressApi.nextPlayMode(state.playMode), true);
      });
    }
    el.speedBtn.addEventListener('click', function (event) {
      event.stopPropagation();
      toggleSpeed();
    });
    document.addEventListener('click', function (event) {
      if (!el.speedWrap.contains(event.target)) closeSpeed();
    });

    el.seek.addEventListener('pointerdown', function () { state.scrubbing = true; });
    el.seek.addEventListener('input', function (event) {
      if (state.writingSeek) return;
      var media = activeMedia();
      var duration = media.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      var time = parseFloat(el.seek.value);
      if (!Number.isFinite(time)) return;
      el.curTime.textContent = progressApi.formatClock(time);
      el.seek.style.setProperty('--pct', (time / duration * 100) + '%');
      if (!state.scrubbing) {
        state.pendingSeek = time;
        try { media.currentTime = time; } catch (err) { /* 键盘跳转失败时保持原位 */ }
        saveNow(true);
        return;
      }
      state.scrubTime = time;
      state.pendingSeek = null;
    });
    ['pointerup', 'pointercancel', 'touchend', 'mouseup'].forEach(function (name) {
      el.seek.addEventListener(name, finishScrub);
    });
    el.seek.addEventListener('change', function (event) {
      if (state.scrubbing) return;
      if (state.writingSeek) return;
      var media = activeMedia();
      var duration = media.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      var time = parseFloat(el.seek.value);
      if (!Number.isFinite(time)) return;
      seekTo(time);
    });

    onMediaEvent('loadedmetadata', function () {
      activeMedia().playbackRate = state.rate;
      applyPendingSeek();
      updateProgress();
    });
    onMediaEvent('loadstart', function () {
      setMediaLoading(true);
    });
    onMediaEvent('canplay', function () {
      setMediaLoading(false);
      applyPendingSeek();
    });
    onMediaEvent('waiting', function () {
      setMediaLoading(true);
    });
    onMediaEvent('progress', applyPendingSeek);
    onMediaEvent('timeupdate', function () {
      if (!state.scrubbing) updateProgress();
      saveNow(false);
    });
    onMediaEvent('seeked', function () {
      applyPendingSeek();
      saveNow(true);
    });
    onMediaEvent('loadeddata', maybeResumeAfterReady);
    onMediaEvent('canplay', maybeResumeAfterReady);
    onMediaEvent('play', function () {
      state.restored = false;
      state.autoplayPending = false;
      state.switchingSource = false;
      el.resumeHint.hidden = true;
      clearError();
      setMediaLoading(false);
      setPlaying(true);
      retainCurrent();
    });
    onMediaEvent('pause', function () {
      setPlaying(false);
      saveNow(true);
    });
    onMediaEvent('ended', function () {
      setPlaying(false);
      updateProgress(0);
      state.reportZero = true;
      saveNow(true);
      step(1, true);
      state.reportZero = false;
    });
    onMediaEvent('error', function () {
      if (advancePlaySource()) return;
      setMediaLoading(false);
      showError('这个格式当前浏览器播不了，可以换一个课，或换用支持该格式的环境');
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') saveNow(true);
    });
    window.addEventListener('pagehide', function () { saveNow(true); });
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    el.video.addEventListener('webkitbeginfullscreen', function () {
      state.usingFullscreen = true;
      state.maxWindow = true;
      el.player.classList.add('is-max');
      updateMaxButton();
    });
    el.video.addEventListener('webkitendfullscreen', function () {
      state.usingFullscreen = false;
      state.maxWindow = false;
      el.player.classList.remove('is-max');
      updateMaxButton();
    });
    document.addEventListener('keydown', function (event) {
      var tag = event.target && event.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (event.key === 'Escape' && state.maxWindow) {
        exitMax();
        return;
      }
      if (state.catalogOpen && event.key === 'Escape') {
        closeCatalog();
        return;
      }
      if (state.catalogOpen || !el.player.classList.contains('active')) return;
      if (event.key === ' ') {
        event.preventDefault();
        togglePlay();
      } else if (event.key === 'ArrowLeft') step(-1);
      else if (event.key === 'ArrowRight') step(1);
    });

    var routeQueued = false;
    function queueRoute() {
      if (routeQueued) return;
      routeQueued = true;
      setTimeout(function () {
        routeQueued = false;
        route();
      }, 0);
    }
    window.addEventListener('popstate', queueRoute);
    window.addEventListener('hashchange', queueRoute);
    function warm() {
      try { el.audio.load(); el.video.load(); } catch (err) { /* 预热失败不影响点播 */ }
    }
    if (window.WeixinJSBridge) warm();
    else document.addEventListener('WeixinJSBridgeReady', warm, false);
  }

  function boot(data) {
    state.listView = readViewMode();
    applyViewMode();
    state.items = data.items || [];
    state.groups = catalog.groupCatalog(state.items);
    var videos = 0;
    var audios = 0;
    state.items.forEach(function (item) {
      if (item.kind === 'video') videos += 1;
      else if (item.kind === 'audio') audios += 1;
    });
    el.libSub.textContent = '共 ' + state.items.length + ' 个 · 视频 ' + videos + ' · 音频 ' + audios;
    el.catCount.textContent = state.items.length + ' 个';
    var saved = progressApi.readProgress(state.storage);
    var resume = progressApi.resolveResume(saved, state.items);
    state.rate = resume ? resume.playbackRate : progressApi.DEFAULT_RATE;
    state.playMode = resume ? resume.playMode : progressApi.DEFAULT_PLAY_MODE;
    applyRate(state.rate, false);
    applyPlayMode(state.playMode, false);
    renderLists();
    updateResumeCard();
    var parsed = catalog.parseLessonHash(location.hash);
    var linked = parsed.type === 'item' ? catalog.findLesson(state.items, parsed.id) : null;
    if (linked) {
      var linkedTime = progressApi.timeFor(saved, linked.id);
      openItem(linked, { seekTime: linkedTime, restored: linkedTime > 0.2, autoplay: false, fromRoute: true });
    } else if (!location.hash || location.hash === '#') {
      if (resume && resume.media) {
        openItem(resume.media, { seekTime: resume.currentTime, restored: true, autoplay: false });
      }
    }
    el.loading.classList.add('hide');
  }

  function fail(message) {
    el.loading.innerHTML = '<div class="loading-inner">' + esc(message) +
      '<br><span style="font-size:12px;letter-spacing:0">请用本地网页服务打开 english/index.html</span></div>';
  }

  function init() {
    if (!catalog || !progressApi || !platform) {
      fail('播放脚本不完整');
      return;
    }
    cache();
    bind();
    fetch(withSC('data/media.json')).then(function (response) {
      if (!response.ok) throw new Error('清单没有读到');
      return response.json();
    }).then(boot).catch(function (err) {
      fail(err && err.message ? err.message : '清单没有读到');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
