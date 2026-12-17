/* 媒体清单分组。浏览器、Node 测试和小程序共用，不依赖页面。 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EnglishCatalog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var AUDIO_EXTS = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus', 'weba'];
  var VIDEO_EXTS = ['mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv'];

  function extOf(name) {
    var base = String(name || '').split('/').pop();
    var match = base.match(/\.([^.]+)$/);
    return match ? match[1].toLowerCase() : '';
  }

  function kindFromName(name) {
    var ext = extOf(name);
    if (VIDEO_EXTS.indexOf(ext) >= 0) return 'video';
    if (AUDIO_EXTS.indexOf(ext) >= 0) return 'audio';
    return null;
  }

  function naturalCompare(a, b) {
    var re = /(\d+)|(\D+)/g;
    var left = String(a == null ? '' : a).match(re) || [];
    var right = String(b == null ? '' : b).match(re) || [];
    var count = Math.max(left.length, right.length);
    for (var i = 0; i < count; i++) {
      var x = left[i] || '';
      var y = right[i] || '';
      var xNum = /^\d+$/.test(x);
      var yNum = /^\d+$/.test(y);
      if (xNum && yNum) {
        var diff = parseInt(x, 10) - parseInt(y, 10);
        if (diff) return diff;
      } else {
        var text = x.localeCompare(y, 'zh');
        if (text) return text;
      }
    }
    return 0;
  }

  /* 指定分组沉底；未列出的按自然序排在前面。 */
  var FOLDER_ORDER_LAST = {
    '小学英语一年级上册口语': 1
  };

  function folderRank(name) {
    var key = String(name || '');
    return FOLDER_ORDER_LAST[key] || 0;
  }

  function compareFolderName(a, b) {
    var rank = folderRank(a) - folderRank(b);
    if (rank) return rank;
    return naturalCompare(a, b);
  }

  function groupCatalog(items) {
    var kinds = [
      { kind: 'video', label: '视频' },
      { kind: 'audio', label: '音频' }
    ];
    return kinds.map(function (meta) {
      var list = (items || []).filter(function (item) {
        return item && item.kind === meta.kind;
      }).slice().sort(function (a, b) {
        var folder = compareFolderName(a.folder, b.folder);
        if (folder) return folder;
        return naturalCompare(a.title, b.title);
      });
      var folders = [];
      var seen = {};
      list.forEach(function (item) {
        var name = item.folder || '未分类';
        if (!seen[name]) {
          seen[name] = { name: name, items: [] };
          folders.push(seen[name]);
        }
        seen[name].items.push(item);
      });
      folders.sort(function (a, b) {
        return compareFolderName(a.name, b.name);
      });
      return { kind: meta.kind, label: meta.label, count: list.length, folders: folders };
    }).filter(function (group) { return group.count > 0; });
  }

  function flattenKind(groups, kind) {
    var list = [];
    (groups || []).forEach(function (group) {
      if (group.kind !== kind) return;
      group.folders.forEach(function (folder) {
        folder.items.forEach(function (item) { list.push(item); });
      });
    });
    return list;
  }

  function matchesQuery(item, query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    var kindLabel = item.kind === 'video' ? '视频' : '音频';
    var blob = [item.title, item.folder, item.ext, kindLabel].join(' ').toLowerCase();
    return blob.indexOf(q) >= 0;
  }

  /* 和古诗 #/p/编号 一样：#/m/课的 id。课名全站唯一时也可以写课名。 */
  function lessonHash(id) {
    if (!id) return '#/';
    return '#/m/' + encodeURIComponent(String(id));
  }

  function parseLessonHash(hash) {
    var text = String(hash || '');
    if (text.charAt(0) === '#') text = text.slice(1);
    if (!text || text === '/') return { type: 'library', id: '' };
    var match = text.match(/^\/m\/(.*)$/);
    if (!match) return { type: 'library', id: '' };
    var raw = match[1];
    try { raw = decodeURIComponent(raw); } catch (err) { /* 地址里有坏掉的百分号时保留原文 */ }
    return raw ? { type: 'item', id: raw } : { type: 'library', id: '' };
  }

  function findLesson(items, key) {
    var wanted = String(key || '');
    if (!wanted) return null;
    var titleHits = [];
    var found = null;
    (items || []).some(function (item) {
      if (!item) return false;
      if (item.id === wanted) {
        found = item;
        return true;
      }
      if (item.title === wanted) titleHits.push(item);
      return false;
    });
    if (found) return found;
    return titleHits.length === 1 ? titleHits[0] : null;
  }

  function isHttpUrl(value) {
    return /^https?:\/\//i.test(String(value || ''));
  }

  function resolveSrc(item, baseUrl) {
    var src = String(item && item.src || '');
    /* 清单里已是完整 http(s) 地址时直接用，避免把 :// 再分段编码。 */
    if (isHttpUrl(src)) return src;
    var encoded = src.split('/').filter(function (part) { return part.length; }).map(function (part) {
      return encodeURIComponent(part);
    }).join('/');
    if (!baseUrl) return encoded;
    return String(baseUrl).replace(/\/$/, '') + '/' + encoded;
  }

  function relativeFallback(item) {
    var fallback = String(item && item.fallbackSrc || '');
    if (fallback && !isHttpUrl(fallback)) return fallback;
    var id = String(item && item.id || '');
    if (id && !isHttpUrl(id)) return id;
    var src = String(item && item.src || '');
    if (src && !isHttpUrl(src)) return src;
    return '';
  }

  /* 播放地址优先级：清单远端 https → 同页相对路径 → Cloudflare。
   * 同页相对便于本地 H5；绝对源过滤见 absolutePlaySources（小程序只用 https）。 */
  function playSources(item, cdnBaseUrl) {
    var out = [];
    function add(url) {
      url = String(url || '');
      if (!url) return;
      if (out.indexOf(url) >= 0) return;
      out.push(url);
    }
    var src = String(item && item.src || '');
    var rel = relativeFallback(item);
    var cdn = String(cdnBaseUrl || '').replace(/\/$/, '');
    if (isHttpUrl(src)) {
      add(src);
      if (rel) add(resolveSrc({ src: rel }, ''));
      if (rel && cdn) add(resolveSrc({ src: rel }, cdn));
      return out;
    }
    var path = src || rel;
    if (!path) return out;
    add(resolveSrc({ src: path }, ''));
    if (cdn) add(resolveSrc({ src: path }, cdn));
    return out;
  }

  function absolutePlaySources(item, cdnBaseUrl) {
    return playSources(item, cdnBaseUrl).filter(isHttpUrl);
  }

  function coverTone(text) {
    var raw = String(text || '');
    var sum = 0;
    for (var i = 0; i < raw.length; i++) sum = (sum + raw.charCodeAt(i) * (i + 1)) % 6;
    return sum;
  }

  function coverGlyph(title) {
    var text = String(title || '').trim();
    var match = text.match(/(\d+)/);
    if (match) {
      var n = parseInt(match[1], 10);
      if (isFinite(n)) return (n < 10 ? '0' : '') + n;
    }
    return text.slice(0, 2) || '课';
  }

  return {
    AUDIO_EXTS: AUDIO_EXTS,
    VIDEO_EXTS: VIDEO_EXTS,
    FOLDER_ORDER_LAST: FOLDER_ORDER_LAST,
    extOf: extOf,
    kindFromName: kindFromName,
    naturalCompare: naturalCompare,
    folderRank: folderRank,
    compareFolderName: compareFolderName,
    groupCatalog: groupCatalog,
    flattenKind: flattenKind,
    matchesQuery: matchesQuery,
    lessonHash: lessonHash,
    parseLessonHash: parseLessonHash,
    findLesson: findLesson,
    isHttpUrl: isHttpUrl,
    resolveSrc: resolveSrc,
    relativeFallback: relativeFallback,
    playSources: playSources,
    absolutePlaySources: absolutePlaySources,
    coverTone: coverTone,
    coverGlyph: coverGlyph
  };
});
