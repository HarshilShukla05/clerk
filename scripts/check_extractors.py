"""Check that the fetch node's yt-dlp extractor allowlist covers every supported site.

yt-dlp matches --use-extractors patterns against LOWERCASE extractor names. A pattern that
matches nothing silently turns a site off (this happened with "applepodcasts.*").
Run with the same Python that has yt-dlp:  python -I scripts/check_extractors.py
"""
import re
import sys
from pathlib import Path

from yt_dlp.extractor import gen_extractor_classes

root = Path(__file__).resolve().parent.parent
src = (root / "src" / "ytdlp.ts").read_text()
patterns = "".join(re.findall(r'"([^"]+)"', src[src.index("export const EXTRACTORS"):src.index(";", src.index("export const EXTRACTORS"))])).split(",")
patterns = [p for p in patterns if p and p != "YTDLP_EXTRACTORS"]
node = (root / "src" / "fetchnode.ts").read_text()
sites = re.findall(r'"([a-z0-9.-]+\.[a-z]+)"', node[node.index("const SUPPORTED"):node.index("];", node.index("const SUPPORTED"))])

ies = [ie for ie in gen_extractor_classes() if ie.IE_NAME.lower() != "generic"]
allowed = [ie for ie in ies if any(re.fullmatch(p, ie.IE_NAME.lower()) for p in patterns)]
bad = [p for p in patterns if not any(re.fullmatch(p, ie.IE_NAME.lower()) for ie in ies)]
missing = []
for site in sites:
    url = f"https://www.{site}/"
    # A site is covered when some allowed extractor names it in its URL pattern.
    if not any(site.split(".")[0] in str(getattr(ie, "_VALID_URL", "") or "") for ie in allowed):
        missing.append(site)
print(f"{len(patterns)} patterns, {len(allowed)} extractors allowed, {len(sites)} sites")
if bad:
    print("patterns that match no extractor:", bad)
if missing:
    print("sites with no allowed extractor:", missing)
sys.exit(1 if bad or missing else 0)
