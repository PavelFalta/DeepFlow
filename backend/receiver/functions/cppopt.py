import numpy as np
import matplotlib.pyplot as plt

def calculate_cppopt_with_curve(cpp_data: list[float], prx_data: list[float], bin_size: float = 5.0):
    """
    Vypočítá CPPopt a vrátí i data pro vykreslení U-křivky.
    """
    cpp_np = np.array(cpp_data)
    prx_np = np.array(prx_data)

    # Očištění od NaN
    valid_mask = ~np.isnan(cpp_np) & ~np.isnan(prx_np)
    cpp_valid = cpp_np[valid_mask]
    prx_valid = prx_np[valid_mask]

    if len(cpp_valid) == 0:
        return np.nan, [], []

    # Definice přihrádek (bins)
    min_val = np.floor(np.min(cpp_valid) / bin_size) * bin_size
    max_val = np.ceil(np.max(cpp_valid) / bin_size) * bin_size
    bins = np.arange(min_val, max_val + bin_size, bin_size)
    
    bin_indices = np.digitize(cpp_valid, bins)
    
    curve_x = [] # Středy přihrádek
    curve_y = [] # Průměrná PRx
    
    for i in range(1, len(bins)):
        prx_in_bin = prx_valid[bin_indices == i]
        if len(prx_in_bin) > 0:
            bin_center = bins[i-1] + (bin_size / 2.0)
            curve_x.append(float(bin_center))
            curve_y.append(float(np.mean(prx_in_bin)))

    if not curve_y:
        return np.nan, [], []

    # Najdeme minimum (CPPopt)
    min_idx = np.argmin(curve_y)
    cppopt_value = curve_x[min_idx]
    
    return float(cppopt_value), curve_x, curve_y

# --- TEST A VYKRESLENÍ ---
if __name__ == "__main__":
    # 1. Nasimulujeme data (4 hodiny historie = 1440 desetivteřinových vzorků)
    pocet_bodu = 1440 
    
    # CPP, které se náhodně pohybuje mezi 40 a 110 mmHg
    test_cpp = np.random.uniform(40, 110, pocet_bodu)
    
    # Vytvoříme umělou U-křivku s minimem v 75 mmHg
    ideal = 75.0
    test_prx = 0.0005 * (test_cpp - ideal)**2 - 0.1 + np.random.normal(0, 0.1, pocet_bodu)

    # 2. Výpočet
    opt, x_points, y_points = calculate_cppopt_with_curve(test_cpp, test_prx)

    # 3. Vykreslení pomocí Matplotlib
    plt.figure(figsize=(10, 6))
    
    # Vykreslíme surové body (rozptyl) - to jsou ty tisíce teček v pozadí
    plt.scatter(test_cpp, test_prx, alpha=0.1, color='gray', label='Surová data (PRx vs CPP)')
    
    # Vykreslíme tu "U-křivku" (zprůměrované přihrádky)
    plt.plot(x_points, y_points, 'ro-', linewidth=2, label='Vypočítaná U-křivka')
    
    # Zvýrazníme CPPopt (to nejnižší místo)
    plt.axvline(x=opt, color='green', linestyle='--', label=f'CPPopt = {opt:.1f} mmHg')
    plt.plot(opt, min(y_points), 'g*', markersize=15)

    plt.title('Identifikace optimálního CPP (CPPopt)')
    plt.xlabel('CPP (mmHg)')
    plt.ylabel('PRx (Korelace)')
    plt.legend()
    plt.grid(True, alpha=0.3)
    
    print(f"Výpočet hotov. Nalezené CPPopt: {opt:.1f} mmHg")
    plt.show()