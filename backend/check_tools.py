"""Smoke test: call every tool once against the live APIs and print a short summary.

Run:  python check_tools.py
"""

import asyncio
import json
import time

from tools import run_tool


async def check(name: str, args: dict) -> dict:
    start = time.perf_counter()
    result = await run_tool(name, args)
    ms = int((time.perf_counter() - start) * 1000)
    status = "OK  " if result["ok"] else "FAIL"
    preview = json.dumps(result.get("data", result.get("error")), ensure_ascii=False)
    print(f"[{status}] {name}({args}) {ms}ms\n        {preview[:300]}\n")
    return result


async def main():
    print("== Happy paths ==\n")
    geo = await check("geocode_city", {"name": "Jaipur"})
    lat, lon = geo["data"]["lat"], geo["data"]["lon"]
    await check("geocode_city", {"name": "Paris, United States"})
    await check("get_weather", {"lat": lat, "lon": lon, "days": 3})
    await check("find_places", {"lat": lat, "lon": lon, "category": "history"})
    await check("find_places", {"lat": lat, "lon": lon, "category": "food"})
    await check("convert_currency", {"amount": 500, "from_currency": "USD", "to_currency": "INR"})
    await check("calculate_budget", {
        "items": [
            {"label": "Hotel, 2 nights", "category": "stay", "cost": 6000},
            {"label": "Amber Fort tickets", "category": "attractions", "cost": 400, "day": 1},
            {"label": "Dinner", "category": "food", "cost": 1200, "day": 1},
        ],
        "limit": 5000,
    })

    print("== Error paths (each should be a clean FAIL, never a crash) ==\n")
    await check("geocode_city", {"name": "Xyzzyqwerty"})
    await check("find_places", {"lat": lat, "lon": lon, "category": "spaceports"})
    await check("convert_currency", {"amount": 10, "from_currency": "USD", "to_currency": "XYZ"})
    await check("calculate_budget", {"items": [{"label": "x", "cost": "lots"}]})
    await check("get_weather", {"latitude": lat})  # wrong arg name
    await check("teleport", {})  # unknown tool


if __name__ == "__main__":
    asyncio.run(main())
