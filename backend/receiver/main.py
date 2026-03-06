from fastapi import FastAPI
import uvicorn

app = FastAPI(title="Basic Backend", description="Basic FastAPI backend with health checks")

@app.get("/health", tags=["Health"])
async def health_check():
    return {"status": "ok", "message": "Service is healthy"}

if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
