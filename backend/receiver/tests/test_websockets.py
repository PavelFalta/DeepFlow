import json
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_full_stream_websocket_validation():
    """
    Test that the full bed-analysis stream connects and handles invalid methods gracefully.
    """
    with client.websocket_connect("/ws/bed-analysis/bed_123?method=invalid_algo") as websocket:
        data = websocket.receive_json()
        assert "error" in data
        assert "invalid_algo" in data["error"]

def test_analysis_only_websocket_connection():
    """
    Test that a valid connection to the lightweight analysis-only stream begins returning data.
    """
    with client.websocket_connect("/ws/bed-analysis-only/bed_456") as websocket:
        # We expect a payload very quickly containing only bed_id and analysis
        data = websocket.receive_json()
        
        assert data["bed_id"] == "bed_456"
        assert "analysis" in data
        assert "data_chunk" not in data # Ensure it stays lightweight
        assert "z_score_anomaly" in data["analysis"]
