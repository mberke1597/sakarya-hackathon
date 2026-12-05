import httpx

async def submit_reconstruction(base_url: str, files: dict[str, tuple[str, bytes, str]], timeout: float) -> dict:
    async with httpx.AsyncClient(timeout=timeout) as client:
        response=await client.post(base_url.rstrip("/")+"/reconstruct", files=files)
    if response.status_code >= 400:
        try: detail=response.json().get("detail","")
        except Exception: detail=""
        raise RuntimeError(detail or f"Mesh servisi HTTP {response.status_code} yanıtı verdi.")
    try: data=response.json()
    except ValueError as exc: raise RuntimeError("Mesh servisi geçersiz JSON döndürdü.") from exc
    if not data.get("job_id") or not data.get("status"): raise RuntimeError("Mesh servisi job_id/status alanlarını döndürmedi.")
    return data
