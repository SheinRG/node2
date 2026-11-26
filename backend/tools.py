"""The five tools the agent can call.

Rules every tool follows:
  * It is an async function.
  * It never raises. It returns {"ok": True, "data": ...} or {"ok": False, "error": "..."}
    so the agent (and the LLM) can read the failure and decide what to do next.
  * Results are kept small, because they get sent back to the LLM and tokens cost money/rate limit.
"""

import asyncio
import math
import time

import httpx

import faults

HEADERS = {"User-Agent": "TripPilot/0.1 (student take-home project)"}


def ok(data) -> dict:
    return {"ok": True, "data": data}


def fail(error: str) -> dict:
    return {"ok": False, "error": error}


# --------------------------------------------------------------------------------------
# 1. geocode_city  (Open-Meteo Geocoding API)
# --------------------------------------------------------------------------------------

async def geocode_city(name: str) -> dict:
    """Find a city's coordinates. Accepts 'Jaipur' or 'Jaipur, India'."""
    city, _, country_hint = str(name).partition(",")
    city, country_hint = city.strip(), country_hint.strip().lower()
    if not city:
        return fail("City name is empty.")

    try:
        async with httpx.AsyncClient(timeout=10, headers=HEADERS) as client:
            r = await client.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={"name": city, "count": 10, "language": "en", "format": "json"},
            )
            r.raise_for_status()
            results = r.json().get("results") or []
    except httpx.TimeoutException:
        return fail("Geocoding API timed out after 10s.")
    except httpx.HTTPError as e:
        return fail(f"Geocoding API error: {e}")

    if not results:
        return fail(f"No place found named '{city}'. Check the spelling or try a nearby bigger city.")

    # If the user gave a country ("Paris, France"), prefer a match in that country.
    # Otherwise the API already sorts by relevance/population, so take the first.
    best = results[0]
    if country_hint:
        for res in results:
            if country_hint in (res.get("country", "").lower(), res.get("country_code", "").lower()):
                best = res
                break

    return ok({
        "name": best.get("name"),
        "country": best.get("country"),
        "region": best.get("admin1"),
        "lat": best.get("latitude"),
        "lon": best.get("longitude"),
        "timezone": best.get("timezone"),
        "population": best.get("population"),
    })


# --------------------------------------------------------------------------------------
# 2. get_weather  (Open-Meteo Forecast API)
# --------------------------------------------------------------------------------------

# WMO weather codes -> short text. This is just a lookup table for the API's numeric codes.
WEATHER_CODES = {
    0: "clear sky", 1: "mainly clear", 2: "partly cloudy", 3: "overcast",
    45: "fog", 48: "fog", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle",
    56: "freezing drizzle", 57: "freezing drizzle", 61: "light rain", 63: "rain", 65: "heavy rain",
    66: "freezing rain", 67: "freezing rain", 71: "light snow", 73: "snow", 75: "heavy snow",
    77: "snow grains", 80: "rain showers", 81: "rain showers", 82: "violent rain showers",
    85: "snow showers", 86: "snow showers", 95: "thunderstorm", 96: "thunderstorm with hail",
    99: "thunderstorm with hail",
}


async def get_weather(lat: float, lon: float, days: int = 3) -> dict:
    """Daily forecast starting today: max/min temperature, rain chance and a weather description."""
    try:
        lat, lon, days = float(lat), float(lon), int(days)
    except (TypeError, ValueError):
        return fail(f"lat/lon must be numbers and days an integer, got lat={lat!r} lon={lon!r} days={days!r}.")
    days = max(1, min(days, 16))  # the free API forecasts up to 16 days

    try:
        async with httpx.AsyncClient(timeout=10, headers=HEADERS) as client:
            r = await client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": lat,
                    "longitude": lon,
                    "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code",
                    "timezone": "auto",
                    "forecast_days": days,
                },
            )
            r.raise_for_status()
            daily = r.json()["daily"]
    except httpx.TimeoutException:
        return fail("Weather API timed out after 10s.")
    except (httpx.HTTPError, KeyError, ValueError) as e:
        return fail(f"Weather API error: {e}")

    forecast = []
    for i, date in enumerate(daily["time"]):
        code = daily["weather_code"][i]
        forecast.append({
            "day": i + 1,
            "date": date,
            "max": daily["temperature_2m_max"][i],
            "min": daily["temperature_2m_min"][i],
            "rain_chance": daily["precipitation_probability_max"][i],
            "code": code,
            "description": WEATHER_CODES.get(code, "unknown"),
        })
    return ok({"unit": "celsius", "forecast": forecast})


# --------------------------------------------------------------------------------------
# 3. find_places  (OpenStreetMap Overpass API)
# --------------------------------------------------------------------------------------

# Each category maps to OpenStreetMap tag filters. Only named places are returned.
CATEGORY_FILTERS = {
    "attractions": ['["tourism"="attraction"]', '["tourism"="viewpoint"]', '["tourism"="zoo"]'],
    "museums": ['["tourism"="museum"]', '["tourism"="gallery"]'],
    "food": ['["amenity"="restaurant"]', '["amenity"="cafe"]', '["amenity"="fast_food"]', '["amenity"="food_court"]'],
    "parks": ['["leisure"="park"]', '["leisure"="garden"]', '["leisure"="nature_reserve"]'],
    "history": ['["historic"~"^(monument|castle|fort|palace|memorial|archaeological_site|ruins|city_gate|tomb|building)$"]'],
    "shopping": ['["amenity"="marketplace"]', '["shop"="mall"]', '["shop"="department_store"]'],
    "religious": ['["amenity"="place_of_worship"]["wikidata"]'],  # only notable ones, otherwise there are thousands
}

# Nominatim (OSM's search API) is the backup source. It understands "special phrases" like
# "museum" or "restaurant" inside a bounding box. Results are filtered to real POI classes,
# because a phrase like "palace" also matches "Palace Road" or "The Palace School".
# category -> (search phrases, OSM classes we accept for that category)
NOMINATIM_SEARCH = {
    "attractions": (["attraction", "viewpoint"], {"tourism"}),
    "museums": (["museum", "gallery"], {"tourism"}),
    "food": (["restaurant", "cafe"], {"amenity"}),
    "parks": (["park", "garden"], {"leisure"}),
    "history": (["fort", "palace", "monument"], {"historic", "tourism"}),
    "shopping": (["marketplace", "mall"], {"amenity", "shop"}),
    "religious": (["place of worship"], {"amenity"}),
}
NOT_PLACES_TO_VISIT = {"hotel", "guest_house", "hostel", "motel", "apartment", "information", "parking"}

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
SEARCH_RADIUS_M = 10000
MAX_PLACES = 15

# The public Overpass server is often overloaded. After it fails once we skip it for a few
# minutes, so every later call doesn't waste 15s waiting on a server we know is down.
_overpass_skip_until = 0.0


def _distance_km(lat1, lon1, lat2, lon2) -> float:
    """Haversine distance between two points."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(a))


def _notability(tags: dict) -> int:
    """Rough 'is this worth visiting' signal from OSM tags. A Wikipedia/Wikidata link is the strongest one."""
    score = 0
    if "wikidata" in tags or "wikipedia" in tags:
        score += 2
    if "tourism" in tags or "historic" in tags:
        score += 1
    if "website" in tags or "opening_hours" in tags:
        score += 1
    return score


def _make_place(name, kind, p_lat, p_lon, tags, center_lat, center_lon, score) -> dict:
    place = {
        "name": name,
        "type": kind,
        "lat": round(float(p_lat), 5),
        "lon": round(float(p_lon), 5),
        "distance_km": round(_distance_km(center_lat, center_lon, float(p_lat), float(p_lon)), 1),
        "notable": "wikidata" in tags or "wikipedia" in tags,
        "_score": score,
    }
    if tags.get("cuisine"):
        place["cuisine"] = tags["cuisine"]
    return place


async def _places_from_overpass(client, lat, lon, category) -> list[dict]:
    """Raises on any network/server problem; the caller decides what to do."""
    around = f"(around:{SEARCH_RADIUS_M},{lat},{lon})"
    parts = "".join(f'nwr{f}["name"]{around};' for f in CATEGORY_FILTERS[category])
    query = f"[out:json][timeout:15];({parts});out center 150;"
    r = await client.post(OVERPASS_URL, data={"data": query}, timeout=15)
    r.raise_for_status()

    places = []
    for el in r.json().get("elements", []):
        tags = el.get("tags", {})
        # Nodes have lat/lon directly; ways and relations have a computed "center".
        p_lat = el.get("lat") or el.get("center", {}).get("lat")
        p_lon = el.get("lon") or el.get("center", {}).get("lon")
        if p_lat is None:
            continue
        kind = (tags.get("tourism") or tags.get("historic") or tags.get("amenity")
                or tags.get("leisure") or tags.get("shop") or category)
        name = tags.get("name:en") or tags.get("name")
        places.append(_make_place(name, kind, p_lat, p_lon, tags, lat, lon, _notability(tags)))
    return places


async def _places_from_nominatim(client, lat, lon, category) -> list[dict]:
    """Backup source. Nominatim allows max 1 request per second, so we pause between phrases."""
    d = SEARCH_RADIUS_M / 111_000  # metres -> degrees (roughly)
    viewbox = f"{lon - d},{lat + d},{lon + d},{lat - d}"
    phrases, allowed_classes = NOMINATIM_SEARCH[category]
    places = []
    for i, phrase in enumerate(phrases):
        if i:
            await asyncio.sleep(1.1)
        r = await client.get("https://nominatim.openstreetmap.org/search", timeout=10, params={
            "q": phrase, "format": "jsonv2", "viewbox": viewbox, "bounded": 1,
            "limit": 40, "extratags": 1, "accept-language": "en",
        })
        r.raise_for_status()
        for res in r.json():
            if res.get("category") not in allowed_classes or res.get("type") in NOT_PLACES_TO_VISIT:
                continue
            tags = res.get("extratags") or {}
            # Nominatim's "importance" (0..1) is based on Wikipedia links, a good notability signal.
            score = 3 * float(res.get("importance") or 0) + _notability(tags)
            places.append(_make_place(res.get("name"), res.get("type"), res["lat"], res["lon"], tags, lat, lon, score))
    return places


async def find_places(lat: float, lon: float, category: str) -> dict:
    """Named places of one category within ~10 km of the given point, most notable first.

    Tries Overpass first (richest data). If Overpass is down, falls back to Nominatim and says so
    in the result, so the fallback is visible to the LLM and the user instead of hidden.
    """
    global _overpass_skip_until
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        return fail(f"lat/lon must be numbers, got lat={lat!r} lon={lon!r}.")
    category = str(category).strip().lower()
    if category not in CATEGORY_FILTERS:
        return fail(f"Unknown category '{category}'. Use one of: {', '.join(CATEGORY_FILTERS)}.")

    source, note, places = "overpass", None, None
    async with httpx.AsyncClient(headers=HEADERS) as client:
        if time.monotonic() >= _overpass_skip_until:
            try:
                places = await _places_from_overpass(client, lat, lon, category)
            except httpx.TimeoutException:
                note = "Overpass timed out after 15s"
            except (httpx.HTTPError, ValueError) as e:
                note = f"Overpass failed ({type(e).__name__})"
            if places is None:
                _overpass_skip_until = time.monotonic() + 300
        else:
            note = "Overpass failed recently, skipped it"

        if places is None:
            source = "nominatim"
            try:
                places = await _places_from_nominatim(client, lat, lon, category)
            except httpx.TimeoutException:
                return fail(f"{note}, and the backup (Nominatim) timed out too.")
            except (httpx.HTTPError, ValueError) as e:
                return fail(f"{note}, and the backup (Nominatim) failed: {e}")

    # Keep named places only, drop duplicates, most notable first, then closest.
    places.sort(key=lambda p: (-p["_score"], p["distance_km"]))
    unique, seen = [], set()
    for p in places:
        key = (p["name"] or "").strip().lower()
        if len(key) >= 3 and key not in seen:  # skips junk names like "M"
            seen.add(key)
            del p["_score"]
            unique.append(p)

    if not unique:
        return fail(f"No named '{category}' places found within {SEARCH_RADIUS_M // 1000} km. Try another category.")
    data = {"category": category, "source": source, "count": len(unique[:MAX_PLACES]), "places": unique[:MAX_PLACES]}
    if note:
        data["note"] = f"{note}; used Nominatim instead."
    return ok(data)


# --------------------------------------------------------------------------------------
# 4. convert_currency  (Frankfurter API, European Central Bank reference rates)
# --------------------------------------------------------------------------------------

async def convert_currency(amount: float, from_currency: str, to_currency: str) -> dict:
    """Convert money using today's ECB reference rate. Only ~30 major currencies are supported."""
    try:
        amount = float(amount)
    except (TypeError, ValueError):
        return fail(f"amount must be a number, got {amount!r}.")
    src, dst = str(from_currency).strip().upper(), str(to_currency).strip().upper()

    if src == dst:
        return ok({"amount": amount, "from": src, "to": dst, "rate": 1.0, "converted": round(amount, 2)})

    try:
        async with httpx.AsyncClient(timeout=10, headers=HEADERS, follow_redirects=True) as client:
            r = await client.get(
                "https://api.frankfurter.app/latest",
                params={"amount": amount, "from": src, "to": dst},
            )
            if r.status_code in (404, 422):
                # Unknown currency code. Fetch the supported list so the error is actually useful.
                supported = (await client.get("https://api.frankfurter.app/currencies")).json()
                return fail(f"Currency pair {src}->{dst} not supported by Frankfurter. Supported: {', '.join(supported)}.")
            r.raise_for_status()
            body = r.json()
    except httpx.TimeoutException:
        return fail("Currency API timed out after 10s.")
    except (httpx.HTTPError, ValueError) as e:
        return fail(f"Currency API error: {e}")

    converted = body["rates"][dst]
    return ok({
        "amount": amount,
        "from": src,
        "to": dst,
        "rate": round(converted / amount, 6) if amount else None,
        "converted": round(converted, 2),
        "date": body.get("date"),
    })


# --------------------------------------------------------------------------------------
# 5. calculate_budget  (pure Python)
# --------------------------------------------------------------------------------------

async def calculate_budget(items: list, limit: float | None = None) -> dict:
    """Add up cost items. Each item: {"label", "category", "cost", "day"(optional)}.

    The LLM must use this instead of doing arithmetic itself, because LLMs are bad at adding numbers.
    Items with no "day" (like a hotel for the whole trip) are grouped under "trip".
    """
    if not isinstance(items, list) or not items:
        return fail("items must be a non-empty list of {label, category, cost, day}.")

    total, by_category, by_day, bad = 0.0, {}, {}, []
    for i, item in enumerate(items):
        if not isinstance(item, dict):
            bad.append(f"item {i} is not an object")
            continue
        try:
            cost = float(item.get("cost", 0))
        except (TypeError, ValueError):
            bad.append(f"item {i} ({item.get('label', '?')}) has non-numeric cost {item.get('cost')!r}")
            continue
        if cost < 0:
            bad.append(f"item {i} ({item.get('label', '?')}) has negative cost")
            continue
        category = str(item.get("category") or "other").lower()
        day = str(item["day"]) if item.get("day") not in (None, "", 0) else "trip"
        total += cost
        by_category[category] = by_category.get(category, 0) + cost
        by_day[day] = by_day.get(day, 0) + cost

    if bad:
        return fail("Some items are invalid: " + "; ".join(bad))

    result = {
        "total": round(total, 2),
        "by_category": {k: round(v, 2) for k, v in sorted(by_category.items(), key=lambda kv: -kv[1])},
        "by_day": {k: round(v, 2) for k, v in by_day.items()},
        "item_count": len(items),
    }
    if limit is not None:
        try:
            limit = float(limit)
        except (TypeError, ValueError):
            return fail(f"limit must be a number, got {limit!r}.")
        result.update({
            "limit": round(limit, 2),
            "within_budget": total <= limit,
            "remaining": round(limit - total, 2),  # negative means over budget
            "percent_used": round(100 * total / limit, 1) if limit else None,
        })
    return ok(result)


# --------------------------------------------------------------------------------------
# Registry: what the LLM sees, and the single entry point the agent uses to call a tool.
# --------------------------------------------------------------------------------------

TOOLS = {
    "geocode_city": {
        "fn": geocode_city,
        "args": {"name": "string, city name, optionally 'City, Country'"},
        "returns": "{name, country, region, lat, lon, timezone}",
        "description": "Find a city's coordinates. Usually the first step.",
    },
    "get_weather": {
        "fn": get_weather,
        "args": {"lat": "number", "lon": "number", "days": "integer 1-16"},
        "returns": "{forecast: [{day, date, max, min, rain_chance, description}]}",
        "description": "Daily forecast starting today, temperatures in C, rain chance in %.",
    },
    "find_places": {
        "fn": find_places,
        "args": {"lat": "number", "lon": "number", "category": "one of: " + ", ".join(CATEGORY_FILTERS)},
        "returns": "{places: [{name, type, lat, lon, notable}]}",
        "description": f"Up to {MAX_PLACES} real named places of one category within {SEARCH_RADIUS_M // 1000} km, "
                       "most notable first. Call once per category you need.",
    },
    "convert_currency": {
        "fn": convert_currency,
        "args": {"amount": "number", "from_currency": "ISO code e.g. EUR", "to_currency": "ISO code e.g. INR"},
        "returns": "{converted, rate}",
        "description": "Convert money with today's ECB rate. Only useful when two different currencies are involved.",
    },
    "calculate_budget": {
        "fn": calculate_budget,
        "args": {"items": "list of {label, category, cost, day}", "limit": "number, the budget (optional)"},
        "returns": "{total, by_category, by_day, within_budget, remaining, percent_used}",
        "description": "Add up cost items and compare with the budget.",
    },
}


def tool_catalog(exclude: tuple[str, ...] = ()) -> str:
    """Plain-text list of tools for the LLM prompt."""
    lines = []
    for name, t in TOOLS.items():
        if name in exclude:
            continue
        args = ", ".join(f"{k}: {v}" for k, v in t["args"].items())
        lines.append(f"- {name}({args}) -> {t['returns']}\n    {t['description']}")
    return "\n".join(lines)


async def run_tool(name: str, args: dict) -> dict:
    """Call a tool by name. Unknown tools and bad arguments come back as errors, never exceptions."""
    tool = TOOLS.get(name)
    if tool is None:
        return fail(f"Unknown tool '{name}'. Available: {', '.join(TOOLS)}.")
    if not isinstance(args, dict):
        return fail(f"Arguments for {name} must be an object, got {type(args).__name__}.")
    injected = await faults.tool_fault(name)  # demo failure injection, normally None
    if injected:
        return injected
    try:
        return await tool["fn"](**args)
    except TypeError as e:  # wrong or missing argument names
        return fail(f"Bad arguments for {name}: {e}. Expected: {', '.join(tool['args'])}.")
    except Exception as e:  # last-resort guard so one tool can never crash the agent
        return fail(f"{name} crashed: {type(e).__name__}: {e}")
