import numpy as np
from scipy.signal import find_peaks

def get_current_abp_vitals(abp_buffer: list[float], fs: float) -> tuple[float, float, float]:
    """
    Real-time funkce pro displej.
    Očekává 'abp_buffer' - surová data pouze za posledních pár vteřin (např. 5s).
    Vrací aktuální Systolu, Diastolu a HR jako JEDNOTLIVÁ ČÍSLA.
    K odfiltrování chyb senzoru používá medián.
    """
    abp_np = np.array(abp_buffer)
    
    # 1. Hledání tepů (vrcholů vlny)
    # distance = min. čas mezi tepy (chrání před šumem)
    # prominence = výška korespondující s reálným tepem
    peaks, _ = find_peaks(abp_np, distance=int(fs * 0.3), prominence=10)
    
    # Ochrana: Pokud senzor vypadl, ukazuje rovnou čáru, nebo je buffer moc krátký
    if len(peaks) < 2:
        return float('nan'), float('nan'), float('nan')

    # 2. SYSTOLA (hodnoty tlaku na vrcholech)
    systolic_values = abp_np[peaks]
    current_sys = float(np.median(systolic_values))

    # 3. HEART RATE (časové rozestupy mezi vrcholy)
    peak_intervals = np.diff(peaks) / fs
    hr_values = 60 / peak_intervals
    current_hr = float(np.median(hr_values))

    # 4. DIASTOLA (hledání lokálních minim mezi každými dvěma tepy)
    diastolic_values = []
    for i in range(len(peaks) - 1):
        segment = abp_np[peaks[i]:peaks[i+1]]
        diastolic_values.append(np.min(segment))
        
    current_dia = float(np.median(diastolic_values))

    # Vracíme 3 čistá čísla připravená pro okamžité zobrazení
    return current_sys, current_dia, current_hr