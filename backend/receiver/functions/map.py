import numpy as np

def calculate_10s_map(abp_raw_data: list[float], frequency: float) -> list[float]:
    """
    Vypočítá střední arteriální tlak (MAP) v 10vteřinových blocích.
    Tato data jsou základním kamenem pro synchronizaci s PRx a CPPopt.

    Args:
        abp_raw_data: Surová časová řada ABP (např. 100 Hz).
        frequency: Vzorkovací frekvence v Hz.

    Returns:
        Seznam hodnot MAP (1 hodnota na každých 10 sekund).
    """
    if frequency <= 0:
        raise ValueError("Frekvence musí být kladné číslo.")

    # Převod na numpy pro bleskové výpočty
    abp_np = np.array(abp_raw_data)
    
    # Kolik vzorků tvoří 10 sekund? (např. 100 Hz * 10 = 1000 vzorků)
    samples_per_10s = int(10 * frequency)
    
    # Zjistíme, kolik celých 10s bloků máme
    num_full_blocks = len(abp_np) // samples_per_10s
    
    if num_full_blocks == 0:
        return [] # Málo dat i na jeden blok

    # 1. Odřízneme přebývající konec (vteřiny navíc, co nedají celých 10s)
    truncated_data = abp_np[:num_full_blocks * samples_per_10s]
    
    # 2. Reshape: Přerovnáme data do "tabulky" (matice)
    # Každý řádek reprezentuje jeden 10vteřinový úsek
    reshaped_data = truncated_data.reshape(-1, samples_per_10s)
    
    # 3. Průměrování: Spočítáme aritmetický průměr pro každý řádek (sekvenci)
    # Matematicky: MAP = (1/n) * Σ P_i
    map_10s_trends = np.mean(reshaped_data, axis=1)
    
    return map_10s_trends.tolist()

if __name__ == "__main__":
    # --- TESTOVÁNÍ NA SYNTETICKÝCH DATECH ---
    fs = 100  # 100 Hz
    duration_sec = 65  # 65 sekund dat
    
    time = np.arange(0, duration_sec, 1/fs)
    # Simulujeme ABP kolísající kolem 80 mmHg se šumem
    raw_abp = 80 + 15 * np.sin(2 * np.pi * 0.05 * time) + np.random.normal(0, 3, len(time))
    
    map_results = calculate_10s_map(raw_abp.tolist(), fs)
    
    print(f"Vstup: {len(raw_abp)} vzorků ({duration_sec} s)")
    print(f"Výstup: {len(map_results)} hodnot (mělo by být 6, protože 5s na konci se zahodí)")
    print("-" * 30)
    for i, val in enumerate(map_results):
        print(f"Čas {i*10:2}-{i*10+10:2}s: MAP = {val:.2f} mmHg")