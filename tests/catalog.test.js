const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../english/js/catalog.js');

test('按扩展名区分音视频，大小写不敏感', function () {
  assert.equal(catalog.kindFromName('U4 Story.MP3'), 'audio');
  assert.equal(catalog.kindFromName('lesson.m4a'), 'audio');
  assert.equal(catalog.kindFromName('a.wav'), 'audio');
  assert.equal(catalog.kindFromName('a.aac'), 'audio');
  assert.equal(catalog.kindFromName('a.ogg'), 'audio');
  assert.equal(catalog.kindFromName('a.flac'), 'audio');
  assert.equal(catalog.kindFromName('P8 Extend.mp4'), 'video');
  assert.equal(catalog.kindFromName('clip.webm'), 'video');
  assert.equal(catalog.kindFromName('clip.mov'), 'video');
  assert.equal(catalog.kindFromName('clip.mkv'), 'video');
  assert.equal(catalog.kindFromName('.DS_Store'), null);
  assert.equal(catalog.kindFromName('notes.txt'), null);
});

test('音频目录里的视频不会和音频分在一组', function () {
  const groups = catalog.groupCatalog([
    { id: 'mp3/p3.mp3', title: 'p3', kind: 'audio', ext: 'mp3', folder: '一上英语课本跟读mp3' },
    { id: 'mp3/P8 Extend.mp4', title: 'P8 Extend', kind: 'video', ext: 'mp4', folder: '一上英语课本跟读mp3' },
    { id: 'video/U2.mp4', title: 'U2跟读', kind: 'video', ext: 'mp4', folder: '一上英语课本跟读视频' },
    { id: 'video/U10.mp4', title: 'U10跟读', kind: 'video', ext: 'mp4', folder: '一上英语课本跟读视频' },
    { id: 'video/U1.mp4', title: 'U1跟读', kind: 'video', ext: 'mp4', folder: '一上英语课本跟读视频' }
  ]);
  assert.deepEqual(groups.map(function (group) { return group.kind; }), ['video', 'audio']);
  const videoFolder = groups[0].folders.filter(function (folder) {
    return folder.name === '一上英语课本跟读视频';
  })[0];
  assert.deepEqual(videoFolder.items.map(function (item) { return item.title; }), ['U1跟读', 'U2跟读', 'U10跟读']);
  const stray = groups[0].folders.filter(function (folder) {
    return folder.name === '一上英语课本跟读mp3';
  })[0];
  assert.equal(stray.items[0].title, 'P8 Extend');
  assert.equal(groups[1].folders[0].items.length, 1);
  assert.equal(groups[1].folders[0].items[0].kind, 'audio');
});

test('地址按路径分段编码，保留目录斜杠', function () {
  const src = catalog.resolveSrc({
    src: '一上英语课本跟读mp3/p19 A Listen. Then point and say.mp3'
  }, 'https://cdn.example/media');
  assert.equal(
    src,
    'https://cdn.example/media/' +
      encodeURIComponent('一上英语课本跟读mp3') + '/' +
      encodeURIComponent('p19 A Listen. Then point and say.mp3')
  );
});

test('绝对 https 地址原样返回，不被分段编码', function () {
  const remote = 'https://flv0.bn.netease.com/example/episode01.mp4';
  assert.equal(catalog.resolveSrc({ src: remote }, 'https://cdn.example/english'), remote);
  assert.equal(catalog.resolveSrc({ src: remote }, ''), remote);
});

test('播放源优先清单远端，再同页相对，再 Cloudflare', function () {
  const remote = 'https://flv0.bn.netease.com/example/episode01.mp4';
  const rel = '小学英语一年级上册口语/第01集.mp4';
  const item = {
    id: rel,
    src: remote,
    fallbackSrc: rel
  };
  const encoded =
    encodeURIComponent('小学英语一年级上册口语') + '/' +
    encodeURIComponent('第01集.mp4');
  const sources = catalog.playSources(item, 'https://cdn.example/english');
  assert.deepEqual(sources, [
    remote,
    encoded,
    'https://cdn.example/english/' + encoded
  ]);
  assert.deepEqual(catalog.absolutePlaySources(item, 'https://cdn.example/english'), [
    remote,
    'https://cdn.example/english/' + encoded
  ]);
});

test('一年级上册口语分组能单独列出且排在视频分类最后', function () {
  const groups = catalog.groupCatalog([
    { id: '一上英语课本跟读视频/U1跟读.mp4', title: 'U1跟读', kind: 'video', folder: '一上英语课本跟读视频' },
    { id: '小学英语一年级上册口语/第02集.mp4', title: '第02集', kind: 'video', folder: '小学英语一年级上册口语' },
    { id: '小学英语一年级上册口语/第01集.mp4', title: '第01集', kind: 'video', folder: '小学英语一年级上册口语' },
    { id: '一上英语课本跟读mp3/P8 Extend.mp4', title: 'P8 Extend', kind: 'video', folder: '一上英语课本跟读mp3' }
  ]);
  const folders = groups[0].folders.map(function (folder) { return folder.name; });
  assert.deepEqual(folders[folders.length - 1], '小学英语一年级上册口语');
  assert.ok(folders.indexOf('一上英语课本跟读视频') >= 0);
  const netease = groups[0].folders[folders.length - 1];
  assert.deepEqual(netease.items.map(function (item) { return item.title; }), ['第01集', '第02集']);
});

test('地址可以打开指定的一课，课名唯一时也能对上', function () {
  const items = [
    { id: '一上英语课本跟读视频/U1跟读.mp4', title: 'U1跟读', kind: 'video' },
    { id: '一上英语课本跟读mp3/U4 Story.MP3', title: 'U4 Story', kind: 'audio' },
    { id: '一上英语课本跟读mp3/U4 Extend.MP3', title: 'U4 Extend', kind: 'audio' }
  ];
  const hash = catalog.lessonHash(items[0].id);
  assert.equal(hash.indexOf('#/m/'), 0);
  assert.equal(catalog.parseLessonHash(hash).id, items[0].id);
  assert.equal(catalog.findLesson(items, items[0].id).title, 'U1跟读');
  assert.equal(catalog.findLesson(items, 'U4 Story').id, items[1].id);
  assert.equal(catalog.findLesson(items, '没有这一课'), null);
  assert.equal(catalog.parseLessonHash('#/').type, 'library');
  assert.equal(catalog.parseLessonHash('').type, 'library');
});

test('搜索能匹配课名和文件夹', function () {
  const item = { title: 'U1跟读', folder: '一上英语课本跟读视频', ext: 'mp4', kind: 'video' };
  assert.equal(catalog.matchesQuery(item, 'u1'), true);
  assert.equal(catalog.matchesQuery(item, '视频'), true);
  assert.equal(catalog.matchesQuery(item, '不存在'), false);
});
