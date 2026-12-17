#!/usr/bin/env python3
"""扫描 english/ 下的音视频，写出 data/media.json。

扩展名需要与 english/js/catalog.js 保持一致。
分类看扩展名，不看文件夹名字，避免音频目录里的视频被分进音频。

若某媒体文件夹内存在「视频清单.csv」（集号/文件名/标题/时长/远端地址），
则以该清单生成条目：src 用远端 https，标题用「第NN集」，并跳过同目录下
已由清单覆盖的本地文件，避免重复。

视频封面：若本地有对应 mp4，则用 ffmpeg 抽取首帧为「同名.cover.jpg」，
写入 item.cover；构建时缺封面会自动补抽。
"""

import csv
import json
import re
import shutil
import subprocess
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = ROOT.parent
GUSHI_ROOT = REPO_ROOT / "gushi"
OUT = ROOT / "data" / "media.json"
MP_ROOT = REPO_ROOT / "miniprogram"
MP_SHARED = MP_ROOT / "shared"
SHARED_JS = ("catalog.js", "progress.js", "platform.js")
SKIP_DIRS = {"css", "js", "data", "scripts"}
AUDIO_EXTS = {"mp3", "m4a", "aac", "wav", "ogg", "oga", "flac", "opus", "weba"}
VIDEO_EXTS = {"mp4", "m4v", "webm", "ogv", "mov", "mkv"}
MANIFEST_NAME = "视频清单.csv"
COVER_SUFFIX = ".cover.jpg"
FFMPEG = shutil.which("ffmpeg")


def natural_key(text):
    parts = re.split(r"(\d+)", text.casefold())
    return [int(part) if part.isdigit() else part for part in parts]


def kind_of(path):
    name = path.name
    if name.endswith(COVER_SUFFIX) or name.lower().endswith(".cover.jpeg"):
        return None, ""
    ext = path.suffix.lower().lstrip(".")
    if ext in VIDEO_EXTS:
        return "video", ext
    if ext in AUDIO_EXTS:
        return "audio", ext
    return None, ext


def episode_title(episode_no):
    return f"第{int(episode_no):02d}集"


def cover_path_for_video(video_path):
    return video_path.with_name(video_path.stem + COVER_SUFFIX)


def extract_cover(video_path, cover_path, force=False):
    if not FFMPEG:
        return False
    if not video_path.is_file():
        return False
    if (
        not force
        and cover_path.is_file()
        and cover_path.stat().st_mtime >= video_path.stat().st_mtime
        and cover_path.stat().st_size > 8000
    ):
        return True
    cover_path.parent.mkdir(parents=True, exist_ok=True)
    # 避开片头纯色；抹掉并裁掉右上角台标后再缩放到约 480 宽。
    # 优先取约第 8 秒；失败再回退到 1 秒。
    vf = (
        "scale=960:-2,"
        "delogo=x=iw-280:y=0:w=280:h=140:show=0,"
        "crop=iw-64:ih-58:0:36,"
        "scale=480:-2"
    )
    for seek in ("8", "1"):
        cmd = [
            FFMPEG, "-y",
            "-ss", seek,
            "-i", str(video_path),
            "-frames:v", "1",
            "-vf", vf,
            "-q:v", "4",
            str(cover_path),
        ]
        result = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if result.returncode == 0 and cover_path.is_file() and cover_path.stat().st_size > 8000:
            return True
    return cover_path.is_file()


def attach_cover(item, local_video):
    if item.get("kind") != "video" or not local_video:
        return item
    cover_file = cover_path_for_video(local_video)
    if extract_cover(local_video, cover_file):
        item["cover"] = cover_file.relative_to(ROOT).as_posix()
    return item


def local_video_for_item(item):
    """优先用 id 对应的本地文件；远端 src 时 id 仍指向本机硬链路径。"""
    candidate = ROOT / item["id"]
    if candidate.is_file():
        return candidate
    src = str(item.get("src") or "").strip()
    if src and not src.startswith("http://") and not src.startswith("https://"):
        alt = ROOT / src
        if alt.is_file():
            return alt
    return None


def load_manifest_items(folder_path, folder_name):
    """从文件夹内视频清单.csv 生成远端条目；返回 (items, covered_filenames)。"""
    manifest = folder_path / MANIFEST_NAME
    if not manifest.is_file():
        return [], set()

    items = []
    covered = set()
    with manifest.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            episode = (row.get("集号") or "").strip()
            filename = (row.get("文件名") or "").strip()
            remote = (row.get("视频源地址") or "").strip()
            duration_raw = (row.get("时长(秒)") or "").strip()
            if not episode or not remote:
                continue
            title = episode_title(episode)
            stem_name = f"{title}.mp4"
            item_id = f"{folder_name}/{stem_name}"
            item = {
                "id": item_id,
                "title": title,
                "kind": "video",
                "ext": "mp4",
                "folder": folder_name,
                "src": remote,
                "fallbackSrc": item_id,
            }
            if duration_raw.isdigit():
                item["duration"] = int(duration_raw)
            local = folder_path / stem_name
            if not local.is_file() and filename:
                local = folder_path / filename
            attach_cover(item, local if local.is_file() else None)
            items.append(item)
            if filename:
                covered.add(filename)
            covered.add(stem_name)
            covered.add(stem_name.replace(".mp4", COVER_SUFFIX))
    return items, covered


def collect():
    items = []
    covered_by_folder = {}

    for path in sorted(ROOT.iterdir()):
        if not path.is_dir() or path.name.startswith(".") or path.name in SKIP_DIRS:
            continue
        manifest_items, covered = load_manifest_items(path, path.name)
        if manifest_items:
            items.extend(manifest_items)
            covered_by_folder[path.name] = covered

    for path in ROOT.rglob("*"):
        if not path.is_file() or path.name.startswith("."):
            continue
        if path.name == MANIFEST_NAME:
            continue
        if path.name.endswith(COVER_SUFFIX):
            continue
        relative = path.relative_to(ROOT)
        if relative.parts[0] in SKIP_DIRS:
            continue
        kind, ext = kind_of(path)
        if not kind:
            continue
        folder = relative.parent.as_posix() if relative.parent.as_posix() != "." else "未分类"
        covered = covered_by_folder.get(folder)
        if covered and path.name in covered:
            continue
        # 清单已声明该分组时，不再把同目录本地 mp4 再扫成相对路径条目
        if covered and kind == "video":
            continue
        item = {
            "id": relative.as_posix(),
            "title": path.stem,
            "kind": kind,
            "ext": ext,
            "folder": folder,
            "src": relative.as_posix(),
        }
        if kind == "video":
            attach_cover(item, path)
        items.append(item)

    folder_last = {"小学英语一年级上册口语": 1}
    items.sort(key=lambda item: (
        0 if item["kind"] == "video" else 1,
        folder_last.get(item["folder"], 0),
        natural_key(item["folder"]),
        natural_key(item["title"]),
    ))
    return items


def main():
    if not FFMPEG:
        print("warn: ffmpeg not found; video covers will be skipped")
    items = collect()
    payload = {
        "version": 1,
        "title": "一年级上册英语跟读",
        "generatedAt": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "items": items,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    sync_miniprogram(payload)
    videos = sum(1 for item in items if item["kind"] == "video")
    audios = sum(1 for item in items if item["kind"] == "audio")
    covers = sum(1 for item in items if item.get("cover"))
    print(f"wrote {OUT.name} & miniprogram/shared: {videos} videos, {audios} audios, {covers} covers")


def sync_miniprogram(payload):
    MP_SHARED.mkdir(parents=True, exist_ok=True)
    for name in SHARED_JS:
        shutil.copyfile(ROOT / "js" / name, MP_SHARED / name)
    media_js = "module.exports = " + json.dumps(payload, ensure_ascii=False, indent=2) + ";\n"
    (MP_SHARED / "media-data.js").write_text(media_js, encoding="utf-8")

    policy = REPO_ROOT / "shared" / "offline-policy.js"
    if policy.exists():
        shutil.copyfile(policy, MP_SHARED / "offline-policy.js")

    gushi_catalog = GUSHI_ROOT / "js" / "gushi-catalog.js"
    if gushi_catalog.exists():
        shutil.copyfile(gushi_catalog, MP_SHARED / "gushi-catalog.js")

    poems_json = GUSHI_ROOT / "data" / "poems.json"
    if poems_json.exists():
        raw_poems = json.loads(poems_json.read_text(encoding="utf-8"))
        compact_poems = []
        for p in raw_poems.get("poems", []):
            compact_poems.append({
                "id": p.get("id"),
                "no": p.get("no"),
                "title": p.get("title"),
                "titlePinyins": p.get("titlePinyins", []),
                "dynasty": p.get("dynasty", ""),
                "author": p.get("author", ""),
                "lines": p.get("lines", []),
                "linePinyins": p.get("linePinyins", []),
                "image": p.get("image", ""),
                "audio": p.get("audio", ""),
                "lineTimes": p.get("lineTimes", []),
                "audioDuration": p.get("audioDuration", 0),
            })
        poems_payload = {
            "version": raw_poems.get("meta", {}).get("version", 1),
            "poemCount": len(compact_poems),
            "poems": compact_poems,
        }
        poems_js = "module.exports = " + json.dumps(poems_payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
        (MP_SHARED / "poems-data.js").write_text(poems_js, encoding="utf-8")


if __name__ == "__main__":
    main()
