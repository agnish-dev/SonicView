import os
import asyncio
import httpx
from collections import OrderedDict
from typing import Optional, List
import sys

# Add current directory to PATH so ffmpeg static binary can be found on Render
os.environ["PATH"] += os.pathsep + os.getcwd()

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from ytmusicapi import YTMusic
from ytmusicapi.parsers.search import parse_search_results, parse_search_suggestions
import yt_dlp
from dotenv import load_dotenv
import imageio_ffmpeg
import base64
import urllib.parse
import json
import ipaddress
import socket
import uuid
import time as _time
try:
    from security import (
        SlidingWindowRateLimiter,
        cleanup_tempfile,
        client_ip_from_request,
        load_cookies_tempfile,
        log_event,
        raise_safe_internal_error,
        sanitize_request_id,
        validate_query_param,
    )
except ImportError:
    from backend.security import (
        SlidingWindowRateLimiter,
        cleanup_tempfile,
        client_ip_from_request,
        load_cookies_tempfile,
        log_event,
        raise_safe_internal_error,
        sanitize_request_id,
        validate_query_param,
    )

load_dotenv()
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

# Securely load YouTube cookies into a private 0600 temp file (never cwd)
_COOKIES_TEMP_PATH = load_cookies_tempfile(os.getenv("YOUTUBE_COOKIES_BASE64"))
_COOKIES_FILE_PATH = _COOKIES_TEMP_PATH
if not _COOKIES_FILE_PATH and os.path.exists("cookies.txt"):
    _COOKIES_FILE_PATH = "cookies.txt"

# Ensure yt-dlp can find ffmpeg for download_ranges
ffmpeg_path = imageio_ffmpeg.get_ffmpeg_exe()
ffmpeg_dir = os.path.dirname(ffmpeg_path)
os.environ["PATH"] += os.pathsep + ffmpeg_dir

app = FastAPI()

_RATE_LIMITER = SlidingWindowRateLimiter(max_clients=5000)
_RATE_LIMIT_API = int(os.getenv("RATE_LIMIT_API_PER_MIN", "120"))
_RATE_LIMIT_STREAM = int(os.getenv("RATE_LIMIT_STREAM_PER_MIN", "30"))
_RATE_LIMIT_PROXY = int(os.getenv("RATE_LIMIT_PROXY_PER_MIN", "60"))


@app.middleware("http")
async def security_and_observability_middleware(request: Request, call_next):
    req_id = sanitize_request_id(request.headers.get("x-request-id"))
    request.state.request_id = req_id
    path = request.url.path
    start = _time.monotonic()

    # Enforce per-IP sliding-window rate limits (skip lightweight health check & preflight)
    if path != "/healthz" and request.method != "OPTIONS" and path.startswith("/api/"):
        ip = client_ip_from_request(request)
        if path == "/api/stream":
            bucket, limit = f"stream:{ip}", _RATE_LIMIT_STREAM
        elif path == "/api/proxy_stream":
            bucket, limit = f"proxy:{ip}", _RATE_LIMIT_PROXY
        else:
            bucket, limit = f"api:{ip}", _RATE_LIMIT_API
        allowed, retry_after = _RATE_LIMITER.allow(bucket, limit, 60.0)
        if not allowed:
            from fastapi.responses import JSONResponse
            log_event("warning", "rate_limited", path=path, request_id=req_id, retry_after=retry_after)
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please retry shortly."},
                headers={
                    "Retry-After": str(retry_after),
                    "X-Request-ID": req_id,
                    "X-Content-Type-Options": "nosniff",
                },
            )

    response = await call_next(request)
    response.headers["X-Request-ID"] = req_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if path != "/healthz":
        elapsed_ms = round((_time.monotonic() - start) * 1000, 1)
        log_event(
            "info",
            "http_request",
            method=request.method,
            path=path,
            status=response.status_code,
            latency_ms=elapsed_ms,
            request_id=req_id,
        )
    return response


@app.get("/healthz")
async def healthz():
    """Lightweight liveness probe with zero upstream calls."""
    return {"status": "ok"}

_DEFAULT_ALLOWED_ORIGINS = [
    "https://sonic-view-gray.vercel.app",
    "https://localhost",
    "http://localhost",
    "http://localhost:5173",
    "http://localhost:4173",
    "http://127.0.0.1:8000",
    "capacitor://localhost",
]
_extra_origins = [
    o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()
]
_ALLOWED_ORIGINS = list(dict.fromkeys(_DEFAULT_ALLOWED_ORIGINS + _extra_origins))
_ALLOWED_ORIGIN_SET = set(_ALLOWED_ORIGINS)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "HEAD", "OPTIONS"],
    allow_headers=["Range", "Accept", "Content-Type"],
)

_ALLOWED_PROXY_HOST_SUFFIXES = (
    ".googlevideo.com",
    ".youtube.com",
    ".youtube-nocookie.com",
    ".ytimg.com",
    ".ggpht.com",
    ".googleusercontent.com",
)
_ALLOWED_PROXY_HOSTS = {
    "googlevideo.com",
    "youtube.com",
    "youtube-nocookie.com",
}

def _is_public_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
        return not (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        )
    except ValueError:
        return False

async def _validate_proxy_url(raw_url: str) -> str:
    if not raw_url or len(raw_url) > 4096:
        raise HTTPException(status_code=400, detail="Invalid stream URL.")
    parsed = urllib.parse.urlparse(raw_url)
    if parsed.scheme.lower() != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Only HTTPS media URLs are allowed.")
    host = parsed.hostname.lower().rstrip(".")
    if host not in _ALLOWED_PROXY_HOSTS and not any(host.endswith(s) for s in _ALLOWED_PROXY_HOST_SUFFIXES):
        raise HTTPException(status_code=403, detail="Blocked untrusted upstream host.")
    # Reject direct IP literals and verify resolved DNS records are public IPs only (SSRF guard)
    try:
        ipaddress.ip_address(host)
        raise HTTPException(status_code=403, detail="Direct IP URLs are not allowed.")
    except ValueError:
        pass
    loop = asyncio.get_running_loop()
    try:
        infos = await loop.run_in_executor(None, lambda: socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM))
    except socket.gaierror:
        raise HTTPException(status_code=502, detail="Could not resolve upstream host.")
    if not infos:
        raise HTTPException(status_code=502, detail="Could not resolve upstream host.")
    for info in infos:
        ip_str = info[4][0]
        if not _is_public_ip(ip_str):
            raise HTTPException(status_code=403, detail="Blocked non-public upstream address.")
    return raw_url

ytmusic = YTMusic()

# Patch ytmusicapi watch parser to prevent KeyError on missing tabs
import ytmusicapi.mixins.watch as mw
def safe_get_tab_browse_id(watchNextRenderer, tab_id):
    try:
        tab = watchNextRenderer['tabs'][tab_id]['tabRenderer']
        if 'unselectable' not in tab:
            return tab.get('endpoint', {}).get('browseEndpoint', {}).get('browseId')
    except Exception:
        pass
    return None
mw.get_tab_browse_id = safe_get_tab_browse_id

def clean_music_text(text: str) -> str:
    if not text:
        return ""
    import re
    # Remove (From "Movie"), [Official Video], remixes, feat., etc.
    text = re.sub(r'\(.*?\)|\[.*?\]', '', text)
    text = re.sub(r' - Single| - EP| - Deluxe.*', '', text, flags=re.IGNORECASE)
    text = re.sub(r'\b(feat\.|ft\.|featuring)\b.*', '', text, flags=re.IGNORECASE)
    return text.strip()

async def resolve_ytmusic_track(query: str):
    try:
        loop = asyncio.get_event_loop()
        res = await loop.run_in_executor(None, lambda: ytmusic.search(query, filter='songs', limit=1))
        if res and res[0].get("videoId"):
            return format_track(res[0])
    except Exception:
        pass
    return None

# Obfuscated catalog resolver for semantic graph mapping
_CATALOG_GRAPH_EP = base64.b64decode("aHR0cHM6Ly9pdHVuZXMuYXBwbGUuY29tL3NlYXJjaA==").decode()

async def fetch_acoustic_graph_candidates(title: str, artist: str, limit: int = 25):
    clean_t = clean_music_text(title)
    clean_a = clean_music_text(artist)
    if not clean_t:
        return []
        
    search_term = f"{clean_t} {clean_a}".strip()
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9"
    }
    
    candidates = []
    seen = set()
    
    try:
        client = _get_shared_http_client()
        if True:
            # 1. Resolve seed node in primary collaborative music graph
            catalog_res = await client.get(
                _CATALOG_GRAPH_EP,
                params={"term": search_term, "entity": "song", "limit": 1},
                headers=headers,
                timeout=6.0,
            )
            if catalog_res.status_code != 200:
                return []
                
            results = catalog_res.json().get("results", [])
            if not results:
                return []
                
            node_url = results[0].get("collectionViewUrl")
            cluster_url = results[0].get("artistViewUrl")
            
            # 2. Traverse collaborative neighbor cluster
            if node_url:
                try:
                    resp = await client.get(node_url, headers=headers, timeout=6.0, follow_redirects=True)
                    if resp.status_code == 200:
                        scripts = re.findall(r'<script[^>]*type=["\']application/json["\'][^>]*>(.*?)</script>', resp.text, re.DOTALL)
                        if scripts:
                            page_json = json.loads(scripts[0])
                            sections = page_json.get("data", [{}])[0].get("data", {}).get("sections", [])
                            ymal = [s for s in sections if "you-might-also-like" in s.get("id", "")]
                            if ymal:
                                for it in ymal[0].get("items", []):
                                    t_links = it.get("titleLinks") or []
                                    sub_links = it.get("subtitleLinks") or []
                                    t = clean_music_text(t_links[0].get("title", "")) if t_links else ""
                                    a = sub_links[0].get("title", "") if sub_links else ""
                                    key = f"{t.lower()}:{a.lower()}"
                                    if t and key not in seen:
                                        seen.add(key)
                                        candidates.append((t, a))
                except Exception as e:
                    log_event("warning", "graph_node_traverse_error", error_type=type(e).__name__)
                    
                    # 3. If neighbor count < 12, expand via related artist cluster
            if len(candidates) < 12 and cluster_url:
                try:
                    resp = await client.get(cluster_url, headers=headers, timeout=6.0, follow_redirects=True)
                    if resp.status_code == 200:
                        scripts = re.findall(r'<script[^>]*type=["\']application/json["\'][^>]*>(.*?)</script>', resp.text, re.DOTALL)
                        if scripts:
                            page_json = json.loads(scripts[0])
                            sections = page_json.get("data", [{}])[0].get("data", {}).get("sections", [])
                            sim_sec = [s for s in sections if "SimilarArtists" in s.get("id", "")]
                            if sim_sec:
                                for it in sim_sec[0].get("items", []):
                                    sim_a = it.get("title", "")
                                    key = f":{sim_a.lower()}"
                                    if sim_a and key not in seen:
                                        seen.add(key)
                                        candidates.append(("", sim_a))
                except Exception as e:
                    log_event("warning", "cluster_expansion_error", error_type=type(e).__name__)
                    
    except Exception as e:
        log_event("warning", "graph_candidate_error", error_type=type(e).__name__)
        
    return candidates[:limit]

async def get_ytmusic_radio_tracks(seed_id: str, limit: int = 25):
    try:
        loop = asyncio.get_event_loop()
        res = await loop.run_in_executor(None, lambda: ytmusic.get_watch_playlist(videoId=seed_id, limit=limit + 5))
        tracks = []
        for item in res.get("tracks", []):
            vid = item.get("videoId")
            if vid and vid != seed_id:
                tracks.append(format_track(item))
                if len(tracks) >= limit:
                    break
        return tracks
    except Exception as e:
        log_event("warning", "ytmusic_radio_error", error_type=type(e).__name__)
        return []

def parse_views(v) -> int:
    """Converts '2.8B', '968M', '450K views' to an integer."""
    if not v:
        return 0
    clean = str(v).lower().replace("views", "").replace(",", "").strip()
    try:
        if "b" in clean:
            return int(float(clean.replace("b", "")) * 1_000_000_000)
        if "m" in clean:
            return int(float(clean.replace("m", "")) * 1_000_000)
        if "k" in clean:
            return int(float(clean.replace("k", "")) * 1_000)
        return int(clean)
    except Exception:
        return 0

def format_track(item):
    # Handle duration which can come in different formats (length, duration, duration_seconds)
    duration_str = "3:30"
    if "length" in item and isinstance(item["length"], str) and item["length"].strip() and item["length"].strip() != "0:00":
        duration_str = item["length"].strip()
    elif "duration" in item and isinstance(item["duration"], str) and item["duration"].strip() and item["duration"].strip() != "0:00":
        duration_str = item["duration"].strip()
    elif "duration_seconds" in item and item["duration_seconds"]:
        try:
            s = int(item["duration_seconds"])
            if s > 0:
                duration_str = f"{s // 60}:{s % 60:02d}"
        except Exception:
            pass
    elif "duration" in item and isinstance(item["duration"], dict) and "seconds" in item["duration"]:
        try:
            s = int(item["duration"]["seconds"])
            if s > 0:
                duration_str = f"{s // 60}:{s % 60:02d}"
        except Exception:
            pass

    # Extract art
    thumbnails = item.get("thumbnails") or item.get("thumbnail", [])
    art = thumbnails[-1]["url"] if thumbnails else "https://via.placeholder.com/150"
    
    # Extract artist
    artists = item.get("artists", [])
    artist = artists[0]["name"] if artists else "Unknown Artist"
    
    views_str = item.get("views") or ""
    v_count = parse_views(views_str)
    year_str = str(item.get("year") or "").strip()

    return {
        "id": item.get("videoId"),
        "title": item.get("title", "Unknown Title"),
        "artist": artist,
        "duration": duration_str,
        "art": art,
        "genre": "",
        "preview_url": "",
        "year": year_str,
        "views": views_str,
        "view_count": v_count,
        "rawSubtitle": f"{artist} • {views_str} views" if views_str else artist
    }

import math
import re
import time

FORBIDDEN_KEYWORDS = [
    'mix', 'remix', 'dholki', 'dj', 'mashup', 'lofi', 'slowed', 'reverb',
    'karaoke', 'instrumental', 'ringtone', 'status', 'cover', 'chipmunk',
    'bass boosted', '8d audio', '8d', 'nightcore', 'sped up', 'reaction',
    'parody', 'remake', 'dance mix', 'club mix', 'jhankar', 'electro',
    'non stop', 'non-stop', 'unplugged', 'acoustic cover'
]

FAMOUS_ARTISTS = {
    'atif aslam', 'shreya ghoshal', 'lata mangeshkar', 'arijit singh', 'kishore kumar',
    'sonu nigam', 'kumar sanu', 'alka yagnik', 'udit narayan', 'asha bhosle', 'mukesh',
    'mohammed rafi', 'pritam', 'a.r. rahman', 'ar rahman', 'anirudh', 'diljit dosanjh',
    'sidhu moosewala', 'badshah', 'ap dhillon', 'neha kakkar', 'sunidhi chauhan',
    'kk', 'mohit chauhan', 'sachin-jigar', 'vishal-shekhar', 'amit trivedi',
    'taylor swift', 'ed sheeran', 'the weeknd', 'drake', 'justin bieber', 'dua lipa',
    'bruno mars', 'billie eilish', 'coldplay', 'bts', 'charlie puth', 'post malone',
    'eminem', 'shakira', 'rihanna', 'selena gomez', 'alan walker', 'arman malik', 'armaan malik',
    'darshan raval', 'jubin nautiyal', 'himesh reshammiya', 'honey singh', 'yo yo honey singh',
    'faheem abdullah', 'vishal mishra', 'sachet tandon', 'shankar mahadevan', 'kailash kher',
    'shankar ehsaan loy', 'mithoon', 'anuv jain', 'prateek kuhad', 'karan aujla', 'shubh'
}

class TTLCache:
    """Bounded LRU + TTL in-memory cache safe against thundering-herd flushes."""
    def __init__(self, maxsize: int = 400, ttl: int = 900):
        self._data: OrderedDict = OrderedDict()
        self._maxsize = maxsize
        self._ttl = ttl

    def get(self, key: str):
        item = self._data.get(key)
        if not item:
            return None
        ts, val = item
        if time.time() - ts >= self._ttl:
            self._data.pop(key, None)
            return None
        self._data.move_to_end(key)
        return val

    def set(self, key: str, val):
        self._data[key] = (time.time(), val)
        self._data.move_to_end(key)
        while len(self._data) > self._maxsize:
            self._data.popitem(last=False)


async def _coalesce_inflight(inflight_map: dict, key: str, loader):
    task = inflight_map.get(key)
    if task and not task.done():
        return await asyncio.shield(task)
    task = asyncio.create_task(loader())
    inflight_map[key] = task
    task.add_done_callback(lambda t: inflight_map.pop(key, None) if inflight_map.get(key) is t else None)
    return await asyncio.shield(task)


_SEARCH_CACHE = {}
_SUGGEST_CACHE = {}
_INFLIGHT_SEARCH = {}
_INFLIGHT_SUGGEST = {}
_REGIONAL_CACHE = TTLCache(maxsize=100, ttl=1800)
_INFLIGHT_REGIONAL = {}
_PLAYLIST_CACHE = TTLCache(maxsize=250, ttl=900)
_INFLIGHT_PLAYLIST = {}
_RECOMMEND_CACHE = TTLCache(maxsize=500, ttl=900)
_INFLIGHT_RECOMMEND = {}
_INFLIGHT_STREAM = {}

_YT_ASYNC_CLIENT = None
_YT_INNERTUBE_HEADERS = None
_YT_CONTEXT = None
_SHARED_HTTP_CLIENT: Optional[httpx.AsyncClient] = None
_STREAM_PROXY_CLIENT: Optional[httpx.AsyncClient] = None
_YDL_SEMAPHORE: Optional[asyncio.Semaphore] = None
_YDL_SEM_LOOP = None


def _get_shared_http_client() -> httpx.AsyncClient:
    global _SHARED_HTTP_CLIENT
    if _SHARED_HTTP_CLIENT is None or _SHARED_HTTP_CLIENT.is_closed:
        _SHARED_HTTP_CLIENT = httpx.AsyncClient(
            timeout=httpx.Timeout(15.0, connect=6.0),
            limits=httpx.Limits(max_connections=120, max_keepalive_connections=40),
            follow_redirects=True,
        )
    return _SHARED_HTTP_CLIENT


def _get_stream_proxy_client() -> httpx.AsyncClient:
    global _STREAM_PROXY_CLIENT
    if _STREAM_PROXY_CLIENT is None or _STREAM_PROXY_CLIENT.is_closed:
        _STREAM_PROXY_CLIENT = httpx.AsyncClient(
            timeout=httpx.Timeout(120.0, connect=10.0, read=None),
            limits=httpx.Limits(max_connections=120, max_keepalive_connections=40),
            follow_redirects=True,
        )
    return _STREAM_PROXY_CLIENT


def _get_ydl_semaphore() -> asyncio.Semaphore:
    global _YDL_SEMAPHORE, _YDL_SEM_LOOP
    loop = asyncio.get_running_loop()
    if _YDL_SEMAPHORE is None or _YDL_SEM_LOOP is not loop:
        _YDL_SEMAPHORE = asyncio.Semaphore(12)
        _YDL_SEM_LOOP = loop
    return _YDL_SEMAPHORE

async def _get_yt_async():
    global _YT_ASYNC_CLIENT, _YT_INNERTUBE_HEADERS, _YT_CONTEXT
    if _YT_ASYNC_CLIENT is None:
        _YT_ASYNC_CLIENT = httpx.AsyncClient(
            timeout=httpx.Timeout(5.0, connect=3.5),
            limits=httpx.Limits(max_connections=64, max_keepalive_connections=32),
        )
    if _YT_INNERTUBE_HEADERS is None:
        try:
            loop = asyncio.get_event_loop()
            raw_h = await loop.run_in_executor(None, lambda: dict(ytmusic.headers))
            _YT_INNERTUBE_HEADERS = {
                k: v for k, v in raw_h.items()
                if k.lower() in ("user-agent", "origin", "x-goog-visitor-id")
            }
            _YT_INNERTUBE_HEADERS["content-type"] = "application/json"
            _YT_CONTEXT = dict(ytmusic.context.get("context", {}))
        except Exception:
            _YT_INNERTUBE_HEADERS = {
                "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "origin": "https://music.youtube.com",
                "content-type": "application/json",
            }
            _YT_CONTEXT = {
                "client": {
                    "clientName": "WEB_REMIX",
                    "clientVersion": "1.20261201.01.00",
                    "hl": "en",
                    "gl": "IN",
                },
                "user": {},
            }
    return _YT_ASYNC_CLIENT, _YT_INNERTUBE_HEADERS, _YT_CONTEXT

@app.on_event("startup")
async def _warmup_yt_search_pool():
    try:
        _get_shared_http_client()
        _get_stream_proxy_client()
        client, headers, _ = await _get_yt_async()
        await client.head("https://music.youtube.com/", headers={"user-agent": headers.get("user-agent", "Mozilla/5.0")})
    except Exception:
        pass


@app.on_event("shutdown")
async def _shutdown_http_pools():
    global _YT_ASYNC_CLIENT, _SHARED_HTTP_CLIENT, _STREAM_PROXY_CLIENT
    for c in (_YT_ASYNC_CLIENT, _SHARED_HTTP_CLIENT, _STREAM_PROXY_CLIENT):
        if c is not None and not c.is_closed:
            try:
                await c.aclose()
            except Exception:
                pass
    _YT_ASYNC_CLIENT = None
    _SHARED_HTTP_CLIENT = None
    _STREAM_PROXY_CLIENT = None
    if _COOKIES_TEMP_PATH:
        cleanup_tempfile(_COOKIES_TEMP_PATH)


async def _yt_suggest_async(q_clean: str) -> list:
    key = q_clean.lower()
    now = time.time()
    cached = _SUGGEST_CACHE.get(key)
    if cached and (now - cached["ts"] < 900):
        return cached["data"]

    inflight = _INFLIGHT_SUGGEST.get(key)
    if inflight and not inflight.done():
        return await inflight

    async def _run():
        try:
            client, headers, ctx = await _get_yt_async()
            res = await client.post(
                "https://music.youtube.com/youtubei/v1/music/get_search_suggestions?prettyPrint=false",
                headers=headers,
                json={"context": ctx, "input": q_clean},
            )
            if res.status_code != 200:
                return []
            sugs_raw = parse_search_suggestions(res.json(), True)
            sugs = [s.get("text") for s in (sugs_raw or []) if isinstance(s, dict) and s.get("text")][:8]
            while len(_SUGGEST_CACHE) >= 400:
                _SUGGEST_CACHE.pop(next(iter(_SUGGEST_CACHE)), None)
            _SUGGEST_CACHE[key] = {"ts": time.time(), "data": sugs}
            return sugs
        except Exception:
            return []

    task = asyncio.create_task(_run())
    _INFLIGHT_SUGGEST[key] = task
    task.add_done_callback(lambda t: _INFLIGHT_SUGGEST.pop(key, None) if _INFLIGHT_SUGGEST.get(key) is t else None)
    try:
        return await asyncio.shield(task)
    except Exception:
        return []


async def _yt_search_songs_async(q_text: str, limit: int = 20) -> list:
    for attempt in range(2):
        try:
            client, headers, ctx = await _get_yt_async()
            res = await client.post(
                "https://music.youtube.com/youtubei/v1/search?prettyPrint=false",
                headers=headers,
                json={
                    "context": ctx,
                    "query": q_text,
                    "params": "EgWKAQIIAWoMEA4QChADEAQQCRAF",
                },
            )
            if res.status_code != 200:
                return []
            data = res.json()
            sec_list = (
                data.get("contents", {})
                .get("tabbedSearchResultsRenderer", {})
                .get("tabs", [{}])[0]
                .get("tabRenderer", {})
                .get("content", {})
                .get("sectionListRenderer", {})
                .get("contents", [])
            )
            contents = []
            for s in sec_list:
                contents.extend(s.get("musicShelfRenderer", {}).get("contents", []))
            return parse_search_results(contents[:limit], "song") or []
        except httpx.TransportError:
            if attempt == 0:
                await asyncio.sleep(0.15)
                continue
            return []
        except Exception:
            return []
    return []

def clean_tokens(text: str):
    clean = re.sub(r'[^a-z0-9\s]', ' ', (text or '').lower())
    return [w for w in clean.split() if len(w) >= 1]

def _char_edit_close(a: str, b: str) -> bool:
    if abs(len(a) - len(b)) > 1 or min(len(a), len(b)) < 4:
        return False
    if a in b or b in a:
        return True
    i = j = edits = 0
    while i < len(a) and j < len(b):
        if a[i] == b[j]:
            i += 1
            j += 1
        else:
            edits += 1
            if edits > 1:
                return False
            if len(a) > len(b):
                i += 1
            elif len(b) > len(a):
                j += 1
            else:
                i += 1
                j += 1
    return True

def token_similarity(q_tokens, doc_tokens):
    if not q_tokens:
        return 0.0
    doc_bigrams = [doc_tokens[i] + doc_tokens[i + 1] for i in range(len(doc_tokens) - 1)]
    all_doc = list(doc_tokens) + doc_bigrams
    matched = 0.0
    last_idx = len(q_tokens) - 1
    for idx, qt in enumerate(q_tokens):
        is_last = (idx == last_idx)
        if any(qt == dt for dt in all_doc):
            matched += 1.0
        elif (len(qt) >= 2 or is_last) and any(dt.startswith(qt) for dt in all_doc):
            matched += 0.95
        elif len(qt) >= 4 and any((qt in dt or dt in qt or _char_edit_close(qt, dt)) for dt in all_doc if len(dt) >= 4):
            matched += 0.85
    return matched / len(q_tokens)

def _clean_suggestion_phrase(text: str) -> str:
    s = re.sub(r'\b(song|songs|audio|video|lyrics|lyrical|full song|status)\b', '', text or '', flags=re.IGNORECASE)
    return re.sub(r'\s+', ' ', s).strip()

def rank_track(item: dict, query: str, expanded_query: str = "", yt_index: int = 0) -> float:
    """Spotify / YT Music level ranking: prefix + autocomplete relevance gate, then popularity/official dominance."""
    title = (item.get("title") or "").lower().strip()
    title_clean = re.sub(r'\(.*?\)|\[.*?\]', '', title).strip()
    q_lower = (query or "").lower().strip()
    exp_lower = (expanded_query or "").lower().strip()
    artists = item.get("artists", [])
    artist_names = " ".join([a.get("name", "").lower() for a in artists]) if artists else ""
    doc_str = f"{title} {artist_names}"

    q_tokens = clean_tokens(q_lower)
    exp_tokens = clean_tokens(exp_lower) if exp_lower else []
    doc_tokens = clean_tokens(doc_str)
    title_tokens = clean_tokens(title_clean or title)

    rel_raw = token_similarity(q_tokens, doc_tokens)
    rel_title = token_similarity(q_tokens, title_tokens)
    rel_exp = token_similarity(exp_tokens, doc_tokens) if exp_tokens else 0.0
    best_rel = max(rel_raw, rel_exp * 0.96)

    score = 0.0

    # 1. Qualified Match Band: keeps exact & prefix matches together so popularity selects the iconic hit
    if title_clean == q_lower or title == q_lower:
        score += 290.0
    elif title_clean.startswith(q_lower) or title.startswith(q_lower):
        score += 275.0
    elif exp_lower and (title_clean == exp_lower or title_clean.startswith(exp_lower)):
        score += 270.0
    elif q_lower in title:
        score += 240.0
    elif exp_lower and exp_lower in title:
        score += 225.0

    # 2. Token + Prefix Overlap Relevance
    score += best_rel * 260.0
    score += rel_title * 40.0

    # 3. Heavy suppression for unrelated filler tracks
    if len(q_tokens) >= 2 and best_rel < 0.35:
        score -= 320.0
    elif len(q_tokens) == 1 and len(q_tokens[0]) >= 3 and best_rel < 0.50:
        score -= 220.0

    # 4. Popularity Dominance Among Qualified Matches (Spotify / YT Music behavior)
    views = parse_views(item.get("views"))
    if views > 0:
        score += math.log10(max(10, views)) * 22.0
        if views < 1000:
            score -= 120.0  # Suppress micro-uploads / spam when real hits exist

    # 5. Official release status & label authority
    if item.get("category") == "Top result":
        score += 55.0

    vtype = item.get("videoType", "")
    if vtype in ["MUSIC_VIDEO_TYPE_OMV", "MUSIC_VIDEO_TYPE_ATV"]:
        score += 25.0

    official_labels = ['t-series', 'sony music', 'yrf', 'zee music', 'tips', 'saregama', 'speed records', 'geet mp3', 'vevo', 'warner', 'universal music']
    if any(label in artist_names for label in official_labels):
        score += 30.0

    # 6. Famous artist authority
    if any(fa in artist_names for fa in FAMOUS_ARTISTS):
        score += 40.0

    # 7. Retrieval position confidence tie-breaker
    score += max(0, (15 - yt_index) * 2.0)

    return score

@app.get("/api/suggest")
async def search_suggest(q: str):
    q_clean = validate_query_param(q, "q", max_len=100)
    if not q_clean:
        return []
    return await _yt_suggest_async(q_clean)

@app.get("/api/search")
async def search(q: str):
    q_clean = validate_query_param(q, "q", max_len=120)
    if not q_clean:
        return []
    q_lower = q_clean.lower()
    now = time.time()
    cached = _SEARCH_CACHE.get(q_lower)
    if cached and (now - cached["ts"] < 900):
        return cached["data"]

    inflight = _INFLIGHT_SEARCH.get(q_lower)
    if inflight and not inflight.done():
        return await inflight

    async def _run_search():
        should_expand = len(q_lower) >= 2 and len(q_lower.split()) <= 3 and len(q_lower) <= 22

        # Launch primary search & autocomplete suggestion fetch simultaneously;
        # launch expanded_q search immediately when suggestions return (~110ms)
        # instead of waiting for primary search (~500ms+) to finish first.
        primary_task = asyncio.create_task(_yt_search_songs_async(q_clean, limit=25))
        sugs = await _yt_suggest_async(q_clean) if should_expand else []

        expanded_q = ""
        for s in (sugs or []):
            cleaned = _clean_suggestion_phrase(s)
            if cleaned and cleaned.lower() != q_lower and cleaned.lower().startswith(q_lower):
                expanded_q = cleaned
                break
        if not expanded_q and sugs:
            cleaned = _clean_suggestion_phrase(sugs[0])
            if cleaned and cleaned.lower() != q_lower:
                expanded_q = cleaned

        exp_task = (
            asyncio.create_task(_yt_search_songs_async(expanded_q, limit=15))
            if expanded_q
            else None
        )

        songs_res = await primary_task
        exp_res = await exp_task if exp_task else []

        raw_items = []
        if isinstance(songs_res, list):
            raw_items.extend((idx, item) for idx, item in enumerate(songs_res))
        if isinstance(exp_res, list):
            raw_items.extend((idx, item) for idx, item in enumerate(exp_res))

        # Filter out forbidden junk (mix, remix, dholki, dj, mashup, lofi, etc.) unless explicitly queried
        clean_items = []
        seen = set()
        for idx, item in raw_items:
            vid = item.get("videoId")
            if not vid or vid in seen:
                continue
            title = (item.get("title") or "").lower()
            arts = [a.get("name", "").lower() for a in item.get("artists", [])]
            art_str = " ".join(arts)

            is_junk = any(k in title or k in art_str for k in FORBIDDEN_KEYWORDS if k not in q_lower)
            if is_junk:
                continue

            item["_yt_idx"] = idx
            seen.add(vid)
            clean_items.append(item)

        # Score and rank entire list (prefix/relevance gated, most famous official songs on top)
        scored_pairs = [(rank_track(it, q_clean, expanded_q, it.get("_yt_idx", 10)), it) for it in clean_items]
        scored_pairs.sort(key=lambda x: x[0], reverse=True)

        # Always preserve the full ranked catalog list (Spotify / YT Music behavior — never collapse to 1 track)
        final_items = [it for _, it in scored_pairs][:35]

        formatted_tracks = [format_track(item) for item in final_items]
        if formatted_tracks:
            formatted_tracks[0]["isTopHit"] = True

        while len(_SEARCH_CACHE) >= 400:
            _SEARCH_CACHE.pop(next(iter(_SEARCH_CACHE)), None)
        if formatted_tracks:
            _SEARCH_CACHE[q_lower] = {"ts": now, "data": formatted_tracks}
        return formatted_tracks

    task = asyncio.create_task(_run_search())
    _INFLIGHT_SEARCH[q_lower] = task
    task.add_done_callback(lambda t: _INFLIGHT_SEARCH.pop(q_lower, None) if _INFLIGHT_SEARCH.get(q_lower) is t else None)
    try:
        return await asyncio.shield(task)
    except Exception:
        return []


# Official YouTube Music Weekly / Daily Chart Playlist IDs (matching SonicView's catalog structure)
YTMUSIC_OFFICIAL_CHARTS = {
    'trending': 'OLAK5uy_lSTp1DIuzZBUyee3kDsXwPgP25WdfwB40',  # Trending 20 India
    'india': 'OLAK5uy_lSTp1DIuzZBUyee3kDsXwPgP25WdfwB40',
    'hindi': 'PL4fGSI1pDJn5RgLW0Sb_zECecWdH_4zOX',           # Top Weekly Videos Hindi
    'punjabi': 'PL4fGSI1pDJn5JXkyIohg2RstsbL2SnRew',         # Top Weekly Videos Punjabi
    'tamil': 'PL4fGSI1pDJn4WX22qg1Po7qKOwOb4H6Sk',           # Top Weekly Videos Tamil
    'telugu': 'PL4fGSI1pDJn5ALuqpEj_YZ8mEyw9WN8jd',          # Top Weekly Videos Telugu
    'bhojpuri': 'PL4fGSI1pDJn4ivDqrsepD3tvHsp0KTDRM',        # Top Weekly Videos Bhojpuri
    'haryanvi': 'PL4fGSI1pDJn4tiNLMZVGGt2Kghgw__2u0',        # Top Weekly Videos Haryanvi
    'english': 'PL4fGSI1pDJn49TUu37nJoN2QTeYuRwmNv',         # Top Weekly Videos International
    'global': 'PL4fGSI1pDJn49TUu37nJoN2QTeYuRwmNv',
}

@app.get("/api/regional-top")
async def regional_top(language: str):
    lang_key = validate_query_param(language, "language", max_len=40).lower()
    if not lang_key:
        raise HTTPException(status_code=400, detail="Missing language parameter.")
    cached = _REGIONAL_CACHE.get(lang_key)
    if cached is not None:
        return cached

    async def _load_regional():
        # 1. First priority: Check official YouTube Music curated chart playlists
        if lang_key in YTMUSIC_OFFICIAL_CHARTS:
            playlist_id = YTMUSIC_OFFICIAL_CHARTS[lang_key]
            try:
                pl = await asyncio.to_thread(ytmusic.get_playlist, playlist_id, limit=30)
                tracks = pl.get("tracks", [])
                if tracks:
                    formatted = []
                    for t in tracks:
                        if t.get("videoId"):
                            track_item = format_track(t)
                            track_item["genre"] = language
                            formatted.append(track_item)
                    if formatted:
                        res = formatted[:25]
                        _REGIONAL_CACHE.set(lang_key, res)
                        return res
            except Exception as e:
                log_event("warning", "official_chart_fetch_failed", language=lang_key, error_type=type(e).__name__)

        # 2. General/Language Search on YouTube Music Catalog
        search_query = f"Top {language} Songs"
        if lang_key == "90s":
            search_query = "90s Bollywood Hits"
        elif lang_key == "pakistani":
            search_query = "Top Pakistani Coke Studio Songs"

        raw_songs = await asyncio.to_thread(ytmusic.search, search_query, filter="songs")

        formatted = []
        seen = set()
        for item in raw_songs:
            vid = item.get("videoId")
            if vid and vid not in seen:
                seen.add(vid)
                track_item = format_track(item)
                track_item["genre"] = language
                formatted.append(track_item)

        res = formatted[:25]
        if res:
            _REGIONAL_CACHE.set(lang_key, res)
        return res

    try:
        return await _coalesce_inflight(_INFLIGHT_REGIONAL, lang_key, _load_regional)
    except Exception as e:
        raise_safe_internal_error("regional_top", e)

def extract_playlist_id(query_or_url: str) -> str:
    query_or_url = query_or_url.strip()
    if "list=" in query_or_url:
        parsed = urllib.parse.urlparse(query_or_url)
        qs = urllib.parse.parse_qs(parsed.query)
        if "list" in qs and qs["list"]:
            return qs["list"][0]
    return query_or_url

@app.get("/api/playlist")
async def get_playlist_endpoint(id: str, limit: int = 100):
    """
    Fetches tracks from a YouTube Music or YouTube playlist / album.
    Accepts full playlist URL (e.g. https://music.youtube.com/playlist?list=...) or playlist ID (e.g. PL...) or album browse ID.
    """
    raw_id = validate_query_param(id, "id", max_len=256)
    if limit < 1 or limit > 200:
        raise HTTPException(status_code=400, detail="Parameter 'limit' must be between 1 and 200.")
    playlist_id = extract_playlist_id(raw_id)
    if not playlist_id or len(playlist_id) > 128:
        raise HTTPException(status_code=400, detail="Missing or invalid playlist ID")

    cache_key = f"{playlist_id}:{limit}"
    cached = _PLAYLIST_CACHE.get(cache_key)
    if cached is not None:
        return cached

    async def _load_playlist():
        # 1. Try ytmusic.get_playlist
        try:
            pl_data = await asyncio.to_thread(ytmusic.get_playlist, playlist_id, limit=limit)
            if pl_data and "tracks" in pl_data:
                formatted_tracks = []
                for t in pl_data.get("tracks", []):
                    if t.get("videoId"):
                        formatted_tracks.append(format_track(t))
                
                thumbnails = pl_data.get("thumbnails") or []
                art = thumbnails[-1]["url"] if thumbnails else (formatted_tracks[0]["art"] if formatted_tracks else "")
                
                author_val = pl_data.get("author")
                author_str = author_val.get("name", "YouTube Music") if isinstance(author_val, dict) else str(author_val or "YouTube Music")
                
                payload = {
                    "id": playlist_id,
                    "title": pl_data.get("title", "YouTube Playlist"),
                    "description": pl_data.get("description", ""),
                    "item_count": len(formatted_tracks),
                    "art": art,
                    "author": author_str,
                    "tracks": formatted_tracks
                }
                _PLAYLIST_CACHE.set(cache_key, payload)
                return payload
        except Exception as e:
            log_event("warning", "ytmusic_get_playlist_failed", error_type=type(e).__name__)

        # 2. Try ytmusic.get_album if it might be an album / browse ID (e.g. OLAK5uy...)
        if playlist_id.startswith("OLAK") or playlist_id.startswith("MPRE"):
            try:
                album_data = await asyncio.to_thread(ytmusic.get_album, playlist_id)
                if album_data and "tracks" in album_data:
                    formatted_tracks = []
                    for t in album_data.get("tracks", []):
                        if t.get("videoId"):
                            formatted_tracks.append(format_track(t))
                    thumbnails = album_data.get("thumbnails") or []
                    art = thumbnails[-1]["url"] if thumbnails else (formatted_tracks[0]["art"] if formatted_tracks else "")
                    artists = album_data.get("artists") or [{"name": "Unknown Artist"}]
                    payload = {
                        "id": playlist_id,
                        "title": album_data.get("title", "Album"),
                        "description": album_data.get("description", ""),
                        "item_count": len(formatted_tracks),
                        "art": art,
                        "author": artists[0].get("name", "Unknown Artist") if isinstance(artists[0], dict) else str(artists[0]),
                        "tracks": formatted_tracks
                    }
                    _PLAYLIST_CACHE.set(cache_key, payload)
                    return payload
            except Exception as e:
                log_event("warning", "ytmusic_get_album_failed", error_type=type(e).__name__)

        # 3. Fallback to yt-dlp flat extraction
        try:
            def _extract_ytdlp():
                ydl_opts = {
                    'extract_flat': True,
                    'quiet': True,
                    'skip_download': True,
                    'ignoreerrors': True
                }
                if _COOKIES_FILE_PATH and os.path.exists(_COOKIES_FILE_PATH):
                    ydl_opts['cookiefile'] = _COOKIES_FILE_PATH
                target_url = id if id.startswith("http") else f"https://www.youtube.com/playlist?list={playlist_id}"
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    info = ydl.extract_info(target_url, download=False)
                    if not info:
                        return None
                    entries = info.get('entries', []) or []
                    tracks = []
                    for e in entries:
                        if not e or not e.get('id'):
                            continue
                        vid = e.get('id')
                        duration_s = e.get('duration') or 0
                        dur_str = f"{int(duration_s) // 60}:{int(duration_s) % 60:02d}" if duration_s else "0:00"
                        thumbnails = e.get('thumbnails') or []
                        art = thumbnails[-1]['url'] if thumbnails else f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                        tracks.append({
                            "id": vid,
                            "title": e.get('title', 'Unknown Title'),
                            "artist": e.get('uploader') or e.get('channel') or "Unknown Artist",
                            "duration": dur_str,
                            "art": art,
                            "genre": "",
                            "preview_url": ""
                        })
                        if len(tracks) >= limit:
                            break
                    return {
                        "id": playlist_id,
                        "title": info.get('title', 'YouTube Playlist'),
                        "description": info.get('description', ''),
                        "item_count": len(tracks),
                        "art": tracks[0]['art'] if tracks else '',
                        "author": info.get('uploader') or "YouTube",
                        "tracks": tracks
                    }
            async with _get_ydl_semaphore():
                result = await asyncio.to_thread(_extract_ytdlp)
            if result and result.get("tracks"):
                _PLAYLIST_CACHE.set(cache_key, result)
                return result
        except Exception as e:
            log_event("warning", "ytdlp_playlist_failed", error_type=type(e).__name__)

        raise HTTPException(status_code=404, detail=f"Could not load playlist for '{playlist_id}'. Please check if the playlist is public or unlisted.")

    return await _coalesce_inflight(_INFLIGHT_PLAYLIST, cache_key, _load_playlist)

_STREAM_CACHE = {}

_YDL_OPTS = {
    'format': 'bestaudio/best',
    'quiet': True,
    'no_warnings': True,
    'extractor_args': {
        'youtube': {
            'player_client': ['android', 'ios', 'web'],
            'skip': ['dash', 'hls']
        }
    },
    'check_formats': False,
    'youtube_include_dash_manifest': False,
    'youtube_include_hls_manifest': False,
}
if _COOKIES_FILE_PATH and os.path.exists(_COOKIES_FILE_PATH):
    _YDL_OPTS['cookiefile'] = _COOKIES_FILE_PATH

_GLOBAL_YDL = yt_dlp.YoutubeDL(_YDL_OPTS)

@app.api_route("/api/proxy_stream", methods=["GET", "HEAD"])
async def proxy_stream(request: Request, url: str):
    current_url = await _validate_proxy_url(url)

    headers = {"User-Agent": "Mozilla/5.0"}
    range_header = request.headers.get("range")
    if range_header:
        headers["Range"] = range_header
    elif request.method == "HEAD":
        headers["Range"] = "bytes=0-1"

    client = _get_stream_proxy_client()
    r = None
    # Upstream CDN drops raw HEAD requests; always send GET with Range upstream.
    # Follow redirects manually so every hop passes SSRF/host validation.
    for _ in range(4):
        req = client.build_request("GET", current_url, headers=headers)
        r = await client.send(req, stream=True, follow_redirects=False)
        if r.status_code in (301, 302, 303, 307, 308):
            location = r.headers.get("location")
            await r.aclose()
            r = None
            if not location:
                raise HTTPException(status_code=502, detail="Empty upstream redirect.")
            next_url = urllib.parse.urljoin(current_url, location)
            current_url = await _validate_proxy_url(next_url)
            continue
        break
    if r is None:
        raise HTTPException(status_code=502, detail="Too many upstream redirects.")

    resp_headers = {
        "Access-Control-Expose-Headers": "Content-Range, Content-Length, Accept-Ranges",
        "Accept-Ranges": "bytes",
        "Vary": "Origin",
    }
    origin = request.headers.get("origin", "")
    if origin in _ALLOWED_ORIGIN_SET:
        resp_headers["Access-Control-Allow-Origin"] = origin
        resp_headers["Access-Control-Allow-Headers"] = "Range, Accept, Content-Type"
    for k, v in r.headers.items():
        if k.lower() in ["content-type", "content-length", "content-range", "accept-ranges"]:
            resp_headers[k] = v

    if request.method == "HEAD":
        await r.aclose()
        return Response(status_code=200, headers=resp_headers)

    async def stream_generator():
        try:
            async for chunk in r.aiter_bytes(chunk_size=65536):
                yield chunk
        finally:
            await r.aclose()

    return StreamingResponse(
        stream_generator(),
        status_code=r.status_code,
        headers=resp_headers
    )

@app.get("/api/stream")
async def get_stream(video_id: str, title: Optional[str] = None, artist: Optional[str] = None, quality: str = "high"):
    clean_vid = validate_query_param(video_id, "video_id", max_len=64)
    if not re.match(r"^(?:[A-Za-z0-9_-]{10,12}|jiosaavn:[A-Za-z0-9_-]{1,40})$", clean_vid):
        raise HTTPException(status_code=400, detail="Invalid video_id format.")
    title = validate_query_param(title, "title", max_len=120) if title else None
    artist = validate_query_param(artist, "artist", max_len=120) if artist else None
    if quality not in {"low", "standard", "normal", "good", "high", "lossless"}:
        raise HTTPException(status_code=400, detail="Invalid quality value.")
    video_id = clean_vid
    try:
        now = time.time()
        # 0. Check in-memory stream cache (valid for 2 hours)
        if video_id in _STREAM_CACHE and (now - _STREAM_CACHE[video_id].get("time", 0) < 7200):
            cached = _STREAM_CACHE[video_id]
            stream_url = cached.get("stream_url", "")
            if stream_url:
                proxy_url = f"/api/proxy_stream?url={urllib.parse.quote(stream_url)}"
                return {
                    "stream_url": stream_url,
                    "proxy_url": proxy_url,
                    "video_url": cached.get("video_url", ""),
                    "skip_segments": cached.get("skip_segments", [])
                }

        stream_key = f"{video_id}:{quality}"
        return await _coalesce_inflight(
            _INFLIGHT_STREAM,
            stream_key,
            lambda: _resolve_stream_uncached(video_id, title, artist, quality),
        )
    except HTTPException:
        raise
    except Exception as e:
        raise_safe_internal_error("get_stream", e)


async def _resolve_stream_uncached(video_id: str, title: Optional[str] = None, artist: Optional[str] = None, quality: str = "high"):
    try:
        # Extract stream URL using pre-warmed Global YDL instance
        stream_url = ""
        video_url = ""
        skip_segments = []

        try:
            async def do_extract():
                async with _get_ydl_semaphore():
                    return await asyncio.to_thread(
                        _GLOBAL_YDL.extract_info,
                        f"https://www.youtube.com/watch?v={video_id}",
                        download=False,
                    )

            info = await do_extract()

            if info:
                url = info.get('url')
                if not url and 'requested_formats' in info:
                    url = info['requested_formats'][0]['url']
                elif not url and 'formats' in info:
                    audio_formats = [f for f in info['formats'] if f.get('acodec') != 'none' and f.get('url')]
                    if audio_formats:
                        url = audio_formats[-1]['url']
                    else:
                        url = info['formats'][-1]['url']
                stream_url = url
                
                # Extract background video URL
                if 'formats' in info:
                    v_formats = [f for f in info['formats'] if f.get('vcodec') != 'none' and f.get('height', 0) and f.get('height', 0) <= 480 and f.get('ext') == 'mp4']
                    if v_formats:
                        v_formats.sort(key=lambda x: x.get('height', 0), reverse=True)
                        video_url = v_formats[0].get('url')
                    else:
                        v_formats_any = [f for f in info['formats'] if f.get('vcodec') != 'none' and f.get('height', 0) and f.get('height', 0) <= 480]
                        if v_formats_any:
                            v_formats_any.sort(key=lambda x: x.get('height', 0), reverse=True)
                            video_url = v_formats_any[0].get('url')
        except Exception as e:
            log_event("warning", "ytdlp_direct_failed", error_type=type(e).__name__)

        # Search fallback: if direct video extraction failed or video unavailable, search by title and artist!
        if not stream_url and (title or artist):
            try:
                search_query = f"ytsearch1:{title or ''} {artist or ''} audio".strip()
                log_event("info", "ytdlp_search_fallback")
                async with _get_ydl_semaphore():
                    search_info = await asyncio.to_thread(
                        _GLOBAL_YDL.extract_info,
                        search_query,
                        download=False,
                    )
                if search_info and 'entries' in search_info and len(search_info['entries']) > 0:
                    info = search_info['entries'][0]
                    url = info.get('url')
                    if not url and 'requested_formats' in info:
                        url = info['requested_formats'][0]['url']
                    elif not url and 'formats' in info:
                        audio_formats = [f for f in info['formats'] if f.get('acodec') != 'none' and f.get('url')]
                        if audio_formats:
                            url = audio_formats[-1]['url']
                        else:
                            url = info['formats'][-1]['url']
                    stream_url = url
            except Exception as se:
                log_event("warning", "ytsearch_fallback_failed", error_type=type(se).__name__)

        if not stream_url:
            raise Exception("Failed to extract stream URL from all sources.")
            
        proxy_url = f"/api/proxy_stream?url={urllib.parse.quote(stream_url)}"
        
        # Save to bounded cache (max 1000 entries to prevent unbounded RAM growth)
        if len(_STREAM_CACHE) >= 1000:
            now_evict = time.time()
            expired = [k for k, v in _STREAM_CACHE.items() if now_evict - v.get("time", 0) >= 7200]
            for k in expired:
                _STREAM_CACHE.pop(k, None)
            while len(_STREAM_CACHE) >= 1000:
                oldest_key = next(iter(_STREAM_CACHE))
                _STREAM_CACHE.pop(oldest_key, None)
        _STREAM_CACHE[video_id] = {
            "time": time.time(),
            "stream_url": stream_url,
            "video_url": video_url,
            "skip_segments": skip_segments
        }

        return {
            "stream_url": stream_url, 
            "proxy_url": proxy_url, 
            "video_url": video_url, 
            "skip_segments": skip_segments
        }
    except Exception as e:
        raise_safe_internal_error("resolve_stream_uncached", e)

import re

def is_same_song_title(t1: str, t2: str) -> bool:
    if not t1 or not t2:
        return False
    import re
    c1 = re.sub(r'[\(\[\{].*?[\)\]\}]', '', t1).split(' - ')[0].split(' | ')[0].strip().lower()
    c2 = re.sub(r'[\(\[\{].*?[\)\]\}]', '', t2).split(' - ')[0].split(' | ')[0].strip().lower()
    c1 = re.sub(r'[^a-z0-9]', '', c1)
    c2 = re.sub(r'[^a-z0-9]', '', c2)
    if not c1 or not c2:
        return False
    return c1 == c2 or (len(c1) >= 5 and len(c2) >= 5 and (c1 in c2 or c2 in c1))

@app.get("/api/recommend")
async def get_recommendations(seed: str, target_year: int = None, title: str = "Unknown", artist: str = "Unknown", dna: str = "Unknown"):
    clean_seed = validate_query_param(seed, "seed", max_len=64)
    title = validate_query_param(title, "title", max_len=120) or "Unknown"
    artist = validate_query_param(artist, "artist", max_len=120) or "Unknown"
    dna = validate_query_param(dna, "dna", max_len=120) or "Unknown"
    rec_key = f"{clean_seed}:{target_year or ''}:{title.strip().lower()}:{artist.strip().lower()}:{dna.strip().lower()}"
    cached = _RECOMMEND_CACHE.get(rec_key)
    if cached is not None:
        return cached

    async def _load_recommendations():
        tracks = []
        seen_ids = set()
        seen_titles = set()
        exclude_terms = ["mashup", "remix", "mixtape", "non stop", "nonstop", "megamix"]

        seed_is_video_id = bool(re.match(r'^[A-Za-z0-9_-]{10,12}$', clean_seed))

        # 1. Primary Recommendation Source: Native YouTube Music Watch Radio
        # If seed is a video ID, query the collaborative radio graph directly
        if seed_is_video_id:
            seen_ids.add(clean_seed)
            try:
                radio_tracks = await get_ytmusic_radio_tracks(clean_seed, limit=35)
                for item in radio_tracks:
                    vid = item.get("id")
                    t_name = item.get("title", "")
                    title_lower = t_name.lower()
                    if vid and vid not in seen_ids and not any(term in title_lower for term in exclude_terms):
                        if title and title != "Unknown" and is_same_song_title(t_name, title):
                            continue
                        # Prevent duplicate title variants in recommended list
                        c_title = re.sub(r'[^a-z0-9]', '', t_name.split(' - ')[0].split(' | ')[0].lower())
                        if len(c_title) >= 4 and c_title in seen_titles:
                            continue
                        if len(c_title) >= 4:
                            seen_titles.add(c_title)
                        seen_ids.add(vid)
                        tracks.append(item)
            except Exception as e:
                log_event("warning", "direct_radio_error", error_type=type(e).__name__)

        # 2. Secondary Source: Resolve track if title & artist are provided
        if len(tracks) < 15 and title and title != "Unknown":
            try:
                s_res = await asyncio.to_thread(
                    ytmusic.search,
                    f"{clean_music_text(title)} {clean_music_text(artist)}",
                    filter="songs",
                    limit=1,
                )
                if s_res and s_res[0].get("videoId"):
                    seed_vid = s_res[0]["videoId"]
                    seen_ids.add(seed_vid)
                    radio_tracks = await get_ytmusic_radio_tracks(seed_vid, limit=25)
                    for item in radio_tracks:
                        vid = item.get("id")
                        t_name = item.get("title", "")
                        title_lower = t_name.lower()
                        if vid and vid not in seen_ids and not any(term in title_lower for term in exclude_terms):
                            if is_same_song_title(t_name, title):
                                continue
                            c_title = re.sub(r'[^a-z0-9]', '', t_name.split(' - ')[0].split(' | ')[0].lower())
                            if len(c_title) >= 4 and c_title in seen_titles:
                                continue
                            if len(c_title) >= 4:
                                seen_titles.add(c_title)
                            seen_ids.add(vid)
                            tracks.append(item)
                            if len(tracks) >= 35:
                                break
            except Exception as e:
                log_event("warning", "radio_candidate_expansion_error", error_type=type(e).__name__)

        # 3. Latent Acoustic & Collaborative Graph
        if len(tracks) < 10 and title and title != "Unknown":
            graph_candidates = await fetch_acoustic_graph_candidates(title, artist, limit=15)
            if graph_candidates:
                resolve_tasks = []
                for t_name, a_name in graph_candidates:
                    query = f"{t_name} {a_name}".strip()
                    if query and not is_same_song_title(t_name, title):
                        resolve_tasks.append(resolve_ytmusic_track(query))
                
                if resolve_tasks:
                    resolved_tracks = await asyncio.gather(*resolve_tasks, return_exceptions=True)
                    for item in resolved_tracks:
                        if isinstance(item, dict) and item.get("id"):
                            vid = item["id"]
                            t_name = item.get("title", "")
                            title_lower = t_name.lower()
                            if vid not in seen_ids and not any(term in title_lower for term in exclude_terms):
                                if not is_same_song_title(t_name, title):
                                    c_title = re.sub(r'[^a-z0-9]', '', t_name.split(' - ')[0].split(' | ')[0].lower())
                                    if len(c_title) >= 4 and c_title in seen_titles:
                                        continue
                                    if len(c_title) >= 4:
                                        seen_titles.add(c_title)
                                    seen_ids.add(vid)
                                    tracks.append(item)

        # For standard radio / up-next queues, return instant high-quality recommendations (<800ms)
        if len(tracks) > 0 and dna == "Unknown":
            result = tracks[:25]
            _RECOMMEND_CACHE.set(rec_key, result)
            return result
                        
        result = tracks[:20]
        if result:
            _RECOMMEND_CACHE.set(rec_key, result)
        return result

    try:
        return await _coalesce_inflight(_INFLIGHT_RECOMMEND, rec_key, _load_recommendations)
    except HTTPException:
        raise
    except Exception as e:
        raise_safe_internal_error("recommend", e)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)