#!/usr/bin/env python3
"""Debug Polygon WebSocket auth (does not print API key)."""
import asyncio
import json
import os

import websockets

WS_URL = os.getenv("POLYGON_WS_URL", "wss://socket.polygon.io/stocks")
API_KEY = os.getenv("POLYGON_API_KEY", "")


async def test_url(url: str) -> None:
    print(f"\n--- Testing {url} ---")
    if not API_KEY:
        print("POLYGON_API_KEY not set")
        return
    key = API_KEY.strip()
    try:
        async with websockets.connect(url, open_timeout=10) as ws:
            first = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
            msgs = first if isinstance(first, list) else [first]
            print("on_connect:", [m.get("status") for m in msgs if isinstance(m, dict)])

            await ws.send(json.dumps({"action": "auth", "params": key}))
            for i in range(3):
                raw = json.loads(await asyncio.wait_for(ws.recv(), timeout=5))
                batch = raw if isinstance(raw, list) else [raw]
                for m in batch:
                    if isinstance(m, dict) and m.get("ev") == "status":
                        print(f"after_auth[{i}]:", m.get("status"), "-", m.get("message", ""))
    except Exception as e:
        print("error:", type(e).__name__, str(e))


async def test_rest() -> None:
    import urllib.request

    if not API_KEY:
        return
    url = f"https://api.polygon.io/v3/reference/tickers/AAPL?apiKey={API_KEY.strip()}"
    print("\n--- REST ticker lookup ---")
    try:
        with urllib.request.urlopen(url, timeout=10) as r:
            data = json.loads(r.read())
        print("rest_status:", data.get("status", "error"))
    except Exception as e:
        print("rest_error:", e)


async def main() -> None:
    await test_rest()
    await test_url(WS_URL)
    if "delayed" not in WS_URL:
        await test_url("wss://delayed.polygon.io/stocks")


if __name__ == "__main__":
    asyncio.run(main())
