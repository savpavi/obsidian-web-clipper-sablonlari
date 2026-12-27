"""Web Clipper şablonlarını hedef vault'un kanonik kurallarına göre denetler.

Kural kaynakları:
  Meta/naming-conventions.md, Meta/tag-taxonomy.md, Meta/vault-structure.md,
  02-Areas/Kisisel/Medya/Medya.base
"""

import re

BEKLENEN_PATH = "00 Inbox"
MEDYA_PATHS = {
    "02-Areas/Kisisel/Medya/Izleme",
    "02-Areas/Kisisel/Medya/Kitaplar",
    "02-Areas/Kisisel/Medya/Oyunlar",
}
BEKLENEN_BEHAVIOR = "create"
BEKLENEN_TYPE = "referans"

REQUIRED_PROPS = {"type", "date", "created", "tags", "source", "source_type", "title"}
MEDYA_REQUIRED_PROPS = {"type", "date", "tags", "medya_turu", "durum", "baslik", "url", "kaynak"}

# Meta/tag-taxonomy.md: "İngilizce sistem-tag YASAK"
FORBIDDEN_TAGS = {
    "clipping", "clippings", "article", "articles", "video", "videos",
    "github", "reddit", "twitter", "instagram", "linkedin", "youtube",
    "shopping", "product", "bookmark", "web", "clip",
}

# Standart inbox şablonları: kaynak, kaynak/<alt>, alan/<alt>, blog/<alt>, eksi
IZINLI_TAG = re.compile(r"^(kaynak(/[a-z0-9-]+)?|alan/[a-z0-9-]+|blog/[a-z0-9-]+|eksi)$")

# Medya katalog şablonları: Medya.base + tag-taxonomy.md
MEDYA_IZINLI_TAG = re.compile(
    r"^(referans|alan/kisisel|kisisel/medya|medya/(film|dizi|mini-dizi|bolum|ozel|kitap|oyun))$"
)

AYIRICI = " -- "


def _props(tmpl):
    return {p["name"]: p.get("value", "") for p in tmpl.get("properties", [])}


def _extract_tag_tokens(raw_tags):
    """Koşullu ({% if ... %}) etiket ifadelerindeki tüm etiket adaylarını çıkarır."""
    parcalar = re.split(r"\{%.*?%\}", raw_tags)
    etiketler = []
    for parca in parcalar:
        for e in parca.split(","):
            e = e.strip()
            if e:
                etiketler.append(e)
    return etiketler


def validate_template(tmpl):
    """Kural ihlallerini açıklayan string listesi döndürür. Boş liste = geçerli."""
    hatalar = []
    ad = tmpl.get("name", "<isimsiz>")
    path = tmpl.get("path")
    medya_mi = path in MEDYA_PATHS

    if path != BEKLENEN_PATH and not medya_mi:
        hatalar.append(f"{ad}: path '{path}' olmalı '{BEKLENEN_PATH}' veya geçerli Medya klasörü")

    if tmpl.get("behavior") != BEKLENEN_BEHAVIOR:
        hatalar.append(f"{ad}: behavior '{BEKLENEN_BEHAVIOR}' olmalı")

    props = _props(tmpl)
    zorunlu = MEDYA_REQUIRED_PROPS if medya_mi else REQUIRED_PROPS

    for eksik in sorted(zorunlu - set(props)):
        hatalar.append(f"{ad}: zorunlu alan eksik: {eksik}")

    if "type" in props and props["type"] != BEKLENEN_TYPE:
        hatalar.append(f"{ad}: type '{props['type']}' olmalı '{BEKLENEN_TYPE}'")

    izinli_re = MEDYA_IZINLI_TAG if medya_mi else IZINLI_TAG
    etiketler = _extract_tag_tokens(props.get("tags", ""))
    for etiket in etiketler:
        if etiket in FORBIDDEN_TAGS:
            hatalar.append(f"{ad}: yasaklı İngilizce etiket: {etiket}")
        elif not izinli_re.match(etiket):
            hatalar.append(f"{ad}: izinsiz etiket biçimi: {etiket}")

    if medya_mi and "kisisel/medya" not in etiketler:
        hatalar.append(f"{ad}: Medya şablonunda 'kisisel/medya' etiketi zorunlu")

    ad_bicimi = tmpl.get("noteNameFormat", "")
    if not medya_mi and ad_bicimi.count(AYIRICI) < 2:
        hatalar.append(f"{ad}: dosya adında ' -- ' ayırıcı deseni eksik")
    if re.search(r"safe_name(?!:linux)", ad_bicimi) or (medya_mi and "safe_name:linux" not in ad_bicimi):
        hatalar.append(f"{ad}: safe_name platform belirtmeli (safe_name:linux)")

    # meta: sözdizimi — {{meta:property:og:x}} veya {{meta:name:x}} olmalı
    hepsi = ad_bicimi + tmpl.get("noteContentFormat", "") + "".join(props.values())
    for bulunan in re.findall(r"\{\{meta:([a-z]+):", hepsi):
        if bulunan not in ("property", "name"):
            hatalar.append(
                f"{ad}: eksik meta sözdizimi 'meta:{bulunan}:' — "
                "'meta:property:' veya 'meta:name:' olmalı"
            )

    notlar_baslik = "## Notlarım" if medya_mi else "## Notlar"
    if notlar_baslik not in tmpl.get("noteContentFormat", ""):
        hatalar.append(f"{ad}: gövdede '{notlar_baslik}' bölümü yok")

    # /pattern/ biçimindeki tetikleyiciler regex'tir — derlenebilir olmalı.
    for tetikleyici in tmpl.get("triggers", []):
        if len(tetikleyici) >= 2 and tetikleyici.startswith("/") and tetikleyici.endswith("/"):
            govde = tetikleyici[1:-1]
            try:
                re.compile(govde)
            except re.error as e:
                hatalar.append(f"{ad}: geçersiz regex tetikleyici '{tetikleyici}': {e}")

    return hatalar
