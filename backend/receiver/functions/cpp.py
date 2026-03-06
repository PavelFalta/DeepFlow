import numpy as np

def calculate_10s_cpp(map_10s_data: list[float], icp_raw_data: list[float], frequency: float) -> list[float]:
    """
    Vypočítá CPP v 10vteřinových blocích.
    
    Args:
        map_10s_data: Seznam už vypočítaných hodnot MAP (1 hodnota / 10s).
        icp_raw_data: Surová data ICP (např. 100 Hz).
        frequency: Vzorkovací frekvence surových ICP dat.
        
    Returns:
        Seznam hodnot CPP (1 hodnota na každých 10 sekund).
    """
    # 1. Nejdřív musíme ze surového ICP udělat 10s průměry (Mean ICP)
    icp_np = np.array(icp_raw_data)
    samples_per_10s = int(10 * frequency)
    num_blocks_icp = len(icp_np) // samples_per_10s
    
    if num_blocks_icp == 0:
        return []

    # Průměrování ICP pomocí reshape (stejná logika jako u MAP)
    truncated_icp = icp_np[:num_blocks_icp * samples_per_10s]
    mean_icp_10s = np.mean(truncated_icp.reshape(-1, samples_per_10s), axis=1)

    # 2. Teď máme MAP (v parametru) a Mean ICP (vypočítané). 
    # Musíme zajistit, aby seznamy byly stejně dlouhé (pro případ, že jeden signál skončil dřív)
    map_np = np.array(map_10s_data)
    min_length = min(len(map_np), len(mean_icp_10s))
    
    # 3. Samotná rovnice: CPP = MAP - Mean ICP
    # Bereme jen odpovídající kusy obou seznamů
    cpp_10s = map_np[:min_length] - mean_icp_10s[:min_length]
    
    return cpp_10s.tolist()

if __name__ == "__main__":
    # --- TESTOVACÍ DATA ---
    fs = 100
    # Máme už hotový MAP (např. 3 hodnoty = 30 sekund)
    test_map_10s = [85.5, 90.2, 88.0]
    
    # A máme surové ICP (30 sekund při 100 Hz = 3000 vzorků)
    raw_icp = [15.0] * (30 * fs) 
    
    # Spočítáme CPP
    cpp_results = calculate_10s_cpp(test_map_10s, raw_icp, fs)
    
    print(f"Vstupní MAP (10s): {test_map_10s}")
    print(f"Výstupní CPP (10s): {cpp_results}")
    
    for i, val in enumerate(cpp_results):
        print(f"Čas {i*10}-{i*10+10}s: CPP = {val:.1f} mmHg")