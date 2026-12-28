#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Генератор озвучки курса: слово (kk) и пример (ex) для каждого слова из data/words/*.json.

Провайдер выбирается параметром --provider:
  * edge   — Microsoft Edge Read Aloud через edge-tts (голоса kk-KZ-AigulNeural /
             kk-KZ-DauletNeural), без ключей; endpoint неофициальный, см. AUDIO_LICENSE.md;
  * kokoro — локальная модель TilLabs/kokoro-tts-kazakh (CPU, 24 кГц, голос km_m1);
  * azure  — Azure AI Speech (голоса kk-KZ-AigulNeural / kk-KZ-DauletNeural), ключ и регион
             читаются только из переменных окружения AZURE_SPEECH_KEY и AZURE_SPEECH_REGION.
             Без ключа провайдер отключается с понятным сообщением.

Контракт:
  * на каждое слово — два клипа: слово (kk) и пример (ex);
  * текст нормализуется детерминированно (normalize_text): пробелы, управляющие и мешающие
    символы убираются; казахские буквы сохраняются; цифры, латиница, известные сокращения
    и тире обрабатываются так, чтобы синтез не давал тишину вместо текста;
  * имя файла — первые 10 символов SHA-1 от "<идентификатор голоса>\\u0000<нормализованный текст>"
    (идентификатор голоса включает провайдера: "edge:kk-KZ-AigulNeural", "kokoro:km_m1",
    "azure:kk-KZ-AigulNeural");
  * выход — моно 24 кГц MP3 нужного битрейта (--bitrate; для отдельных шипящих клипов — 48 кбит/с),
    тишина по краям обрезана (остаток не больше 100 мс);
  * постобработка клипа (postprocess_audio): края обрезаются по пиковому порогу и RMS-огибающей
    (срезает «мёртвый» тихий хвост); внутренние паузы >= INNER_PAUSE_DETECT_MS (350 мс, запас до
    порога --verify 400 мс) сжимаются до INNER_PAUSE_REPAIR_MS (150 мс), и после сжатия пауз
    >= MAX_INNER_PAUSE_MS (400 мс) быть не должно (иначе ошибка клипа); громкость выравнивается
    по активной речи (RMS кадров выше порога тишины): если она тише ACTIVE_RMS_FLOOR_DBFS
    (-22 dBFS), клип поднимается до ACTIVE_RMS_TARGET_DBFS (-20 dBFS) с ограничением пика
    PEAK_CEILING (0.98) и усиления MAX_GAIN (6x); после кодирования MP3 декодируется и
    проверяется (check_encoded_clip): если клип потерял больше ENCODE_LOSS_MAX_DB (3 дБ) активной
    громкости или в MP3 появились паузы/тихие края >= MAX_INNER_PAUSE_MS (LAME на 24 кбит/с
    срезает шипящие выше ~7–8 кГц, и короткое слово вроде «түс» почти не слышно), клип
    перекодируется с битрейтом не ниже HIGH_BITRATE_FALLBACK_KBPS (48 кбит/с, сигнал сохраняется);
    если дефект остался и там — ошибка клипа (errors.json);
  * обычный режим: клипы public/audio/<catId>/<имя>.mp3 и манифест public/audio/manifest.json
    вида {"version": 1, "voice": "<идентификатор голоса>", "words": {"<id слова>": {"w": ..., "e": ...}}}.
    id слова — catId + ":" + kk.toLowerCase() (та же формула, что в приложении, src/lib/data.ts).
    data/** скрипт не изменяет. Манифест детерминирован: ключи отсортированы, отступ 2 пробела,
    перевод строки в конце; файл перезаписывается только при изменении содержимого;
  * идемпотентность: клип не перегенерируется, если запись манифеста (или пилотного manifest.json
    в --out) совпадает с ожидаемой, а файл существует и не пуст; --force перегенерирует выбранные
    клипы. В обычном режиме манифест сохраняется по ходу работы (каждые MANIFEST_CHECKPOINT_EVERY
    клипов и в конце), поэтому прерванный запуск продолжается с места остановки;
  * сиротские файлы: в обычном режиме после прохода скрипт удаляет из public/audio/** файлы,
    не упомянутые в манифесте (кроме самого manifest.json); при --only/--clip очистка ограничена
    выбранными темами, а если манифест пришлось пересобирать с нуля (отсутствовал, битый,
    чужой голос), сироты не удаляются вовсе; errors.json удаляется, когда ошибок нет;
  * --verify — проверка без синтеза: пересчитывает ожидаемые имена из текстов data/words/*.json,
    сверяет манифест (version, voice, ключи, имена, канонический формат), наличие и непустоту
    каждого файла, отсутствие лишних файлов в public/audio/**, суммарный объём и внутренние
    паузы/тихие края >= MAX_INNER_PAUSE_MS (через ffmpeg; если ffmpeg недоступен, проверка пауз
    пропускается с предупреждением — --verify остаётся на стандартной библиотеке Python); код
    возврата 1 при расхождениях;
  * --only <catId> — только эта тема (можно список через запятую или несколько --only);
  * --clip ID[.w|.e] — только указанное слово (id = catId + ':' + kk.toLowerCase(), например
    words:бірақ) или один клип (words:бірақ.e); можно несколько раз; удобно для точечной
    перегенерации: --clip words:бірақ.e --force;
  * --dry-run — разбор текстов без синтеза: цифры, латиница, сокращения, необычные символы,
    пустые/длинные строки, дубли; при --out сохраняется <out>/dry-run.json;
  * --limit N — детерминированная стратифицированная выборка N клипов (ceil(N/2) слов и floor(N/2)
    примеров равномерно по всем темам) для пилота;
  * --out DIR — режим пилота: писать клипы в DIR вне репозитория, не трогать public/audio и
    data/words/*.json и вести там пилотный manifest.json (meta и clips: тексты, длительности,
    размеры, время синтеза);
  * устойчивость: ошибка на клипе не останавливает конвейер; отчёт об ошибках пишется в
    <каталог клипов>/errors.json, код возврата 1.

Провайдер edge: не больше EDGE_MAX_CONCURRENCY (6) одновременных запросов; при сетевых ошибках,
HTTP 403/429/5xx и обрыве соединения — экспоненциальная пауза и повтор до EDGE_MAX_ATTEMPTS.
Если первые EDGE_ABORT_AFTER_FAILURES клипов подряд не сгенерированы, скрипт останавливается
(код 2), не подменяя провайдера.

Зависимости — в scripts/audio-requirements.txt (виртуальное окружение и модели хранятся вне
репозитория). Запуск на Windows:
  python scripts/build-audio.py --provider edge --dry-run
  python scripts/build-audio.py --provider edge
  python scripts/build-audio.py --verify
"""

from __future__ import annotations

import argparse
import array
import asyncio
import hashlib
import html
import json
import math
import os
import random
import re
import shutil
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SAMPLE_RATE = 24000
CHANNELS = 1
DEFAULT_BITRATE_KBPS = 24
DEFAULT_DATA_DIR = ROOT / "data" / "words"
DEFAULT_AUDIO_DIR = ROOT / "public" / "audio"

PROVIDERS = ("edge", "kokoro", "azure")
VOICES = {
    "kokoro": ("km_m1",),
    "azure": ("kk-KZ-AigulNeural", "kk-KZ-DauletNeural"),
    "edge": ("kk-KZ-AigulNeural", "kk-KZ-DauletNeural"),
}
DEFAULT_VOICE = {"kokoro": "km_m1", "azure": "kk-KZ-AigulNeural", "edge": "kk-KZ-AigulNeural"}

# Провайдер edge: параллельность и повторы.
EDGE_MAX_CONCURRENCY = 6
EDGE_MAX_ATTEMPTS = 6
EDGE_RETRY_BASE_SEC = 2.0
EDGE_RETRY_MAX_SEC = 60.0
EDGE_RETRYABLE_STATUSES = {403, 408, 425, 429, 500, 502, 503, 504}
EDGE_ABORT_AFTER_FAILURES = 20

# Манифест public/audio/manifest.json и лимиты объёма.
MANIFEST_VERSION = 1
MANIFEST_CHECKPOINT_EVERY = 20
AUDIO_HARD_LIMIT_BYTES = 80 * 1024 * 1024

# Ожидаемые диапазоны длительности клипов из брифинга W5-4.
DURATION_RANGES = {"w": (0.3, 2.5), "e": (1.0, 8.0)}
DURATION_HARD_MAX = 12.0

# Порог для "очень длинных" строк.
LONG_WORD_CHARS = 40
LONG_EXAMPLE_CHARS = 120

# Обрезка тишины: оставляем не больше TRIM_LEAD_MS / TRIM_TAIL_MS (оба <= 100 мс).
TRIM_REL_THRESHOLD = 0.02
TRIM_ABS_THRESHOLD = 0.003
TRIM_LEAD_MS = 30
TRIM_TAIL_MS = 50
MAX_EDGE_SILENCE_MS = 100

# Внутренние паузы и «мёртвый» хвост: RMS-огибающая кадрами по 10 мс.
SILENCE_FRAME_MS = 10
MAX_INNER_PAUSE_MS = 400        # внутренняя пауза длиннее — дефект клипа (порог --verify)
INNER_PAUSE_DETECT_MS = 350     # запас на MP3-кодек до порога --verify: пауза >= 350 мс сжимается
INNER_PAUSE_REPAIR_MS = 150     # сколько тишины оставить при сжатии внутренней паузы

# Громкость: клипы, где активная речь (RMS кадров выше порога тишины) тише ACTIVE_RMS_FLOOR_DBFS,
# поднимаются до ACTIVE_RMS_TARGET_DBFS, но не выше пика PEAK_CEILING и не больше MAX_GAIN:
# так громкость не зависит от одиночных сэмплов-выбросов в сырье TTS.
ACTIVE_RMS_FLOOR_DBFS = -22.0
ACTIVE_RMS_TARGET_DBFS = -20.0
PEAK_CEILING = 0.98
MAX_GAIN = 6.0

# Проверка закодированного MP3 (конвейер, не --verify): если при кодировании клип потерял больше
# ENCODE_LOSS_MAX_DB громкости (LAME на 24 кбит/с срезает шипящие выше ~7–8 кГц, и короткое слово
# становится почти неслышным) или в декодированном MP3 появились паузы/тихие края
# >= MAX_INNER_PAUSE_MS (шипящее «с» внутри фразы превращается в паузу), клип перекодируется с
# битрейтом не ниже HIGH_BITRATE_FALLBACK_KBPS: 48 кбит/с сохраняет сигнал полностью.
ENCODE_LOSS_MAX_DB = 3.0
HIGH_BITRATE_FALLBACK_KBPS = 48

KZ_UPPER = "АӘБВГҒДЕЁЖЗИЙКҚЛМНҢОӨПРСТУҰҮФХҺЦЧШЩЪЫІЬЭЮЯ"
KZ_LOWER = "аәбвгғдеёжзийкқлмнңоөпрстуұүфхһцчшщъыіьэюя"
ALLOWED_PUNCT = set(" .,!?;:-—–()«»\"'")

# Известные сокращения: раскрываются в полную форму, чтобы синтез не читал их посимвольно
# или не превращал в другое слово. Неизвестные сокращения (капсом, >= 2 букв) остаются как есть,
# espeak читает их по буквам; dry-run выводит их отдельным списком.
ABBREVIATIONS = {
    "АҚШ": "Америка Құрама Штаттары",
    "БАҚ": "бұқаралық ақпарат құралдары",
}

# Латиница -> кириллица (упрощённая практическая транслитерация для синтеза).
LATIN_TO_CYR = {
    "a": "а", "b": "б", "c": "к", "d": "д", "e": "е", "f": "ф", "g": "г", "h": "һ",
    "i": "и", "j": "дж", "k": "к", "l": "л", "m": "м", "n": "н", "o": "о", "p": "п",
    "q": "қ", "r": "р", "s": "с", "t": "т", "u": "у", "v": "в", "w": "в", "x": "кс",
    "y": "й", "z": "з",
}

KAZ_ONES = ["нөл", "бір", "екі", "үш", "төрт", "бес", "алты", "жеті", "сегіз", "тоғыз"]
KAZ_TENS = ["", "он", "жиырма", "отыз", "қырық", "елу", "алпыс", "жетпіс", "сексен", "тоқсан"]

_CONTROL_CATEGORIES = {"Cc", "Cf", "Cs", "Zl", "Zp"}
_ABBR_RE = re.compile(r"(?<![" + KZ_UPPER + KZ_LOWER + r"])([" + KZ_UPPER + r"]{2,})(?![" + KZ_UPPER + KZ_LOWER + r"])")
_DIGITS_RE = re.compile(r"\d+(?:[.,]\d+)?")
_LATIN_RE = re.compile(r"[A-Za-z]+")


class FatalError(Exception):
    """Ошибка запуска, при которой работа невозможна (код возврата 2)."""


class ProviderUnavailable(FatalError):
    """Провайдер недоступен (нет ключа Azure, нет модели Kokoro)."""


class SynthesisError(Exception):
    """Сбой синтеза/кодирования одного клипа (конвейер продолжает работу)."""


# ---------------------------------------------------------------------------
# Числа, латиница, нормализация текста
# ---------------------------------------------------------------------------

def _triad_to_kazakh(n: int) -> str:
    """1..999 -> казахские числительные."""
    words = []
    hundreds, rest = divmod(n, 100)
    if hundreds:
        words.append("жүз" if hundreds == 1 else KAZ_ONES[hundreds] + " жүз")
    tens, ones = divmod(rest, 10)
    if tens:
        words.append(KAZ_TENS[tens])
    if ones:
        words.append(KAZ_ONES[ones])
    return " ".join(words)


def int_to_kazakh(n: int) -> str:
    """Целое 0..999 999 999 -> казахские числительные; больше — по цифрам."""
    if n < 0:
        return "минус " + int_to_kazakh(-n)
    if n == 0:
        return KAZ_ONES[0]
    if n >= 1_000_000_000:
        return " ".join(KAZ_ONES[int(d)] for d in str(n))
    parts = []
    millions, n = divmod(n, 1_000_000)
    thousands, n = divmod(n, 1000)
    if millions:
        parts.append(_triad_to_kazakh(millions) + " миллион")
    if thousands:
        parts.append(_triad_to_kazakh(thousands) + " мың")
    if n:
        parts.append(_triad_to_kazakh(n))
    return " ".join(parts)


def number_token_to_kazakh(token: str) -> str:
    """'2024' -> 'екі мың жиырма төрт', '3,5' -> 'үш бүтін бес'."""
    sep = max(token.find("."), token.find(","))
    if sep == -1:
        return int_to_kazakh(int(token))
    whole = int(token[:sep]) if token[:sep] else 0
    frac = " ".join(KAZ_ONES[int(d)] for d in token[sep + 1:])
    return f"{int_to_kazakh(whole)} бүтін {frac}"


def _translit_latin(token: str) -> str:
    return "".join(LATIN_TO_CYR.get(ch, ch) for ch in token.lower())


def _is_allowed_char(ch: str) -> bool:
    if ch.isspace() or ch.isalpha() or ch.isdigit():
        return True
    return ch in ALLOWED_PUNCT


def analyze_text(raw: str) -> dict:
    """Что в исходном тексте может сломать синтез (для dry-run и списка рисков)."""
    text = unicodedata.normalize("NFC", raw)
    return {
        "empty": not text.strip(),
        "digits": bool(re.search(r"\d", text)),
        "latin": bool(re.search(r"[A-Za-z]", text)),
        "abbreviations": [m.group(0) for m in _ABBR_RE.finditer(text) if m.group(0) not in ABBREVIATIONS],
        "unusual_chars": sorted({ch for ch in text if not _is_allowed_char(ch)}),
    }


def normalize_text(raw: str) -> str:
    """Детерминированная нормализация текста для синтеза и для имени файла.

    Сохраняет все казахские буквы и регистр (кроме раскрытых сокращений и транслитерации).
    Результат не зависит от провайдера, поэтому хэш имени файла стабилен.
    """
    text = unicodedata.normalize("NFC", raw)
    # 1. Управляющие и невидимые символы -> пробел.
    text = "".join(" " if unicodedata.category(ch) in _CONTROL_CATEGORIES else ch for ch in text)
    # 2. Кавычки, скобки и прочие мешающие знаки -> пробел.
    text = re.sub(r"[«»„“”\"'´()\[\]{}<>/\\|*_+=~^%$#@&№]", " ", text)
    # 3. Тире и дефис-связка между словами -> запятая (пауза); дефис внутри слова остаётся.
    text = re.sub(r"\s+[-—–―−]\s+", ", ", text)
    text = re.sub(r"[—–―−]+", ", ", text)
    text = re.sub(r"\s+,", ",", text)
    text = re.sub(r"^[\s,;:—–―−\-]+", "", text)
    # 4. Известные сокращения -> полная форма (регистр сокращения сохраняется как в словаре).
    def _abbr(match: re.Match) -> str:
        token = match.group(0)
        return ABBREVIATIONS.get(token, token)

    text = _ABBR_RE.sub(_abbr, text)
    # 5. Цифры -> казахские числительные (иначе синтез может замолчать или прочитать неверно).
    text = _DIGITS_RE.sub(lambda m: number_token_to_kazakh(m.group(0)), text)
    # 6. Латиница -> кириллица.
    text = _LATIN_RE.sub(lambda m: _translit_latin(m.group(0)), text)
    # 7. Остальные недопустимые символы -> пробел; буквы (включая казахские), цифры,
    #    пробелы и пунктуация .,!?;:- сохраняются.
    cleaned = []
    for ch in text:
        if ch.isalpha() or ch.isdigit() or ch.isspace() or ch in ".,!?;:-":
            cleaned.append(ch)
        else:
            cleaned.append(" ")
    text = "".join(cleaned)
    # 8. Пробелы и пунктуация.
    text = " ".join(text.split())
    text = re.sub(r"\s+([.,!?;:])", r"\1", text)
    text = re.sub(r",(?:\s*,)+", ",", text)
    text = re.sub(r"^[\s,;:]+|[\s,;:]+$", "", text)
    text = " ".join(text.split())
    return text


# ---------------------------------------------------------------------------
# Имя файла, манифест
# ---------------------------------------------------------------------------

def clip_name(voice_id: str, normalized_text: str) -> str:
    """Первые 10 символов SHA-1 от '<voice_id>\\u0000<нормализованный текст>' + '.mp3'."""
    digest = hashlib.sha1(f"{voice_id}\u0000{normalized_text}".encode("utf-8")).hexdigest()
    return digest[:10] + ".mp3"


def manifest_key(cat_id: str, index: int, kind: str) -> str:
    return f"{cat_id}|{index}|{kind}"


def manifest_word_id(cat_id: str, kk: str) -> str:
    """Id слова в приложении: catId + ':' + kk.toLowerCase() (src/lib/data.ts)."""
    return f"{cat_id}:{kk.lower()}"


def render_manifest(voice_id: str, words: dict) -> str:
    """Канонический текст public/audio/manifest.json: ключи отсортированы, 2 пробела, \n в конце."""
    out_words = {}
    for word_id in sorted(words):
        entry = words[word_id]
        if not isinstance(entry, dict):
            continue
        ordered = {}
        for kind in ("w", "e"):
            name = entry.get(kind)
            if isinstance(name, str) and name:
                ordered[kind] = name
        if ordered:
            out_words[word_id] = ordered
    data = {"version": MANIFEST_VERSION, "voice": voice_id, "words": out_words}
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def save_repo_manifest(audio_dir: Path, voice_id: str, words: dict) -> bool:
    """Пишет манифест, только если его текст изменился; возвращает True при записи."""
    path = audio_dir / "manifest.json"
    text = render_manifest(voice_id, words)
    if path.is_file():
        try:
            if path.read_text(encoding="utf-8") == text:
                return False
        except Exception:
            pass
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name("manifest.json.tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)
    return True


def load_repo_manifest(audio_dir: Path, voice_id: str) -> tuple:
    """Читает существующий манифест обычного режима.

    Возвращает (words, ok): ok=True только если манифест существовал, разобрался как JSON
    и совпал по version/voice. При ok=False words пустой, а вызывающий код не удаляет сирот:
    манифест пересобирается с нуля, и клипы других тем не должны пострадать.
    """
    path = audio_dir / "manifest.json"
    if not path.is_file():
        return {}, False
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"Предупреждение: не удалось прочитать {path} ({exc}); манифест будет пересобран.", file=sys.stderr, flush=True)
        return {}, False
    if data.get("version") != MANIFEST_VERSION or data.get("voice") != voice_id or not isinstance(data.get("words"), dict):
        print(
            f"Предупреждение: {path} не соответствует голосу {voice_id}; прежние записи манифеста не используются.",
            file=sys.stderr, flush=True,
        )
        return {}, False
    return {k: v for k, v in data["words"].items() if isinstance(v, dict)}, True


def orphan_cleanup_policy(manifest_ok: bool, only_ids: list, clip_filter: bool, selected_cat_ids) -> tuple:
    """Политика очистки сирот в обычном режиме: (enabled, scope).

    * enabled=False, если манифест пересобран с нуля (отсутствовал, битый или чужой голос):
      файлы не удаляются, чтобы не снести клипы, которых нет в новом манифесте;
    * scope — набор catId, которые разрешено чистить: при --only это выбранные темы, при --clip —
      темы выбранных клипов; None — чистить весь каталог (полный запуск).
    """
    if not manifest_ok:
        return False, None
    if only_ids:
        return True, set(only_ids)
    if clip_filter:
        return True, set(selected_cat_ids)
    return True, None


def cleanup_orphans(audio_dir: Path, words: dict, only_cat_ids=None) -> list:
    """Удаляет из audio_dir файлы, не упомянутые в манифесте (кроме manifest.json), и пустые каталоги.

    only_cat_ids (набор catId) ограничивает очистку выбранными темами: файлы остальных тем
    не трогаются, даже если их нет в переданном words. only_cat_ids=None — чистить весь каталог.
    """
    if not audio_dir.is_dir():
        return []
    scope = set(only_cat_ids) if only_cat_ids is not None else None
    referenced = {"manifest.json"}
    for word_id, entry in words.items():
        if not isinstance(entry, dict):
            continue
        cat_id = word_id.split(":", 1)[0]
        for kind in ("w", "e"):
            name = entry.get(kind)
            if isinstance(name, str) and name:
                referenced.add(f"{cat_id}/{name}")
    removed = []
    for path in sorted(audio_dir.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(audio_dir).as_posix()
        if rel in referenced:
            continue
        if scope is not None and rel.split("/", 1)[0] not in scope:
            continue
        path.unlink()
        removed.append(rel)
    for path in sorted(audio_dir.rglob("*"), reverse=True):
        if path.is_dir() and not any(path.iterdir()):
            rel = path.relative_to(audio_dir).as_posix()
            if scope is not None and rel.split("/", 1)[0] not in scope:
                continue
            path.rmdir()
    return removed


# ---------------------------------------------------------------------------
# Аудио: ffmpeg, обрезка тишины, MP3
# ---------------------------------------------------------------------------

_FFMPEG_EXE = None


def ffmpeg_exe() -> str:
    global _FFMPEG_EXE
    if _FFMPEG_EXE:
        return _FFMPEG_EXE
    try:
        import imageio_ffmpeg  # колёса с ffmpeg+LAME, не требует системного ffmpeg

        _FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()
        return _FFMPEG_EXE
    except Exception:
        pass
    exe = shutil.which("ffmpeg")
    if exe:
        _FFMPEG_EXE = exe
        return exe
    raise FatalError("ffmpeg не найден: установите imageio-ffmpeg (scripts/audio-requirements.txt) или ffmpeg в PATH")


def encode_mp3(samples, bitrate_kbps: int, out_path: Path, sr: int = SAMPLE_RATE) -> int:
    """Кодирует float32 PCM в моно MP3 (LAME) через stdin ffmpeg; возвращает размер в байтах."""
    import numpy as np

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_name(out_path.name + ".tmp")
    cmd = [
        ffmpeg_exe(), "-y", "-hide_banner", "-loglevel", "error",
        "-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "pipe:0",
        "-ac", "1", "-ar", str(sr), "-c:a", "libmp3lame", "-b:a", f"{bitrate_kbps}k",
        "-map_metadata", "-1", "-f", "mp3", str(tmp_path),
    ]
    proc = subprocess.run(cmd, input=np.asarray(samples, dtype="<f4").tobytes(), capture_output=True)
    if proc.returncode != 0 or not tmp_path.is_file() or tmp_path.stat().st_size == 0:
        err = proc.stderr.decode("utf-8", "replace").strip()[-400:]
        if tmp_path.exists():
            tmp_path.unlink()
        raise SynthesisError(f"ffmpeg не закодировал MP3: {err or 'пустой файл'}")
    tmp_path.replace(out_path)
    return out_path.stat().st_size


def decode_audio_to_float(data: bytes, sr: int = SAMPLE_RATE):
    """Декодирует MP3/другой формат (например, ответ Azure) в моно float32 24 кГц."""
    import numpy as np

    cmd = [
        ffmpeg_exe(), "-hide_banner", "-loglevel", "error",
        "-i", "pipe:0", "-f", "f32le", "-ac", "1", "-ar", str(sr), "pipe:1",
    ]
    proc = subprocess.run(cmd, input=data, capture_output=True)
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", "replace").strip()[-400:]
        raise SynthesisError(f"ffmpeg не декодировал аудио провайдера: {err}")
    arr = np.frombuffer(proc.stdout, dtype="<f4").astype("float32")
    if arr.size == 0:
        raise SynthesisError("провайдер вернул пустое аудио")
    return arr


def measure_edge_silence(samples, sr: int = SAMPLE_RATE) -> tuple:
    """Возвращает (длительность, тишина в начале мс, тишина в конце мс, пик)."""
    import numpy as np

    arr = np.asarray(samples, dtype="float32").reshape(-1)
    if arr.size == 0:
        return 0.0, 0.0, 0.0, 0.0
    peak = float(np.max(np.abs(arr)))
    thr = max(TRIM_ABS_THRESHOLD, TRIM_REL_THRESHOLD * peak)
    above = np.flatnonzero(np.abs(arr) > thr)
    if above.size == 0:
        dur = arr.size / sr
        return dur, dur * 1000.0, dur * 1000.0, peak
    lead_ms = float(above[0]) / sr * 1000.0
    tail_ms = float(arr.size - 1 - above[-1]) / sr * 1000.0
    return arr.size / sr, lead_ms, tail_ms, peak


def trim_silence(samples, sr: int = SAMPLE_RATE) -> tuple:
    """Обрезает тишину по краям (остаток <= TRIM_LEAD_MS / TRIM_TAIL_MS, оба <= 100 мс).

    Возвращает (обрезка float32, статистика).
    """
    import numpy as np

    arr = np.asarray(samples, dtype="float32").reshape(-1)
    if arr.size == 0:
        raise SynthesisError("пустое аудио от синтезатора")
    peak = float(np.max(np.abs(arr)))
    if peak < 1e-4:
        raise SynthesisError("тишина вместо речи (пик %.6f)" % peak)
    thr = max(TRIM_ABS_THRESHOLD, TRIM_REL_THRESHOLD * peak)
    above = np.flatnonzero(np.abs(arr) > thr)
    if above.size == 0:
        raise SynthesisError("не найден речевой сигнал выше порога тишины")
    first, last = int(above[0]), int(above[-1])
    lead_before_ms = first / sr * 1000.0
    tail_before_ms = (arr.size - 1 - last) / sr * 1000.0
    lead_pad = int(sr * TRIM_LEAD_MS / 1000)
    tail_pad = int(sr * TRIM_TAIL_MS / 1000)
    start = max(0, first - lead_pad)
    end = min(arr.size, last + 1 + tail_pad)
    lead_after_ms = min(first, lead_pad) / sr * 1000.0
    tail_after_ms = min(arr.size - 1 - last, tail_pad) / sr * 1000.0
    trimmed = arr[start:end].copy()
    # Короткие fade по краям, чтобы обрезка не давала щелчок.
    fade = int(sr * 0.005)
    if trimmed.size > 2 * fade:
        ramp = np.linspace(0.0, 1.0, fade, dtype="float32")
        trimmed[:fade] *= ramp
        trimmed[-fade:] *= ramp[::-1]
    stats = {
        "duration_before_sec": round(arr.size / sr, 3),
        "lead_silence_ms_before": round(lead_before_ms, 1),
        "tail_silence_ms_before": round(tail_before_ms, 1),
        "lead_silence_ms_after": round(lead_after_ms, 1),
        "tail_silence_ms_after": round(tail_after_ms, 1),
        "duration_sec": round(trimmed.size / sr, 3),
        "peak": round(peak, 4),
    }
    if lead_after_ms > MAX_EDGE_SILENCE_MS + 0.5 or tail_after_ms > MAX_EDGE_SILENCE_MS + 0.5:
        raise SynthesisError(
            f"после обрезки тишина по краям больше {MAX_EDGE_SILENCE_MS} мс: "
            f"{lead_after_ms:.0f}/{tail_after_ms:.0f} мс"
        )
    return trimmed, stats


def _rms_silence_runs(samples, sr: int = SAMPLE_RATE, rel_threshold: float = TRIM_REL_THRESHOLD,
                      frame_ms: int = SILENCE_FRAME_MS):
    """RMS-огибающая кадрами frame_ms: (peak, runs), runs — [(start_ms, end_ms), ...] тихих кадров.

    Не требует numpy: samples — любая последовательность float (numpy-массив, array('f'), список).
    Кадр тихий, если его RMS ниже порога max(TRIM_ABS_THRESHOLD, rel_threshold * peak).
    """
    if hasattr(samples, "tolist"):  # numpy-массив: индексация списка быстрее скаляров numpy
        samples = samples.tolist()
    n = len(samples)
    if n == 0:
        return 0.0, []
    peak = 0.0
    for v in samples:
        if v < 0:
            v = -v
        if v > peak:
            peak = v
    thr = max(TRIM_ABS_THRESHOLD, rel_threshold * peak)
    frame = max(1, int(sr * frame_ms / 1000))
    runs = []
    run_start = None
    start_idx = 0
    while start_idx < n:
        end_idx = min(n, start_idx + frame)
        acc = 0.0
        for v in samples[start_idx:end_idx]:
            acc += v * v
        rms = (acc / (end_idx - start_idx)) ** 0.5
        ms = int(round(start_idx * 1000.0 / sr))
        if rms < thr:
            if run_start is None:
                run_start = ms
        elif run_start is not None:
            runs.append((run_start, ms))
            run_start = None
        start_idx = end_idx
    if run_start is not None:
        runs.append((run_start, int(round(n * 1000.0 / sr))))
    return peak, runs


def inner_pauses(samples, sr: int = SAMPLE_RATE, min_ms: int = MAX_INNER_PAUSE_MS,
                 rel_threshold: float = TRIM_REL_THRESHOLD) -> list:
    """Внутренние паузы (тихие участки между речью) не короче min_ms.

    Возвращает [{"startMs", "endMs", "durMs"}]. Ведущая и хвостовая тишина сюда не входят —
    это забота обрезки краёв. Чистый Python (без numpy): пригодно для --verify и тестов.
    """
    if len(samples) == 0:
        return []
    _peak, runs = _rms_silence_runs(samples, sr, rel_threshold)
    total_ms = int(round(len(samples) * 1000.0 / sr))
    out = []
    for start, end in runs:
        if start <= SILENCE_FRAME_MS:
            continue
        if end >= total_ms - SILENCE_FRAME_MS:
            continue
        dur = end - start
        if dur >= min_ms:
            out.append({"startMs": start, "endMs": end, "durMs": dur})
    return out


def edge_quiet_ms(samples, sr: int = SAMPLE_RATE, rel_threshold: float = TRIM_REL_THRESHOLD) -> tuple:
    """Длительность тихих участков по краям (мс) по RMS-огибающей: (lead_ms, tail_ms)."""
    if len(samples) == 0:
        return 0, 0
    _peak, runs = _rms_silence_runs(samples, sr, rel_threshold)
    if not runs:
        return 0, 0
    total_ms = int(round(len(samples) * 1000.0 / sr))
    lead = runs[0][1] if runs[0][0] <= SILENCE_FRAME_MS else 0
    tail = total_ms - runs[-1][0] if runs[-1][1] >= total_ms - SILENCE_FRAME_MS else 0
    return lead, tail


def trim_quiet_edges(samples, sr: int = SAMPLE_RATE) -> tuple:
    """Срезает тихие по RMS края до остатка <= TRIM_LEAD_MS / TRIM_TAIL_MS (оба <= 100 мс).

    Нужна после trim_silence: одиночный остаточный всплеск выше пикового порога не даёт
    обрезать «мёртвый» хвост, а RMS-огибающая его видит. Возвращает (audio, статистика).
    """
    import numpy as np

    arr = np.asarray(samples, dtype="float32").reshape(-1)
    n = arr.size
    if n == 0:
        raise SynthesisError("пустое аудио после обрезки")
    total_ms = int(round(n * 1000.0 / sr))
    _peak, runs = _rms_silence_runs(arr, sr)
    lead_ms = runs[0][1] if runs and runs[0][0] <= SILENCE_FRAME_MS else 0
    tail_ms = total_ms - runs[-1][0] if runs and runs[-1][1] >= total_ms - SILENCE_FRAME_MS else 0
    loud_start_ms = lead_ms
    loud_end_ms = total_ms - tail_ms
    if loud_end_ms <= loud_start_ms:
        raise SynthesisError("не найден речевой сигнал выше порога тишины (RMS)")
    lead_pad = int(sr * TRIM_LEAD_MS / 1000)
    tail_pad = int(sr * TRIM_TAIL_MS / 1000)
    start = max(0, int(round(loud_start_ms * sr / 1000.0)) - lead_pad)
    end = min(n, int(round(loud_end_ms * sr / 1000.0)) + tail_pad)
    trimmed = arr[start:end].copy()
    lead_after = loud_start_ms - start * 1000.0 / sr
    tail_after = end * 1000.0 / sr - loud_end_ms
    if start > 0 or end < n:
        fade = int(sr * 0.005)
        if trimmed.size > 2 * fade:
            ramp = np.linspace(0.0, 1.0, fade, dtype="float32")
            trimmed[:fade] *= ramp
            trimmed[-fade:] *= ramp[::-1]
    stats = {
        "lead_quiet_ms_before": round(lead_ms, 1),
        "tail_quiet_ms_before": round(tail_ms, 1),
        "lead_quiet_trimmed_ms": round(max(0.0, lead_ms - lead_after), 1),
        "tail_quiet_trimmed_ms": round(max(0.0, tail_ms - tail_after), 1),
        "lead_silence_ms_after": round(lead_after, 1),
        "tail_silence_ms_after": round(tail_after, 1),
    }
    if lead_after > MAX_EDGE_SILENCE_MS + 5 or tail_after > MAX_EDGE_SILENCE_MS + 5:
        raise SynthesisError(
            f"после обрезки тишина по краям больше {MAX_EDGE_SILENCE_MS} мс: "
            f"{lead_after:.0f}/{tail_after:.0f} мс"
        )
    return trimmed, stats


def suppress_inner_pauses(samples, sr: int = SAMPLE_RATE, keep_ms: int = INNER_PAUSE_REPAIR_MS,
                          min_ms: int = MAX_INNER_PAUSE_MS) -> tuple:
    """Сжимает внутренние паузы >= min_ms: оставляет от каждой keep_ms тишины.

    Вырезает середину паузы, склеивает речевые части с 5 мс fade на стыках. Чистый Python
    (без numpy). Возвращает (audio, [{"startMs", "endMs", "durMs", "cutMs"}]).
    """
    pauses = inner_pauses(samples, sr, min_ms=min_ms)
    if not pauses:
        return samples, []
    n = len(samples)
    keep_head = keep_ms // 2
    keep_tail = keep_ms - keep_head
    spans = []
    repaired = []
    cursor_ms = 0
    for pause in pauses:
        start_ms, end_ms, dur_ms = pause["startMs"], pause["endMs"], pause["durMs"]
        if dur_ms <= keep_ms:
            continue
        cut_a = start_ms + keep_head
        cut_b = end_ms - keep_tail
        spans.append((cursor_ms, cut_a))
        repaired.append({"startMs": start_ms, "endMs": end_ms, "durMs": dur_ms, "cutMs": cut_b - cut_a})
        cursor_ms = cut_b
    if not repaired:
        return samples, []
    spans.append((cursor_ms, None))
    pieces = []
    for a_ms, b_ms in spans:
        i0 = max(0, min(n, int(round(a_ms * sr / 1000.0))))
        i1 = n if b_ms is None else max(0, min(n, int(round(b_ms * sr / 1000.0))))
        if i1 > i0:
            piece = samples[i0:i1]
            pieces.append([float(v) for v in piece])
        else:
            pieces.append([])
    out = []
    for piece in pieces:
        out.extend(piece)
    fade = int(sr * 0.005)
    pos = 0
    for idx in range(len(pieces) - 1):
        pos += len(pieces[idx])
        if pos - fade >= 0 and pos + fade <= len(out):
            for i in range(fade):
                g = (i + 1) / fade
                out[pos - fade + i] *= 1.0 - g
                out[pos + i] *= g
    return out, repaired


def active_rms_db(samples, sr: int = SAMPLE_RATE, rel_threshold: float = TRIM_REL_THRESHOLD,
                  frame_ms: int = SILENCE_FRAME_MS) -> tuple:
    """(активный RMS речи, пик): RMS кадров frame_ms, которые не тише порога тишины.

    Кадр тихий, если его RMS < max(TRIM_ABS_THRESHOLD, rel_threshold * peak). Чистый Python
    (без numpy): пригодно для тестов. Возвращает (active_rms, peak); (0.0, 0.0) для пустого аудио.
    """
    if hasattr(samples, "tolist"):
        samples = samples.tolist()
    n = len(samples)
    if n == 0:
        return 0.0, 0.0
    peak = 0.0
    for v in samples:
        if v < 0:
            v = -v
        if v > peak:
            peak = v
    thr = max(TRIM_ABS_THRESHOLD, rel_threshold * peak)
    frame = max(1, int(sr * frame_ms / 1000))
    acc = 0.0
    count = 0
    start = 0
    while start < n:
        end = min(n, start + frame)
        s = 0.0
        for v in samples[start:end]:
            s += v * v
        if (s / (end - start)) ** 0.5 >= thr:
            acc += s
            count += end - start
        start = end
    if count == 0:
        return 0.0, peak
    return (acc / count) ** 0.5, peak


def postprocess_audio(samples, sr: int = SAMPLE_RATE) -> tuple:
    """Полная подготовка клипа к кодированию; возвращает (audio float32, статистика).

    1) trim_silence — обрезка краёв по пиковому порогу;
    2) trim_quiet_edges — срез «мёртвых» тихих краёв по RMS-огибающей (остаток <= TRIM_LEAD/TAIL_MS);
    3) suppress_inner_pauses — внутренние паузы >= INNER_PAUSE_DETECT_MS (350 мс) сжимаются до
       INNER_PAUSE_REPAIR_MS (150 мс);
    4) контроль: после сжатия внутренних пауз >= MAX_INNER_PAUSE_MS (400 мс) быть не должно (иначе
       SynthesisError — клип не записывается и попадёт в errors.json);
    5) громкость: если активная речь (RMS кадров выше порога тишины) тише ACTIVE_RMS_FLOOR_DBFS
       (-22 dBFS), клип поднимается до ACTIVE_RMS_TARGET_DBFS (-20 dBFS), но не выше пика
       PEAK_CEILING (0.98) и не больше MAX_GAIN (6x).
    """
    import numpy as np

    arr, stats = trim_silence(samples, sr)
    arr, edge_stats = trim_quiet_edges(arr, sr)
    stats.update(edge_stats)
    pauses_before = inner_pauses(arr, sr, min_ms=INNER_PAUSE_DETECT_MS)
    repaired = []
    if pauses_before:
        arr, repaired = suppress_inner_pauses(arr, sr, min_ms=INNER_PAUSE_DETECT_MS)
        after = inner_pauses(arr, sr, min_ms=MAX_INNER_PAUSE_MS)
        if after:
            raise SynthesisError(
                "внутренняя пауза осталась после сжатия: " + ", ".join(f"{p['durMs']} мс" for p in after)
            )
    arr = np.asarray(arr, dtype="float32").reshape(-1)
    stats["inner_pauses_before_ms"] = [p["durMs"] for p in pauses_before]
    stats["inner_pauses_cut_ms"] = [p["cutMs"] for p in repaired]
    active_rms, peak = active_rms_db(arr, sr)
    gain = 1.0
    if 0.0 < active_rms < 10 ** (ACTIVE_RMS_FLOOR_DBFS / 20.0) and peak > 0.0:
        gain = min(
            (10 ** (ACTIVE_RMS_TARGET_DBFS / 20.0)) / active_rms,
            MAX_GAIN,
            PEAK_CEILING / peak,
        )
        if gain > 1.0:
            arr = (arr * gain).astype("float32")
        else:
            gain = 1.0
    stats["peak_before_gain"] = round(peak, 4)
    stats["active_rms_before_gain_db"] = round(20 * math.log10(active_rms), 1) if active_rms > 0 else None
    stats["gain"] = round(gain, 3)
    stats["peak"] = round(peak * gain, 4)
    stats["duration_sec"] = round(arr.size / sr, 3)
    return arr, stats


def mp3_duration(path: Path):
    """Длительность MP3 в секундах (mutagen, если установлен)."""
    try:
        from mutagen.mp3 import MP3

        return round(float(MP3(str(path)).info.length), 3)
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Провайдеры синтеза
# ---------------------------------------------------------------------------

class KokoroSynth:
    def __init__(self, voice: str, model_dir: Path, threads: int | None = None):
        try:
            import torch
            from kokoro import KModel
            from misaki import espeak
        except Exception as exc:  # pragma: no cover - зависит от окружения
            raise ProviderUnavailable(
                "Провайдер kokoro недоступен: не импортируются kokoro/misaki/torch "
                f"({type(exc).__name__}: {exc}). Установите scripts/audio-requirements.txt в виртуальное окружение."
            ) from exc

        model_dir = Path(model_dir)
        missing = [n for n in ("config.json", "kokoro_kazakh.pth", f"{voice}.pt") if not (model_dir / n).is_file()]
        if missing:
            raise ProviderUnavailable(
                f"Модель Kokoro не найдена в {model_dir}: нет {', '.join(missing)}. "
                "Укажите --model-dir или переменную окружения KOKORO_MODEL_DIR (модель хранится вне репозитория)."
            )
        if threads:
            torch.set_num_threads(int(threads))
        self.torch = torch
        self.g2p = espeak.EspeakG2P(language="kk")
        self.model = KModel(
            repo_id="hexgrad/Kokoro-82M",
            config=str(model_dir / "config.json"),
            model=str(model_dir / "kokoro_kazakh.pth"),
        ).eval()
        self.voicepack = torch.load(str(model_dir / f"{voice}.pt"), map_location="cpu", weights_only=True)
        self.voice_id = f"kokoro:{voice}"
        self.threads = torch.get_num_threads()

    def synthesize(self, normalized_text: str):
        phonemes, _ = self.g2p(normalized_text)
        if not phonemes or not phonemes.strip():
            raise SynthesisError("g2p вернул пустые фонемы")
        index = min(len(phonemes) - 1, int(self.voicepack.shape[0]) - 1)
        ref_s = self.voicepack[index]
        with self.torch.no_grad():
            audio = self.model(phonemes, ref_s, speed=1.0)
        arr = audio.detach().cpu().numpy().astype("float32").reshape(-1)
        if arr.size == 0:
            raise SynthesisError("модель вернула пустое аудио")
        return arr


class AzureSynth:
    def __init__(self, voice: str):
        key = os.environ.get("AZURE_SPEECH_KEY", "").strip()
        region = os.environ.get("AZURE_SPEECH_REGION", "").strip()
        if not key or not region:
            raise ProviderUnavailable(
                "Провайдер azure отключён: не заданы переменные окружения AZURE_SPEECH_KEY и "
                "AZURE_SPEECH_REGION. Укажите ключ и регион ресурса Azure AI Speech (Speech) в "
                "переменных окружения; ключ не должен попадать в файлы репозитория и в чат."
            )
        self._key = key
        self._region = region
        self.voice = voice
        self.voice_id = f"azure:{voice}"

    def synthesize(self, normalized_text: str):
        ssml = (
            '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="kk-KZ">'
            f'<voice name="{self.voice}">{html.escape(normalized_text, quote=False)}</voice></speak>'
        )
        request = urllib.request.Request(
            f"https://{self._region}.tts.speech.microsoft.com/cognitiveservices/v1",
            data=ssml.encode("utf-8"),
            method="POST",
            headers={
                "Ocp-Apim-Subscription-Key": self._key,
                "Content-Type": "application/ssml+xml",
                "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
                "User-Agent": "kazakh-trainer-build-audio/1.0",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                data = response.read()
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:300]
            raise SynthesisError(f"Azure HTTP {exc.code}: {detail}") from exc
        except urllib.error.URLError as exc:
            raise SynthesisError(f"Azure: сетевая ошибка: {exc.reason}") from exc
        if not data:
            raise SynthesisError("Azure вернул пустой ответ")
        return decode_audio_to_float(data, sr=SAMPLE_RATE)


class EdgeSynth:
    """edge-tts (Microsoft Edge Read Aloud). Один вызов synthesize — один клип.

    Повторы с экспоненциальной паузой при сетевых ошибках, HTTP 403/429/5xx и обрыве
    соединения; ограничение параллельности — пул потоков в _run (EDGE_MAX_CONCURRENCY).
    """

    def __init__(self, voice: str):
        try:
            import aiohttp
            import edge_tts
        except Exception as exc:  # pragma: no cover - зависит от окружения
            raise ProviderUnavailable(
                "Провайдер edge недоступен: не импортируется edge-tts/aiohttp "
                f"({type(exc).__name__}: {exc}). Установите scripts/audio-requirements.txt в виртуальное окружение."
            ) from exc
        self.edge_tts = edge_tts
        self.aiohttp = aiohttp
        self.voice = voice
        self.voice_id = f"edge:{voice}"

    def _synthesize_once(self, normalized_text: str) -> bytes:
        async def collect() -> bytes:
            communicate = self.edge_tts.Communicate(normalized_text, self.voice, max_retries=2, retry_delay=1.0)
            chunks = []
            async for chunk in communicate.stream():
                if chunk["type"] == "audio":
                    chunks.append(chunk["data"])
            return b"".join(chunks)

        return asyncio.run(collect())

    def synthesize(self, normalized_text: str):
        last_exc = None
        for attempt in range(1, EDGE_MAX_ATTEMPTS + 1):
            try:
                data = self._synthesize_once(normalized_text)
                if not data:
                    raise SynthesisError("edge-tts вернул пустое аудио")
                return decode_audio_to_float(data, sr=SAMPLE_RATE)
            except self.aiohttp.ClientResponseError as exc:
                last_exc = exc
                if exc.status not in EDGE_RETRYABLE_STATUSES:
                    raise SynthesisError(f"edge-tts HTTP {exc.status}: {exc.message}") from exc
            except Exception as exc:  # сеть, обрыв, таймаут, ошибки edge_tts
                last_exc = exc
            if attempt >= EDGE_MAX_ATTEMPTS:
                break
            delay = min(EDGE_RETRY_MAX_SEC, EDGE_RETRY_BASE_SEC * (2 ** (attempt - 1)))
            delay *= 0.75 + random.random() * 0.5
            print(
                f"edge: {type(last_exc).__name__}: {str(last_exc)[:160]} — повтор {attempt}/{EDGE_MAX_ATTEMPTS - 1} через {delay:.1f} с",
                file=sys.stderr, flush=True,
            )
            time.sleep(delay)
        if isinstance(last_exc, SynthesisError):
            raise last_exc
        raise SynthesisError(f"edge-tts: {type(last_exc).__name__}: {last_exc}")


def create_synth(provider: str, voice: str, args) -> object:
    if provider == "kokoro":
        model_dir = args.model_dir or os.environ.get("KOKORO_MODEL_DIR") or str(ROOT / "models" / "kokoro-tts-kazakh")
        return KokoroSynth(voice, Path(model_dir), threads=args.threads)
    if provider == "edge":
        return EdgeSynth(voice)
    return AzureSynth(voice)


# ---------------------------------------------------------------------------
# Данные: чтение категорий, выборка, патч поля au
# ---------------------------------------------------------------------------

def load_categories(data_dir: Path, only_ids: list) -> list:
    if not data_dir.is_dir():
        raise FatalError(f"Каталог данных не найден: {data_dir}")
    files = sorted(data_dir.glob("*.json"), key=lambda p: p.name)
    if not files:
        raise FatalError(f"В {data_dir} нет файлов *.json")
    categories = []
    for path in files:
        raw_text = path.read_bytes().decode("utf-8")
        data = json.loads(raw_text)
        cat_id = data.get("id") or path.stem
        words = data.get("words")
        if not isinstance(words, list):
            raise FatalError(f"{path.name}: нет списка words")
        categories.append({"file": path, "id": cat_id, "data": data, "raw_text": raw_text})
    if only_ids:
        known = {c["id"] for c in categories}
        unknown = [x for x in only_ids if x not in known]
        if unknown:
            raise FatalError(
                f"Неизвестные темы в --only: {', '.join(unknown)}. Доступны: {', '.join(sorted(known))}"
            )
        categories = [c for c in categories if c["id"] in set(only_ids)]
    return categories


def even_sample(pool: list, k: int) -> list:
    """Детерминированная равномерная выборка k элементов из пула (сохраняет порядок)."""
    if k <= 0 or not pool:
        return []
    if k >= len(pool):
        return list(pool)
    n = len(pool)
    return [pool[(j * n) // k] for j in range(k)]


def select_clips(categories: list, limit: int | None) -> list:
    """Возвращает список (cat_id, index, kind, raw_text) в порядке (тема, индекс, слово/пример)."""
    words_pool = []
    examples_pool = []
    for cat in categories:
        for index, word in enumerate(cat["data"]["words"]):
            words_pool.append((cat["id"], index, "w", word["kk"]))
            examples_pool.append((cat["id"], index, "e", word["ex"]))
    if limit is None:
        selected = words_pool + examples_pool
    else:
        n_words = (limit + 1) // 2
        n_examples = limit // 2
        selected = even_sample(words_pool, n_words) + even_sample(examples_pool, n_examples)
    order = {"w": 0, "e": 1}
    selected.sort(key=lambda c: (c[0], c[1], order[c[2]]))
    return selected


# ---------------------------------------------------------------------------
# Разбор текстов (dry-run)
# ---------------------------------------------------------------------------

def filter_clips(clips: list, categories: list, specs: list) -> list:
    """Оставляет клипы по --clip ID[.w|.e]; ID — catId + ':' + kk.toLowerCase()."""
    words_by_cat = {c["id"]: c["data"]["words"] for c in categories}
    known = set()
    for cat in categories:
        for word in cat["data"]["words"]:
            known.add(manifest_word_id(cat["id"], word["kk"]))
    wanted = []
    for raw in specs:
        spec = (raw or "").strip()
        if not spec:
            continue
        kind = None
        for suffix in (".w", ".e"):
            if spec.endswith(suffix):
                kind = suffix[1]
                spec = spec[: -len(suffix)]
                break
        wanted.append((spec, kind))
    unknown = sorted({sid for sid, _ in wanted if sid not in known})
    if unknown:
        raise FatalError(
            f"Неизвестные слова в --clip: {', '.join(unknown)} "
            "(ожидается id вида catId:слово в нижнем регистре или catId:слово.w|.e)"
        )
    out = []
    for cat_id, index, kind, raw in clips:
        wid = manifest_word_id(cat_id, words_by_cat[cat_id][index]["kk"])
        if any(wid == sid and (wk is None or wk == kind) for sid, wk in wanted):
            out.append((cat_id, index, kind, raw))
    return out


def _length_stats(values: list) -> dict:
    if not values:
        return {"min": 0, "median": 0, "max": 0}
    ordered = sorted(values)
    return {"min": ordered[0], "median": ordered[len(ordered) // 2], "max": ordered[-1]}


def run_dry_run(clips: list, provider: str, voice: str, voice_id: str, out_dir: Path | None, pending: int, cached: int) -> dict:
    lists = {
        "digits": [], "latin": [], "abbreviations": [], "unusual_chars": [],
        "empty": [], "empty_after_normalization": [], "too_long": [],
    }
    abbr_counts = {}
    abbr_expanded = {}
    unusual_counts = {}
    changed = []
    dup_groups = {}
    word_lengths = []
    example_lengths = []

    for cat_id, index, kind, raw in clips:
        info = analyze_text(raw)
        entry = {"catId": cat_id, "index": index, "kind": kind, "text": raw}
        norm = normalize_text(raw)
        if info["empty"]:
            lists["empty"].append(entry)
        if not norm:
            lists["empty_after_normalization"].append(entry)
        if info["digits"]:
            lists["digits"].append(entry)
        if info["latin"]:
            lists["latin"].append(entry)
        for token in info["abbreviations"]:
            lists["abbreviations"].append({**entry, "token": token})
            abbr_counts[token] = abbr_counts.get(token, 0) + 1
        for token in ABBREVIATIONS:
            count = raw.count(token)
            if count:
                expanded = abbr_expanded.setdefault(token, {"count": 0, "expansion": ABBREVIATIONS[token]})
                expanded["count"] += count
        if info["unusual_chars"]:
            lists["unusual_chars"].append({**entry, "chars": info["unusual_chars"]})
            for ch in info["unusual_chars"]:
                unusual_counts[ch] = unusual_counts.get(ch, 0) + 1
        limit_len = LONG_WORD_CHARS if kind == "w" else LONG_EXAMPLE_CHARS
        if len(raw) > limit_len:
            lists["too_long"].append({**entry, "chars": len(raw)})
        if raw != norm:
            changed.append({**entry, "normalized": norm})
        key = norm.lower()
        if key:
            dup_groups.setdefault(key, []).append(entry)
        (word_lengths if kind == "w" else example_lengths).append(len(raw))

    duplicates = [{"normalized": k, "clips": v} for k, v in dup_groups.items() if len(v) > 1]
    report = {
        "dryRun": True,
        "provider": provider,
        "voice": voice,
        "voiceId": voice_id,
        "clips": len(clips),
        "words": sum(1 for c in clips if c[2] == "w"),
        "examples": sum(1 for c in clips if c[2] == "e"),
        "pending": pending,
        "cached": cached,
        "length": {"words": _length_stats(word_lengths), "examples": _length_stats(example_lengths)},
        "issues": {
            "digits": {"count": len(lists["digits"]), "items": lists["digits"][:200], "truncated": len(lists["digits"]) > 200},
            "latin": {"count": len(lists["latin"]), "items": lists["latin"][:200], "truncated": len(lists["latin"]) > 200},
            "abbreviations": {
                "count": len(lists["abbreviations"]),
                "unique": abbr_counts,
                "items": lists["abbreviations"][:200],
                "truncated": len(lists["abbreviations"]) > 200,
            },
            "abbreviationExpansions": abbr_expanded,
            "unusualChars": {
                "count": len(lists["unusual_chars"]),
                "chars": unusual_counts,
                "items": lists["unusual_chars"][:200],
                "truncated": len(lists["unusual_chars"]) > 200,
            },
            "empty": {"count": len(lists["empty"]), "items": lists["empty"][:200]},
            "emptyAfterNormalization": {"count": len(lists["empty_after_normalization"]), "items": lists["empty_after_normalization"][:200]},
            "tooLong": {"count": len(lists["too_long"]), "items": lists["too_long"][:200]},
            "duplicates": {"groups": len(duplicates), "items": duplicates[:100]},
            "normalizedChanged": {"count": len(changed), "samples": changed[:30]},
        },
    }

    lines = []
    lines.append("=== Разбор текстов (dry-run, синтез не выполняется) ===")
    lines.append(f"Провайдер: {provider}, голос: {voice}, идентификатор голоса: {voice_id}")
    lines.append(f"Клипов в выборке: {report['clips']} (слов: {report['words']}, примеров: {report['examples']})")
    lines.append(f"К генерации: {pending}, уже готово (кэш): {cached}")
    wl, el = report["length"]["words"], report["length"]["examples"]
    lines.append(f"Длина слов (симв.): мин {wl['min']}, медиана {wl['median']}, макс {wl['max']}")
    lines.append(f"Длина примеров (симв.): мин {el['min']}, медиана {el['median']}, макс {el['max']}")
    lines.append("Проблемные случаи:")
    lines.append(f"  цифры: {len(lists['digits'])}")
    lines.append(f"  латиница: {len(lists['latin'])}")
    lines.append(f"  сокращения (неизвестные): {len(lists['abbreviations'])}" + (f" ({', '.join(f'{k}: {v}' for k, v in abbr_counts.items())})" if abbr_counts else ""))
    if abbr_expanded:
        lines.append("  сокращения (раскрываются словарём): " + ", ".join(f"{k} x{v['count']}" for k, v in abbr_expanded.items()))
    lines.append(f"  необычные символы: {len(lists['unusual_chars'])}" + (f" ({unusual_counts})" if unusual_counts else ""))
    lines.append(f"  пустые строки: {len(lists['empty'])}")
    lines.append(f"  пустые после нормализации: {len(lists['empty_after_normalization'])}")
    lines.append(f"  слишком длинные (слово > {LONG_WORD_CHARS}, пример > {LONG_EXAMPLE_CHARS}): {len(lists['too_long'])}")
    lines.append(f"  дубли текста: {len(duplicates)} групп")
    lines.append(f"  изменено нормализацией: {len(changed)}")

    def _show(title, items, fmt):
        if not items:
            return
        lines.append(f"{title}:")
        for item in items[:50]:
            lines.append("  - " + fmt(item))
        if len(items) > 50:
            lines.append(f"  ... ещё {len(items) - 50}")

    _show("Цифры", lists["digits"], lambda e: f"{e['catId']}[{e['index']}].{e['kind']}: {e['text']}")
    _show("Латиница", lists["latin"], lambda e: f"{e['catId']}[{e['index']}].{e['kind']}: {e['text']}")
    _show("Неизвестные сокращения", lists["abbreviations"], lambda e: f"{e['catId']}[{e['index']}].{e['kind']}: {e['token']} — {e['text']}")
    _show("Необычные символы", lists["unusual_chars"], lambda e: f"{e['catId']}[{e['index']}].{e['kind']}: {''.join(e['chars'])!r} — {e['text']}")
    _show("Пустые строки", lists["empty"], lambda e: f"{e['catId']}[{e['index']}].{e['kind']}")
    _show("Слишком длинные", lists["too_long"], lambda e: f"{e['catId']}[{e['index']}].{e['kind']} ({e['chars']} симв.)")
    _show("Дубли", duplicates, lambda d: f"{d['normalized']!r}: " + ", ".join(f"{e['catId']}[{e['index']}].{e['kind']}" for e in d["clips"]))
    if changed:
        lines.append("Изменено нормализацией (примеры):")
        for e in changed[:15]:
            lines.append(f"  - {e['catId']}[{e['index']}].{e['kind']}: «{e['text']}» -> «{e['normalized']}»")
        if len(changed) > 15:
            lines.append(f"  ... ещё {len(changed) - 15}")

    print("\n".join(lines), flush=True)

    if out_dir is not None:
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "dry-run.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print(f"Отчёт dry-run сохранён: {out_dir / 'dry-run.json'}", flush=True)
    return report


# ---------------------------------------------------------------------------
# Планирование и генерация
# ---------------------------------------------------------------------------

def build_plan(clips: list, categories: list, voice_id: str, audio_dir: Path, manifest_map: dict,
               force: bool, pilot: bool, errors: list, repo_words: dict | None = None) -> list:
    words_by_cat = {c["id"]: c["data"]["words"] for c in categories}
    repo_words = repo_words or {}
    plan = []
    for cat_id, index, kind, raw in clips:
        norm = normalize_text(raw)
        if not norm:
            errors.append({
                "catId": cat_id, "index": index, "kind": kind, "text": raw,
                "error": "пустой текст после нормализации",
            })
            continue
        word = words_by_cat[cat_id][index]
        word_id = manifest_word_id(cat_id, word["kk"])
        name = clip_name(voice_id, norm)
        path = audio_dir / cat_id / name
        rel = f"{cat_id}/{name}"
        key = manifest_key(cat_id, index, kind)
        if pilot:
            entry = manifest_map.get(key)
            cached = (
                not force and entry is not None and entry.get("name") == name
                and path.is_file() and path.stat().st_size > 0
            )
        else:
            entry = repo_words.get(word_id)
            cached = (
                not force and isinstance(entry, dict) and entry.get(kind) == name
                and path.is_file() and path.stat().st_size > 0
            )
        plan.append({
            "catId": cat_id, "index": index, "kind": kind, "text": raw, "normalized": norm,
            "name": name, "path": path, "rel": rel, "key": key, "wordId": word_id, "cached": cached,
        })
    return plan

def _duration_warning(kind: str, duration) -> str | None:
    if duration is None:
        return None
    lo, hi = DURATION_RANGES[kind]
    if duration > DURATION_HARD_MAX:
        return f"длиннее {DURATION_HARD_MAX:g} с"
    if duration < lo or duration > hi:
        return f"вне ожидаемого диапазона {lo:g}–{hi:g} с"
    return None


def main(argv=None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    parser = argparse.ArgumentParser(
        description="Генерация озвучки слов и примеров курса (провайдеро-независимый конвейер).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Примеры:\n"
            "  python scripts/build-audio.py --provider edge --dry-run\n"
            "  python scripts/build-audio.py --provider edge\n"
            "  python scripts/build-audio.py --provider edge --only food --force\n"
            "  python scripts/build-audio.py --provider edge --clip words:бірақ.e --force\n"
            "  python scripts/build-audio.py --provider edge --limit 150 --out pilot --bitrate 24\n"
            "  python scripts/build-audio.py --verify\n"
            "  python scripts/build-audio.py --provider azure --only city   (нужны AZURE_SPEECH_KEY и AZURE_SPEECH_REGION)\n"
        ),
    )
    parser.add_argument("--provider", choices=PROVIDERS, default="kokoro", help="TTS-провайдер (по умолчанию kokoro)")
    parser.add_argument("--voice", default=None, help="голос провайдера (по умолчанию km_m1 / kk-KZ-AigulNeural)")
    parser.add_argument("--only", action="append", default=None, metavar="CAT[,CAT]",
                        help="только указанная тема (catId), можно списком через запятую или несколько --only")
    parser.add_argument("--clip", action="append", default=None, metavar="ID[.w|.e]",
                        help="только указанное слово (id вида catId:слово) или клип (catId:слово.w|.e); можно несколько раз")
    parser.add_argument("--force", action="store_true", help="перегенерировать выбранные клипы, даже если готовы")
    parser.add_argument("--dry-run", action="store_true", help="только разбор текстов, без синтеза и записи аудио")
    parser.add_argument("--verify", action="store_true",
                        help="проверить манифест и файлы public/audio по текстам data/words/*.json, без синтеза")
    parser.add_argument("--limit", type=int, default=None, metavar="N",
                        help="выборка из N клипов (ceil(N/2) слов и floor(N/2) примеров равномерно по темам)")
    parser.add_argument("--out", default=None, metavar="DIR",
                        help="режим пилота: писать клипы и пилотный manifest.json в DIR, не трогать public/audio и data/words/*.json")
    parser.add_argument("--bitrate", type=int, default=DEFAULT_BITRATE_KBPS, metavar="KBPS",
                        help=f"битрейт MP3, кбит/с (по умолчанию {DEFAULT_BITRATE_KBPS})")
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA_DIR), metavar="DIR",
                        help="каталог data/words (по умолчанию data/words репозитория)")
    parser.add_argument("--audio-dir", default=str(DEFAULT_AUDIO_DIR), metavar="DIR",
                        help="каталог клипов в обычном режиме (по умолчанию public/audio)")
    parser.add_argument("--model-dir", default=None, metavar="DIR",
                        help="каталог модели Kokoro (по умолчанию KOKORO_MODEL_DIR или models/kokoro-tts-kazakh)")
    parser.add_argument("--threads", type=int, default=None, help="число потоков torch для Kokoro")
    args = parser.parse_args(argv)

    try:
        return _run(args)
    except FatalError as exc:
        print(f"ОШИБКА: {exc}", file=sys.stderr, flush=True)
        return 2


def decode_mp3_std(path: Path, sr: int = SAMPLE_RATE):
    """Декодирует MP3 в моно float (array('f'), stdlib) через ffmpeg; None при ошибке.

    Не требует numpy: используется и конвейером (check_encoded_clip), и --verify.
    """
    try:
        exe = ffmpeg_exe()
    except FatalError:
        return None
    proc = subprocess.run(
        [exe, "-hide_banner", "-loglevel", "error", "-i", str(path),
         "-f", "f32le", "-ac", "1", "-ar", str(sr), "pipe:1"],
        capture_output=True,
    )
    if proc.returncode != 0:
        return None
    raw = proc.stdout[: len(proc.stdout) - (len(proc.stdout) % 4)]
    if not raw:
        return None
    samples = array.array("f")
    samples.frombytes(raw)
    if sys.byteorder != "little":
        samples.byteswap()
    return samples


def clip_pause_issues(samples, sr: int = SAMPLE_RATE) -> list:
    """Нарушения клипа по аудио: внутренние паузы и тихие начало/хвост >= MAX_INNER_PAUSE_MS."""
    issues = []
    for pause in inner_pauses(samples, sr=sr):
        issues.append(f"внутренняя пауза {pause['durMs']} мс ({pause['startMs']}–{pause['endMs']} мс)")
    lead, tail = edge_quiet_ms(samples, sr=sr)
    if lead >= MAX_INNER_PAUSE_MS:
        issues.append(f"тихое начало {lead} мс")
    if tail >= MAX_INNER_PAUSE_MS:
        issues.append(f"тихий хвост {tail} мс")
    return issues


def check_encoded_clip(path: Path, active_before_db=None, sr: int = SAMPLE_RATE):
    """Проверка закодированного MP3: {"issues": [...], "loss_db": ...} или None, если не декодирован.

    loss_db — потеря активной громкости речи (дБ) относительно аудио до кодирования
    (active_before_db — активный RMS до кодирования, dBFS).
    """
    samples = decode_mp3_std(path, sr=sr)
    if not samples:
        return None
    issues = clip_pause_issues(samples, sr=sr)
    loss = None
    if active_before_db is not None:
        active_after, _peak = active_rms_db(samples, sr)
        if active_after > 0:
            loss = round(active_before_db - 20 * math.log10(active_after), 1)
    return {"issues": issues, "loss_db": loss}


def verify_audio_pauses(audio_dir: Path, rel_paths: list, workers: int = 6):
    """Проверка внутренних пауз и тихих краёв клипов (декодирование MP3 через ffmpeg, stdlib).

    Возвращает (checked, skipped_reason, violations). Если ffmpeg недоступен, checked=0,
    skipped_reason — причина, violations пуст: --verify не требует ffmpeg и numpy.
    """
    try:
        ffmpeg_exe()
    except FatalError as exc:
        return 0, str(exc), []
    if not rel_paths:
        return 0, None, []

    def check_one(rel: str):
        samples = decode_mp3_std(audio_dir / rel, sr=16000)
        if not samples:
            return rel, "ffmpeg не декодировал файл"
        issues = clip_pause_issues(samples, sr=16000)
        return rel, "; ".join(issues) if issues else None

    violations = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for rel, issue in pool.map(check_one, rel_paths):
            if issue:
                violations.append((rel, issue))
    return len(rel_paths), None, violations


def run_verify(categories: list, audio_dir: Path) -> int:
    """Режим --verify: пересчитывает ожидаемые имена из текстов и сверяет манифест и файлы."""
    manifest_path = audio_dir / "manifest.json"
    if not manifest_path.is_file():
        print(f"ОШИБКА: манифест не найден: {manifest_path}", file=sys.stderr, flush=True)
        return 1
    raw = manifest_path.read_text(encoding="utf-8")
    try:
        data = json.loads(raw)
    except Exception as exc:
        print(f"ОШИБКА: manifest.json не разбирается: {exc}", file=sys.stderr, flush=True)
        return 1
    problems = []
    if data.get("version") != MANIFEST_VERSION:
        problems.append(f"version = {data.get('version')!r}, ожидается {MANIFEST_VERSION}")
    voice_id = data.get("voice")
    known = {f"{p}:{v}" for p, voices in VOICES.items() for v in voices}
    if not isinstance(voice_id, str) or voice_id not in known:
        problems.append(f"voice = {voice_id!r}: ожидается один из {', '.join(sorted(known))}")
        voice_id = None
    words = data.get("words")
    if not isinstance(words, dict):
        problems.append("words отсутствует или не объект")
        words = {}

    expected = {}
    for cat in categories:
        for word in cat["data"]["words"]:
            wid = manifest_word_id(cat["id"], word["kk"])
            if wid in expected:
                problems.append(f"id слова встречается дважды в data: {wid}")
                continue
            exp = {"catId": cat["id"]}
            for kind, key in (("w", "kk"), ("e", "ex")):
                norm = normalize_text(word[key])
                if not norm:
                    problems.append(f"{wid}.{kind}: пустой текст после нормализации")
                    continue
                if voice_id:
                    exp[kind] = clip_name(voice_id, norm)
            expected[wid] = exp

    missing_ids = sorted(set(expected) - set(words))
    extra_ids = sorted(set(words) - set(expected))
    if missing_ids:
        problems.append(f"в манифесте нет {len(missing_ids)} слов из data: {', '.join(missing_ids[:5])}")
    if extra_ids:
        problems.append(f"в манифесте {len(extra_ids)} лишних ключей: {', '.join(extra_ids[:5])}")

    referenced = {"manifest.json"}
    mismatched = []
    missing_files = []
    empty_files = []
    for wid in sorted(set(expected) & set(words)):
        exp = expected[wid]
        entry = words[wid]
        if not isinstance(entry, dict):
            mismatched.append(f"{wid}: запись не объект")
            continue
        extra_keys = sorted(set(entry) - {"w", "e"})
        if extra_keys:
            mismatched.append(f"{wid}: лишние поля {extra_keys}")
        for kind in ("w", "e"):
            name = entry.get(kind)
            if kind in exp and name != exp[kind]:
                mismatched.append(f"{wid}.{kind}: {name!r} != ожидаемого {exp[kind]!r}")
            if not isinstance(name, str) or not name:
                continue
            rel = f"{exp['catId']}/{name}"
            referenced.add(rel)
            path = audio_dir / exp["catId"] / name
            if not path.is_file():
                missing_files.append(rel)
            elif path.stat().st_size == 0:
                empty_files.append(rel)

    extra_files = []
    total_bytes = 0
    file_count = 0
    if audio_dir.is_dir():
        for path in sorted(audio_dir.rglob("*")):
            if not path.is_file():
                continue
            total_bytes += path.stat().st_size
            rel = path.relative_to(audio_dir).as_posix()
            if rel not in referenced:
                extra_files.append(rel)
            else:
                file_count += 1

    pause_checked, pause_skipped, pause_violations = verify_audio_pauses(
        audio_dir, sorted(rel for rel in referenced if rel != "manifest.json")
    )
    if pause_violations:
        problems.append(f"внутренние паузы/тихие края >= {MAX_INNER_PAUSE_MS} мс: {len(pause_violations)}")
        problems.extend(f"  {rel}: {issue}" for rel, issue in pause_violations[:10])
    if mismatched:
        problems.append(f"несовпадений имён в манифесте: {len(mismatched)}")
        problems.extend("  " + item for item in mismatched[:10])
    if missing_files:
        problems.append(f"нет файлов: {len(missing_files)}")
        problems.extend("  " + item for item in missing_files[:10])
    if empty_files:
        problems.append(f"пустых файлов: {len(empty_files)}")
        problems.extend("  " + item for item in empty_files[:10])
    if extra_files:
        problems.append(f"лишних файлов в {audio_dir}: {len(extra_files)}")
        problems.extend("  " + item for item in extra_files[:10])
    if voice_id and words and raw != render_manifest(voice_id, words):
        problems.append("manifest.json не в каноническом формате (ключи, отступы или порядок полей)")
    if total_bytes > AUDIO_HARD_LIMIT_BYTES:
        problems.append(f"суммарный размер {total_bytes} Б больше предела {AUDIO_HARD_LIMIT_BYTES} Б")

    print(f"Проверка: {manifest_path}", flush=True)
    print(f"  голос: {voice_id}; слов в data: {len(expected)}; записей в манифесте: {len(words)}", flush=True)
    print(f"  файлов по манифесту: {len(referenced) - 1}; найдено допустимых файлов: {file_count}; "
          f"байт всего: {total_bytes} ({total_bytes / 1e6:.2f} МБ)", flush=True)
    if pause_skipped:
        print(f"  проверка внутренних пауз пропущена: {pause_skipped}", flush=True)
    else:
        print(f"  проверка внутренних пауз (ffmpeg, порог {MAX_INNER_PAUSE_MS} мс): файлов {pause_checked}, "
              f"нарушений {len(pause_violations)}", flush=True)
    if problems:
        print("НАЙДЕНЫ РАСХОЖДЕНИЯ:", flush=True)
        for item in problems:
            print("  - " + item, flush=True)
        return 1
    print("OK: манифест и файлы совпадают с ожидаемыми именами из data/words/*.json; "
          "внутренние паузы и тихие края в норме" + (" (не проверялись: нет ffmpeg)" if pause_skipped else "") + ".", flush=True)
    return 0


def _generate_clip(task: dict, synth, bitrate_kbps: int):
    """Синтез + постобработка (края, паузы, громкость) + кодирование клипа с проверкой MP3.

    После кодирования MP3 декодируется (check_encoded_clip): потеря активной громкости больше
    ENCODE_LOSS_MAX_DB или паузы/тихие края >= MAX_INNER_PAUSE_MS (так ведут себя шипящие
    короткие слова на 24 кбит/с) — повод перекодировать клип с битрейтом HIGH_BITRATE_FALLBACK_KBPS;
    если дефект остался и там, клип считается ошибочным (SynthesisError -> errors.json).
    """
    t0 = time.perf_counter()
    samples = synth.synthesize(task["normalized"])
    synth_sec = time.perf_counter() - t0
    processed, stats = postprocess_audio(samples, sr=SAMPLE_RATE)
    active_before_db = None
    if stats.get("active_rms_before_gain_db") is not None:
        active_before_db = stats["active_rms_before_gain_db"] + 20 * math.log10(max(stats.get("gain", 1.0), 1e-9))
    bitrate = bitrate_kbps
    t1 = time.perf_counter()
    size = encode_mp3(processed, bitrate, task["path"], sr=SAMPLE_RATE)
    check = check_encoded_clip(task["path"], active_before_db)
    if check is None:
        raise SynthesisError("не удалось декодировать только что закодированный MP3 (ffmpeg)")
    retry_reason = None
    if check["issues"]:
        retry_reason = "в MP3 " + "; ".join(check["issues"])
    elif check["loss_db"] is not None and check["loss_db"] > ENCODE_LOSS_MAX_DB:
        retry_reason = f"потеря громкости {check['loss_db']:.1f} дБ при {bitrate} кбит/с"
    if retry_reason and bitrate < HIGH_BITRATE_FALLBACK_KBPS:
        bitrate = HIGH_BITRATE_FALLBACK_KBPS
        size = encode_mp3(processed, bitrate, task["path"], sr=SAMPLE_RATE)
        check = check_encoded_clip(task["path"], active_before_db)
        if check is None:
            raise SynthesisError(f"не удалось декодировать MP3 {bitrate} кбит/с (ffmpeg)")
        if check["issues"]:
            raise SynthesisError(
                f"в MP3 остались паузы/тихие края >= {MAX_INNER_PAUSE_MS} мс: " + "; ".join(check["issues"])
            )
        if check["loss_db"] is not None and check["loss_db"] > ENCODE_LOSS_MAX_DB:
            raise SynthesisError(f"кодирование {bitrate} кбит/с потеряло {check['loss_db']:.1f} дБ громкости")
    elif retry_reason:
        raise SynthesisError(retry_reason)
    encode_sec = time.perf_counter() - t1
    stats["bitrateKbps"] = bitrate
    stats["encode_loss_db"] = check["loss_db"]
    stats["bitrate_retry"] = retry_reason
    return stats, size, synth_sec, encode_sec


def _run(args) -> int:
    if args.limit is not None and args.limit <= 0:
        raise FatalError("--limit должен быть положительным числом")
    if args.bitrate < 8 or args.bitrate > 320:
        raise FatalError("--bitrate должен быть в диапазоне 8–320 кбит/с")
    voice = args.voice or DEFAULT_VOICE[args.provider]
    if voice not in VOICES[args.provider]:
        raise FatalError(
            f"Голос {voice!r} не поддерживается для провайдера {args.provider}. Доступны: {', '.join(VOICES[args.provider])}"
        )
    voice_id = f"{args.provider}:{voice}"

    only_ids = []
    if args.only:
        for chunk in args.only:
            only_ids.extend(x.strip() for x in chunk.split(",") if x.strip())

    out_dir = Path(args.out).resolve() if args.out else None
    pilot = out_dir is not None
    audio_dir = out_dir if pilot else Path(args.audio_dir).resolve()
    data_dir = Path(args.data_dir).resolve()

    all_categories = load_categories(data_dir, [])
    if args.verify:
        return run_verify(all_categories, audio_dir)
    if only_ids:
        known = {c["id"] for c in all_categories}
        unknown = [x for x in only_ids if x not in known]
        if unknown:
            raise FatalError(
                f"Неизвестные темы в --only: {', '.join(unknown)}. Доступны: {', '.join(sorted(known))}"
            )
        categories = [c for c in all_categories if c["id"] in set(only_ids)]
    else:
        categories = all_categories

    clips = select_clips(categories, args.limit)
    if args.clip:
        clips = filter_clips(clips, categories, args.clip)
    if not clips:
        print("Выборка пуста — нечего делать.", file=sys.stderr)
        return 0

    manifest = {"meta": {}, "clips": [], "errors": []}
    manifest_map = {}
    if pilot and (out_dir / "manifest.json").is_file():
        try:
            manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
            manifest.setdefault("meta", {})
            manifest.setdefault("clips", [])
            manifest.setdefault("errors", [])
            manifest_map = {manifest_key(e["catId"], e["index"], e["kind"]): e for e in manifest["clips"]}
        except Exception as exc:
            print(f"Предупреждение: не удалось прочитать manifest.json ({exc}); пересоберу.", file=sys.stderr)

    repo_words, manifest_ok = ({}, False) if pilot else load_repo_manifest(audio_dir, voice_id)

    errors = []
    plan = build_plan(clips, categories, voice_id, audio_dir, manifest_map, args.force, pilot, errors, repo_words)
    pending = [t for t in plan if not t["cached"]]
    cached_count = len(plan) - len(pending)

    if args.dry_run:
        if args.provider == "azure":
            missing_env = [n for n in ("AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION") if not os.environ.get(n, "").strip()]
            if missing_env:
                print(
                    f"Предупреждение: {', '.join(missing_env)} не заданы — синтез Azure недоступен; "
                    "разбор текстов выполнен без него.",
                    flush=True,
                )
        run_dry_run(clips, args.provider, voice, voice_id, out_dir, len(pending), cached_count)
        return 0

    print(
        f"Провайдер {args.provider}, голос {voice} ({voice_id}); клипов в выборке: {len(clips)}; "
        f"к генерации: {len(pending)}, из кэша: {cached_count}; битрейт: {args.bitrate} кбит/с.",
        flush=True,
    )

    synth = None
    load_sec = 0.0
    if pending:
        t_load = time.perf_counter()
        synth = create_synth(args.provider, voice, args)
        load_sec = time.perf_counter() - t_load
        print(f"Синтезатор готов за {load_sec:.2f} с.", flush=True)

    started = time.perf_counter()
    totals = {"synth": 0.0, "encode": 0.0, "audio": 0.0, "bytes": 0, "ok": 0}
    new_entries = {}
    manifest_words_live = {wid: dict(entry) for wid, entry in repo_words.items()}
    checkpoint = {"since": 0}
    aborted = False

    def handle_ok(task, number, stats, size, synth_sec, encode_sec):
        cat_id, kind = task["catId"], task["kind"]
        label = f"[{number}/{len(pending)}] {cat_id}[{task['index']}].{kind}"
        totals["synth"] += synth_sec
        totals["encode"] += encode_sec
        totals["audio"] += stats["duration_sec"]
        totals["bytes"] += size
        totals["ok"] += 1
        duration_mp3 = mp3_duration(task["path"])
        warning = _duration_warning(kind, duration_mp3 if duration_mp3 is not None else stats["duration_sec"])
        stats.update({
            "catId": cat_id,
            "index": task["index"],
            "kind": kind,
            "text": task["text"],
            "normalized": task["normalized"],
            "name": task["name"],
            "file": task["rel"],
            "voiceId": voice_id,
            "provider": args.provider,
            "bitrateKbps": stats.get("bitrateKbps", args.bitrate),
            "bytes": size,
            "mp3DurationSec": duration_mp3,
            "synthSec": round(synth_sec, 3),
            "encodeSec": round(encode_sec, 3),
            "durationWarning": warning,
        })
        new_entries[task["key"]] = stats
        if not pilot:
            entry = dict(manifest_words_live.get(task["wordId"]) or {})
            entry[kind] = task["name"]
            manifest_words_live[task["wordId"]] = entry
            checkpoint["since"] += 1
            if checkpoint["since"] >= MANIFEST_CHECKPOINT_EVERY:
                checkpoint["since"] = 0
                save_repo_manifest(audio_dir, voice_id, manifest_words_live)
        notes = []
        if warning:
            notes.append(warning)
        if stats.get("inner_pauses_cut_ms"):
            notes.append("сжата внутренняя пауза " + ", ".join(str(v) for v in stats.get('inner_pauses_before_ms') or []) + f" мс до {INNER_PAUSE_REPAIR_MS} мс")
        if stats.get("tail_quiet_trimmed_ms", 0) >= 100:
            notes.append(f"срезан тихий хвост {stats['tail_quiet_trimmed_ms']} мс")
        if stats.get("gain", 1.0) != 1.0:
            notes.append(
                f"громкость поднята в x{stats['gain']:.2f} "
                f"(активная речь была {stats.get('active_rms_before_gain_db')} dBFS)"
            )
        if stats.get("bitrateKbps", args.bitrate) != args.bitrate:
            notes.append(
                f"битрейт {stats['bitrateKbps']} кбит/с вместо {args.bitrate} ({stats.get('bitrate_retry')})"
            )
        note = f" [внимание: {'; '.join(notes)}]" if notes else ""
        print(
            f"{label} «{task['normalized']}» -> {task['name']} | {stats['duration_sec']:.2f} с, "
            f"{size} Б | синтез {synth_sec:.2f} с, кодирование {encode_sec:.2f} с{note}",
            flush=True,
        )

    def handle_error(task, number, exc):
        cat_id, kind = task["catId"], task["kind"]
        label = f"[{number}/{len(pending)}] {cat_id}[{task['index']}].{kind}"
        message = str(exc) if isinstance(exc, SynthesisError) else f"{type(exc).__name__}: {exc}"
        errors.append({
            "catId": cat_id, "index": task["index"], "kind": kind, "text": task["text"],
            "normalized": task["normalized"], "error": message,
        })
        print(f"{label}: ОШИБКА — {message}", file=sys.stderr, flush=True)

    if pending:
        if args.provider == "edge" and len(pending) > 1:
            with ThreadPoolExecutor(max_workers=EDGE_MAX_CONCURRENCY, thread_name_prefix="edge") as pool:
                futures = {}
                for number, task in enumerate(pending, 1):
                    futures[pool.submit(_generate_clip, task, synth, args.bitrate)] = (number, task)
                failures_in_row = 0
                for future in as_completed(futures):
                    number, task = futures[future]
                    try:
                        stats, size, synth_sec, encode_sec = future.result()
                    except Exception as exc:  # один сбойный клип не должен ронять конвейер
                        handle_error(task, number, exc)
                        failures_in_row += 1
                        if totals["ok"] == 0 and failures_in_row >= EDGE_ABORT_AFTER_FAILURES:
                            for pending_future in futures:
                                pending_future.cancel()
                            aborted = True
                            break
                        continue
                    failures_in_row = 0
                    handle_ok(task, number, stats, size, synth_sec, encode_sec)
        else:
            for number, task in enumerate(pending, 1):
                try:
                    stats, size, synth_sec, encode_sec = _generate_clip(task, synth, args.bitrate)
                except Exception as exc:
                    handle_error(task, number, exc)
                    continue
                handle_ok(task, number, stats, size, synth_sec, encode_sec)

    elapsed = time.perf_counter() - started
    generated = totals["ok"]
    skipped = cached_count
    failed = len(errors)
    synth_sec_total = totals["synth"]
    encode_sec_total = totals["encode"]
    audio_sec_total = totals["audio"]
    bytes_total = totals["bytes"]

    # Манифест (режим пилота).
    if pilot:
        entries = []
        for task in plan:
            if task["key"] in new_entries:
                entries.append(new_entries[task["key"]])
            else:
                old = manifest_map.get(task["key"])
                if old is not None and old.get("name") == task["name"]:
                    entries.append(old)
        meta = {
            "provider": args.provider,
            "voice": voice,
            "voiceId": voice_id,
            "bitrateKbps": args.bitrate,
            "sampleRate": SAMPLE_RATE,
            "channels": CHANNELS,
            "limit": args.limit,
            "clipsInSelection": len(clips),
            "generated": generated,
            "skippedCached": skipped,
            "failed": failed,
            "elapsedSec": round(elapsed, 2),
            "synthSecTotal": round(synth_sec_total, 2),
            "encodeSecTotal": round(encode_sec_total, 2),
            "modelLoadSec": round(load_sec, 2),
            "audioSecTotal": round(audio_sec_total, 2),
            "bytesTotal": bytes_total,
        }
        manifest = {"meta": meta, "clips": entries, "errors": errors}
        out_dir.mkdir(parents=True, exist_ok=True)
        tmp = out_dir / "manifest.json.tmp"
        tmp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp.replace(out_dir / "manifest.json")

    # Манифест и сиротские файлы (обычный режим репозитория).
    if not pilot:
        cleaned = {}
        for wid, entry in manifest_words_live.items():
            if not isinstance(entry, dict):
                continue
            cat_id = wid.split(":", 1)[0]
            kept = {}
            for kind in ("w", "e"):
                name = entry.get(kind)
                if not isinstance(name, str) or not name:
                    continue
                path = audio_dir / cat_id / name
                if path.is_file() and path.stat().st_size > 0:
                    kept[kind] = name
            if kept:
                cleaned[wid] = kept
        changed = save_repo_manifest(audio_dir, voice_id, cleaned)
        print(
            f"Манифест {audio_dir / 'manifest.json'}: слов {len(cleaned)}"
            + (" (обновлён)" if changed else " (без изменений)"),
            flush=True,
        )
        enabled, scope = orphan_cleanup_policy(manifest_ok, only_ids, bool(args.clip), {c[0] for c in clips})
        if not enabled:
            print(
                "Манифест пересобран с нуля (отсутствовал, битый или чужой голос) — сиротские файлы не удаляются.",
                flush=True,
            )
        else:
            removed = cleanup_orphans(audio_dir, cleaned, only_cat_ids=scope)
            if removed:
                where = f" (только темы: {', '.join(sorted(scope))})" if scope is not None else ""
                print(f"Удалены сиротские файлы{where}: {len(removed)}", flush=True)

    # Отчёт об ошибках.
    if errors:
        report_path = (out_dir or audio_dir) / "errors.json"
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps({"total": len(errors), "errors": errors}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Отчёт об ошибках: {report_path}", file=sys.stderr, flush=True)

    print(
        f"Готово за {elapsed:.2f} с: сгенерировано {generated}, из кэша {skipped}, ошибок {failed}; "
        f"аудио {audio_sec_total:.2f} с, {bytes_total} Б "
        f"(синтез {synth_sec_total:.2f} с, кодирование {encode_sec_total:.2f} с).",
        flush=True,
    )
    if aborted:
        raise FatalError(
            f"Провайдер {args.provider}: первые {EDGE_ABORT_AFTER_FAILURES} клипов подряд не сгенерированы "
            "(сеть, блокировка или троттлинг?). Остановлено, провайдер не подменялся; подробности — в errors.json."
        )
    return 1 if errors else 0

if __name__ == "__main__":
    sys.exit(main())
