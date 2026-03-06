from analysis.threshold import ThresholdAnalyzer
from analysis.manager import AnalysisManager

def test_threshold_analyzer():
    """
    Test the Z-score logic of the ThresholdAnalyzer directly.
    """
    # Create an analyzer with a typical window and 3.0 threshold
    analyzer = ThresholdAnalyzer(window_size=100, threshold=3.0)
    
    # Send a large normal background noise chunk to fill it up
    normal_chunk = [0.1, 0.2, 0.05, 0.15, -0.1] * 20 # 100 items
    res1 = analyzer.process(normal_chunk)
    assert res1["anomaly"] is False
    
    # Send an anomalous spike
    res3 = analyzer.process([0.1, 50.0]) # Massive spike
    assert res3["anomaly"] is True
    assert res3["latest_value"] == 50.0

def test_analysis_manager_routing():
    """
    Test that the AnalysisManager correctly processes standard chunks.
    """
    manager = AnalysisManager()
    
    # Test running all methods
    results = manager.process_chunk([1.0, 2.0, 3.0])
    assert "z_score_anomaly" in results
    
    # Test targeted method processing
    single_results = manager.process_chunk([1.0, 2.0, 3.0], method="z_score_anomaly")
    assert "z_score_anomaly" in single_results
    
    # Targeted method that doesn't exist should return nothing or bypass gracefully
    fake_results = manager.process_chunk([1.0], method="doesntexist")
    assert "doesntexist" not in fake_results
    assert len(fake_results) == 0
