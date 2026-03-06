import numpy as np
from scipy.stats import pearsonr

def calculate_prx(abp_data: list[float], icp_data: list[float], frequency: float) -> list[float]:
    """
    Calculates the Pressure Reactivity Index (PRx) coefficient over time.

    PRx is computed by calculating the Pearson correlation coefficient between
    10-second averaged samples of arterial blood pressure (ABP) and intracranial
    pressure (ICP) over a 5-minute (30-sample) sliding window.

    Args:
        abp_data: A list of continuous time-series data for arterial blood pressure (ABP).
        icp_data: A list of continuous time-series data for intracranial pressure (ICP).
        frequency: The sampling frequency of the data in Hz (samples per second).

    Returns:
        A list of PRx values computed over time.
    """
    if len(abp_data) != len(icp_data):
        raise ValueError("ABP and ICP data must have the same length.")
    if frequency <= 0:
        raise ValueError("Frequency must be a positive value.")

    # Convert to numpy arrays for efficient processing
    abp_np = np.array(abp_data)
    icp_np = np.array(icp_data)

    # Calculate samples per 10-second interval
    samples_per_10s_interval = int(10 * frequency)
    if samples_per_10s_interval == 0:
        raise ValueError("Frequency is too low; cannot form 10-second intervals.")

    # Calculate 10-second averages for ABP and ICP
    # We need to reshape the array to average over non-overlapping 10-second blocks.
    # First, truncate data so it's a multiple of samples_per_10s_interval
    num_full_intervals = min(len(abp_np), len(icp_np)) // samples_per_10s_interval
    truncated_abp = abp_np[:num_full_intervals * samples_per_10s_interval]
    truncated_icp = icp_np[:num_full_intervals * samples_per_10s_interval]

    mean_abp_10s = np.mean(truncated_abp.reshape(-1, samples_per_10s_interval), axis=1)
    mean_icp_10s = np.mean(truncated_icp.reshape(-1, samples_per_10s_interval), axis=1)

    # Define the moving window size for correlation calculation
    # A 5-minute window with 10-second averaged samples means 30 samples (5 * 60 / 10 = 30)
    correlation_window_size = 30

    if len(mean_abp_10s) < correlation_window_size:
        return [] # Not enough data for even one correlation window

    prx_values = []
    # Iterate through the 10-second averaged data with a sliding window
    for i in range(len(mean_abp_10s) - correlation_window_size + 1):
        window_abp = mean_abp_10s[i : i + correlation_window_size]
        window_icp = mean_icp_10s[i : i + correlation_window_size]

        # Calculate Pearson correlation coefficient
        # pearsonr returns (correlation_coefficient, p_value)
        # We are interested in the correlation_coefficient
        if np.std(window_abp) > 0 and np.std(window_icp) > 0: # Ensure there is variance to calculate correlation
            correlation, _ = pearsonr(window_abp, window_icp)
            prx_values.append(correlation)
        else:
            prx_values.append(np.nan) # Append NaN if correlation cannot be calculated

    return prx_values

if __name__ == "__main__":
    # Example Usage:
    # Assume a sampling frequency of 100 Hz
    sampling_frequency = 100

    # Generate some synthetic data for ABP and ICP
    # Let's make ICP somewhat correlated with ABP for demonstration
    time_points = np.arange(0, 600, 1/sampling_frequency) # 10 minutes of data
    
    # Simulate ABP (e.g., a sine wave with some noise)
    abp_amplitude = 20
    abp_mean = 80
    abp_noise = np.random.normal(0, 2, len(time_points))
    abp_synthetic = abp_mean + abp_amplitude * np.sin(2 * np.pi * 0.05 * time_points) + abp_noise

    # Simulate ICP (e.g., following ABP with some delay/smoothing and noise)
    icp_amplitude = 5
    icp_mean = 10
    icp_noise = np.random.normal(0, 1, len(time_points))
    # Let's make ICP vaguely correlated to ABP, maybe with a slight shift
    icp_synthetic = icp_mean + 0.2 * (abp_synthetic - abp_mean) + icp_noise
    
    # Convert numpy arrays to lists for function input
    abp_list = abp_synthetic.tolist()
    icp_list = icp_synthetic.tolist()

    print(f"Generated {len(abp_list)} ABP samples and {len(icp_list)} ICP samples at {sampling_frequency} Hz.")

    # Calculate PRx
    prx_results = calculate_prx(abp_list, icp_list, sampling_frequency)

    print(f"Calculated {len(prx_results)} PRx values.")
    if prx_results:
        print(f"First 5 PRx values: {prx_results[:5]}")
        print(f"Last 5 PRx values: {prx_results[-5:]}")
        print(f"Mean PRx: {np.nanmean(prx_results):.3f}")
        print(f"Min PRx: {np.nanmin(prx_results):.3f}")
        print(f"Max PRx: {np.nanmax(prx_results):.3f}")
    else:
        print("No PRx values could be calculated, likely due to insufficient data.")

    # Example with insufficient data
    print("\n--- Testing with insufficient data ---")
    abp_short = [float(i) for i in range(1000)] # Less than 5 minutes at 100Hz
    icp_short = [float(i) for i in range(1000)]
    prx_short_results = calculate_prx(abp_short, icp_short, sampling_frequency)
    print(f"Calculated {len(prx_short_results)} PRx values for short data.")

    # Example with no variance in a window
    print("\n--- Testing with no variance in a window ---")
    abp_constant_window = [70.0] * 3000 + list(abp_synthetic) # 30 seconds of constant data
    icp_constant_window = [10.0] * 3000 + list(icp_synthetic)
    # Ensure lengths match for the actual data part too
    min_len = min(len(abp_constant_window), len(icp_constant_window))
    prx_constant_results = calculate_prx(abp_constant_window[:min_len], icp_constant_window[:min_len], sampling_frequency)
    print(f"Calculated {len(prx_constant_results)} PRx values for constant data example.")
    if prx_constant_results:
        print(f"First 5 PRx values (should include NaN if constant data is in first window): {prx_constant_results[:5]}")
    
