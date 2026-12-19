#!/usr/bin/env python3
"""
Baixa fotos (.jpg) e vídeos (.mp4) anatômicos do RepCount com zero uso de tokens de IA.

Uso:
  python scripts/baixar_repcount.py          # baixa os exercícios mapeados do catálogo (130)
  python scripts/baixar_repcount.py --todos  # baixa todos os ~510 exercícios do site
  python scripts/baixar_repcount.py --so-mapa # apenas verifica HTTP 200 e gera scripts/repcount-map.json

Os binários ficam em media/repcount/ (ignorado pelo git para manter o repo leve e limpo).
"""

import argparse
import concurrent.futures as cf
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

BASE = "https://www.repcountapp.com"
LIST_URL = f"{BASE}/pt-br/exercises"
ROOT = Path(__file__).resolve().parent.parent
EXERCICIOS_JS = ROOT / "js" / "exercicios.js"
OUT_DIR = ROOT / "media" / "repcount"
MAP_OUT = ROOT / "scripts" / "repcount-map.json"
UA = "Mozilla/5.0 (compatible; DietaMediaSync/1.0)"

# Mapeamentos exatos para os exercícios principais do catálogo Dieta.
EXACT_OVERRIDES = {
    "supino-reto-barra": "barbell-bench-press",
    "supino-inclinado-barra": "incline-barbell-bench-press",
    "supino-declinado-barra": "decline-barbell-bench-press",
    "supino-pegada-fechada": "close-grip-barbell-bench-press",
    "supino-reto-halter": "dumbbell-bench-press",
    "supino-inclinado-halter": "incline-dumbbell-press",
    "supino-declinado-halter": "decline-dumbbell-bench-press",
    "crucifixo-reto-halter": "dumbbell-fly",
    "crucifixo-inclinado-halter": "incline-dumbbell-fly",
    "pullover-halter": "dumbbell-pullover",
    "flexao-braco": "push-up",
    "flexao-inclinada-pes": "decline-push-up",
    "flexao-inclinada-maos": "incline-push-up",
    "supino-chao-barra": "floor-press",
    "supino-chao-halter": "dumbbell-floor-press",
    "supino-maquina": "machine-chest-press",
    "crossover-polia": "cable-crossover",
    "peck-deck": "pec-deck",
    "paralelas-peito": "chest-dip",
    "paralelas-triceps": "tricep-dip",
    "arranco-completo": "snatch",
    "power-snatch": "power-snatch",
    "hang-power-snatch": "hang-snatch",
    "arremesso-clean-jerk": "clean-and-jerk",
    "power-clean": "power-clean",
    "hang-clean": "hang-clean",
    "clean-pull": "clean-pull",
    "snatch-pull": "snatch-pull",
    "push-press": "push-press",
    "split-jerk": "split-jerk",
    "overhead-squat": "overhead-squat",
    "thruster-barra": "barbell-thruster",
    "barra-fixa-pronada": "pull-up",
    "barra-fixa-supinada": "chin-up",
    "barra-fixa-neutra": "neutral-grip-pull-up",
    "barra-fixa-peso": "weighted-pull-up",
    "puxada-frente-polia": "lat-pulldown",
    "puxada-triangulo-polia": "close-grip-lat-pulldown",
    "remada-curvada-barra": "bent-over-barbell-row",
    "remada-pendlay": "pendlay-row",
    "remada-yates": "underhand-barbell-row",
    "remada-unilateral-halter": "one-arm-dumbbell-row",
    "remada-apoiada-halter": "chest-supported-dumbbell-row",
    "remada-curvada-halter": "bent-over-dumbbell-row",
    "remada-baixa-cabo": "seated-cable-row",
    "remada-unilateral-cabo": "single-arm-cable-row",
    "remada-cavalinho": "t-bar-row",
    "encolhimento-barra": "barbell-shrug",
    "encolhimento-halter": "dumbbell-shrug",
    "encolhimento-cabo": "cable-shrug",
    "desenvolvimento-barra": "overhead-press",
    "desenvolvimento-militar": "overhead-press",
    "desenvolvimento-sentado-barra": "seated-barbell-shoulder-press",
    "desenvolvimento-halter": "dumbbell-shoulder-press",
    "desenvolvimento-arnold": "arnold-press",
    "elevacao-lateral-halter": "dumbbell-lateral-raise",
    "elevacao-lateral-sentado": "seated-dumbbell-lateral-raise",
    "elevacao-lateral-cabo": "cable-lateral-raise",
    "elevacao-frontal-halter": "dumbbell-front-raise",
    "crucifixo-inverso-halter": "rear-delt-fly",
    "crucifixo-inverso-polia": "cable-rear-delt-fly",
    "face-pull-cabo": "face-pull",
    "remada-alta-barra": "barbell-upright-row",
    "remada-alta-halter": "dumbbell-upright-row",
    "rosca-direta-barra": "barbell-curl",
    "rosca-direta-barra-w": "ez-bar-curl",
    "rosca-alternada-halter": "dumbbell-bicep-curl",
    "rosca-inclinada-halter": "incline-dumbbell-curl",
    "rosca-martelo": "hammer-curl",
    "rosca-concentrada": "concentration-curl",
    "rosca-spider-halter": "spider-curl",
    "rosca-scott-barra": "preacher-curl",
    "rosca-polia-baixa": "cable-bicep-curl",
    "rosca-inversa-barra": "reverse-barbell-curl",
    "rosca-punho-barra": "barbell-wrist-curl",
    "triceps-testa-barra": "skull-crusher",
    "triceps-frances-halter": "overhead-dumbbell-tricep-extension",
    "triceps-frances-polia-corda": "overhead-cable-tricep-extension",
    "triceps-polia-corda": "rope-tricep-pushdown",
    "triceps-polia-barra": "tricep-pushdown",
    "triceps-coice-halter": "tricep-kickback",
    "triceps-banco": "bench-dip",
    "agachamento-livre": "squat",
    "agachamento-frontal": "front-squat",
    "agachamento-bulgaro-halter": "bulgarian-split-squat",
    "agachamento-goblet": "goblet-squat",
    "agachamento-hack": "hack-squat",
    "agachamento-smith": "smith-machine-squat",
    "leg-press-45": "leg-press",
    "cadeira-extensora": "leg-extension",
    "mesa-flexora": "lying-leg-curl",
    "cadeira-flexora": "seated-leg-curl",
    "cadeira-abdutora": "hip-abduction-machine",
    "cadeira-adutora": "hip-adduction-machine",
    "afundo-halter": "dumbbell-lunge",
    "passada-caminhando-barra": "barbell-walking-lunge",
    "levantamento-terra": "deadlift",
    "levantamento-terra-sumo": "sumo-deadlift",
    "levantamento-terra-romeno": "romanian-deadlift",
    "rdl-halter": "dumbbell-romanian-deadlift",
    "stiff-halteres": "dumbbell-stiff-leg-deadlift",
    "stiff-unilateral-halter": "single-leg-romanian-deadlift",
    "elevacao-pelvica-barra": "barbell-hip-thrust",
    "ponte-gluteo-unilateral": "single-leg-glute-bridge",
    "gluteo-polia-coice": "cable-kickback",
    "panturrilha-pe-barra": "barbell-standing-calf-raise",
    "panturrilha-pe-halter": "single-leg-calf-raise",
    "panturrilha-sentado-halter": "seated-calf-raise",
    "panturrilha-leg-press": "leg-press-calf-raise",
    "good-morning": "good-morning",
    "nordic-curl": "nordic-hamstring-curl",
    "cossack-squat": "cossack-squat",
    "sissy-squat-livre": "sissy-squat",
    "elevacao-pernas-barra": "hanging-leg-raise",
    "prancha-abdominal": "plank",
    "prancha-lateral": "side-plank",
    "abdominal-remador": "crunch",
    "abdominal-polia-cabo": "cable-crunch",
    "abdominal-infra-invertido": "reverse-crunch",
    "russian-twist-halter": "russian-twist",
    "farmers-walk": "farmers-walk",
}

STOP = {"with", "the", "and", "on", "of", "a", "an", "to", "in", "by", "or", "for"}


def http_get(url: str, timeout: int = 20) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def http_ok(url: str, timeout: int = 10) -> bool:
    req = urllib.request.Request(url, headers={"User-Agent": UA}, method="HEAD")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def tokens(s: str) -> set[str]:
    parts = re.findall(r"[a-z0-9]+", s.lower())
    out = set()
    for p in parts:
        if p in STOP:
            continue
        if len(p) > 4 and p.endswith("s"):
            p = p[:-1]
        out.add(p)
    return out


def extrair_slugs_repcount() -> list[str]:
    html = http_get(LIST_URL, timeout=25).decode("utf-8", errors="ignore")
    ignorar = {"alternatives", "muscles", "equipment", "category"}
    slugs = sorted(
        {
            m.group(1)
            for m in re.finditer(r"/pt-br/exercises/([a-z0-9-]+)", html)
            if m.group(1) not in ignorar
        }
    )
    return slugs


def extrair_exercicios_catalogo() -> list[dict]:
    txt = EXERCICIOS_JS.read_text(encoding="utf-8")
    padrao = re.compile(
        r"ex\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,.*?\['([^']*)'(?:\s*,\s*'([^']*)')?(?:\s*,\s*'([^']*)')?\]\s*\)",
        re.S,
    )
    itens = []
    # Parse mais confiável linha-por-bloco
    for m in re.finditer(r"ex\(\s*'([^']+)'\s*,\s*'([^']+)'", txt):
        ex_id, nome = m.group(1), m.group(2)
        bloco_end = txt.find("),", m.start())
        bloco = txt[m.start(): bloco_end if bloco_end > 0 else m.start() + 450]
        arr_m = re.findall(r"\[([^\[\]]*)\]", bloco)
        aliases = []
        if arr_m:
            aliases = re.findall(r"'([^']+)'", arr_m[-1])
        itens.append({"id": ex_id, "nome": nome, "aliases": aliases})
    return itens


def escolher_slug(item: dict, slugs: list[str], slug_set: set[str], slug_toks: dict[str, set[str]]) -> str | None:
    ov = EXACT_OVERRIDES.get(item["id"])
    if ov and ov in slug_set:
        return ov

    candidatos = [re.sub(r"[^a-z0-9]+", "-", a.lower()).strip("-") for a in item["aliases"]]
    candidatos.append(item["id"])
    for c in candidatos:
        if c in slug_set:
            return c
        if c.endswith("s") and c[:-1] in slug_set:
            return c[:-1]
        if f"{c}s" in slug_set:
            return f"{c}s"

    # Fuzzy por sobreposição de tokens com os aliases em inglês
    melhor_slug, melhor_score = None, 0.0
    for a in item["aliases"]:
        at = tokens(a)
        if not at:
            continue
        for s in slugs:
            st = slug_toks[s]
            inter = len(at & st)
            if not inter:
                continue
            score = inter / max(len(at), len(st))
            if inter == len(at):
                score += 0.35
            if score > melhor_score:
                melhor_score = score
                melhor_slug = s
    if melhor_slug and melhor_score >= 0.78:
        return melhor_slug
    return None


def baixar_arquivo(url: str, destino: Path) -> str:
    if destino.exists() and destino.stat().st_size > 1000:
        return "cache"
    try:
        data = http_get(url, timeout=25)
        if len(data) < 500:
            return "vazio"
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_bytes(data)
        return "ok"
    except urllib.error.HTTPError as e:
        return f"http-{e.code}"
    except Exception as e:
        return f"err-{type(e).__name__}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--todos", action="store_true", help="Baixa todos os ~510 exercícios do RepCount")
    ap.add_argument("--so-mapa", action="store_true", help="Apenas gera scripts/repcount-map.json")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()

    print("1) Lendo lista de exercícios do RepCount...")
    slugs = extrair_slugs_repcount()
    print(f"   {len(slugs)} slugs encontrados.")
    if not slugs:
        print("ERRO: nenhum slug encontrado.", file=sys.stderr)
        return 1

    slug_set = set(slugs)
    slug_toks = {s: tokens(s) for s in slugs}
    catalogo = extrair_exercicios_catalogo()
    print(f"2) Casando {len(catalogo)} exercícios do catálogo Dieta...")

    mapa_bruto = {}
    for item in catalogo:
        s = escolher_slug(item, slugs, slug_set, slug_toks)
        if s:
            mapa_bruto[item["id"]] = s

    # Verifica quais slugs realmente têm jpg/mp4 HTTP 200
    unicos = sorted(set(slugs if args.todos else mapa_bruto.values()))
    print(f"3) Verificando mídia HTTP 200 de {len(unicos)} slugs...")
    status_slug = {}

    def checar(s: str):
        img = http_ok(f"{BASE}/images/exercises/{s}.jpg")
        vid = http_ok(f"{BASE}/videos/exercises/{s}.mp4")
        return s, img, vid

    with cf.ThreadPoolExecutor(max_workers=args.workers) as ex:
        for s, img, vid in ex.map(checar, unicos):
            if img or vid:
                status_slug[s] = {"img": img, "vid": vid}

    mapa_final = {
        ex_id: slug
        for ex_id, slug in sorted(mapa_bruto.items())
        if slug in status_slug and status_slug[slug]["img"]
    }
    MAP_OUT.write_text(
        json.dumps(
            {
                "base": BASE,
                "total_catalogo": len(catalogo),
                "total_mapeados": len(mapa_final),
                "slugs_verificados": status_slug,
                "mapa": mapa_final,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"   Mapeados com imagem verificada: {len(mapa_final)}/{len(catalogo)} -> {MAP_OUT}")

    if args.so_mapa:
        return 0

    tarefas = []
    for s in unicos:
        st = status_slug.get(s)
        if not st:
            continue
        if st["img"]:
            tarefas.append((f"{BASE}/images/exercises/{s}.jpg", OUT_DIR / "images" / f"{s}.jpg"))
        if st["vid"]:
            tarefas.append((f"{BASE}/videos/exercises/{s}.mp4", OUT_DIR / "videos" / f"{s}.mp4"))

    print(f"4) Baixando {len(tarefas)} arquivos em {OUT_DIR} ...")
    cont = {}
    with cf.ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = [ex.submit(baixar_arquivo, u, d) for u, d in tarefas]
        for fut in cf.as_completed(futs):
            r = fut.result()
            cont[r] = cont.get(r, 0) + 1
    print(f"   Concluído: {cont}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
