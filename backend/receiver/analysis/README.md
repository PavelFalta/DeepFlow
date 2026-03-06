# Analysis Methods Guide

## How to Create a New Analyzer

We use a modular approach for processing continuous bed signal data streams. To add a new mathematical algorithm or machine learning analysis model, simply follow these structured steps:

### 1. Create a New File
Inside the `analysis/` folder, create a new Python file for your analyzer (e.g., `my_algorithm.py`).

### 2. Inherit from `BaseAnalyzer`
Your class must inherit from `BaseAnalyzer` (found in `analysis/base.py`) matching the structure below.

```python
from typing import Dict, Any
from .base import BaseAnalyzer

class MyAlgorithmAnalyzer(BaseAnalyzer):
    def __init__(self, window_size: int = 100, custom_param: float = 1.0):
        # Call the parent class __init__ to automatically setup self.buffer and self.window_size
        super().__init__(window_size)
        self.custom_param = custom_param

    def analyze(self) -> Dict[str, Any]:
        """
        This method is called automatically every time a new chunk arrives.
        You have direct access to `self.buffer`, which always smoothly contains 
        the most recent points up to length `self.window_size`.
        """
        # Recommended: Wait until the buffer is full before calculating sliding stats
        if len(self.buffer) < self.window_size:
            return {"anomaly": False, "reason": "Not enough data yet"}

        # Perform your algorithm calculations on the list of floats
        latest_value = self.buffer[-1]
        
        # Example logic
        is_anomaly = latest_value > self.custom_param

        return {
            "anomaly": is_anomaly,
            "latest_value": latest_value,
            "status": "processing"
        }
```

### 3. Register the Analyzer in the Manager
Open `analysis/manager.py` and register an instance of your new class inside `AnalysisManager.__init__`. Give it a clear string key (this is the `method` name you'll use in the request parameter).

```python
from .my_algorithm import MyAlgorithmAnalyzer

class AnalysisManager:
    def __init__(self):
        self.analyzers: Dict[str, BaseAnalyzer] = {
            "z_score_anomaly": ThresholdAnalyzer(window_size=100, threshold=3.5),
            "my_new_method": MyAlgorithmAnalyzer(window_size=200, custom_param=5.0) # <--- Added here
        }
```

## Using the WebSocket Endpoints

There are two WebSocket endpoints you can connect to, depending on what your client needs. Both endpoints support an optional `method` query parameter.

*   If no method is provided, **all registered analyzers** will run on each tick and their results will be aggregated.
*   If a method name is provided, **only that specific requested analyzer** will process the data.

### 1. Full Data Stream (Data + Analysis)
Use this if you need to chart the raw signal data alongside the anomaly markers.
`ws://localhost:8000/ws/bed-analysis/{bed_id}?method={registered_method_name}`

**Example Payload:**
```json
{
  "bed_id": "bed_alpha",
  "data_chunk": [-0.56, 1.23, ... ],
  "analysis": {
    "z_score_anomaly": { "anomaly": true, "latest_value": 1.23 }
  }
}
```

### 2. Analysis Only Stream (Lightweight)
Use this if your client only needs to trigger alarms when an anomaly occurs and doesn't need to render the hundreds of data points every second.
`ws://localhost:8000/ws/bed-analysis-only/{bed_id}?method={registered_method_name}`

**Example Payload:**
```json
{
  "bed_id": "bed_alpha",
  "analysis": {
    "z_score_anomaly": { "anomaly": true, "latest_value": 1.23 }
  }
}
```
