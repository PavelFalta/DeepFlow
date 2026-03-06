import numpy as np

def calculate_cppopt(cpp_data: list[float], prx_data: list[float], bin_size: float = 5.0) -> float:
    """
    Vypočítá optimální cerebrální perfuzní tlak (CPPopt) z historických dat.
    Rozdělí CPP do přihrádek (např. po 5 mmHg), spočítá průměrné PRx pro každou
    přihrádku a najde přihrádku s nejnižším PRx.
    
    Args:
        cpp_data: Seznam hodnot CPP (časově zarovnaný s PRx).
        prx_data: Seznam hodnot PRx.
        bin_size: Šířka přihrádky v mmHg (standardně 5 mmHg).
        
    Returns:
        Hodnota CPPopt (střed vítězné přihrádky).
    """

    if len(cpp_data) > len(prx_data):
        diff = len(cpp_data) - len(prx_data)
        cpp_data = cpp_data[diff:]
    
    if len(cpp_data) != len(prx_data):
        raise ValueError("CPP a PRx data musí mít stejný počet hodnot!")

    cpp_np = np.array(cpp_data)
    prx_np = np.array(prx_data)

    # 1. Očištění dat: Vaše první funkce na PRx může vyhodit 'NaN' (Not a Number), 
    # když nemá dost dat na začátku okna. Musíme je odfiltrovat.
    valid_mask = ~np.isnan(cpp_np) & ~np.isnan(prx_np)
    cpp_valid = cpp_np[valid_mask]
    prx_valid = prx_np[valid_mask]

    if len(cpp_valid) == 0:
        return np.nan # Pokud nemáme žádná platná data, vracíme NaN

    # 2. Vytvoření hranic přihrádek (např. od 50 do 100 po 5 mmHg)
    min_val = np.floor(np.min(cpp_valid) / bin_size) * bin_size
    max_val = np.ceil(np.max(cpp_valid) / bin_size) * bin_size
    bins = np.arange(min_val, max_val + bin_size, bin_size)
    
    # 3. Rozřazení hodnot CPP do správných přihrádek (indexování)
    bin_indices = np.digitize(cpp_valid, bins)
    
    # 4. Výpočet průměrného PRx v každé přihrádce
    mean_prx_per_bin = {}
    
    for i in range(1, len(bins)):
        # Získáme všechna PRx, která patří do aktuální přihrádky i
        prx_in_bin = prx_valid[bin_indices == i]
        
        if len(prx_in_bin) > 0: # Ignorujeme prázdné přihrádky
            mean_prx_per_bin[i] = np.mean(prx_in_bin)

    if not mean_prx_per_bin:
        return np.nan

    # 5. Hledání "Důlku" - přihrádky s absolutně nejmenším PRx
    best_bin_index = min(mean_prx_per_bin, key=mean_prx_per_bin.get)
    
    # 6. CPPopt je střed této vítězné přihrádky 
    # (Např. pokud vyhrála přihrádka 70-75, výsledek je 72.5)
    cppopt_value = bins[best_bin_index - 1] + (bin_size / 2.0)
    
    return float(cppopt_value)

if __name__ == "__main__":
    # --- TESTOVÁNÍ FUNKCE CPPOPT ---
    
    # Vytvoříme umělou historii pacienta (např. 1000 hodnot za několik hodin)
    počet_vzorků = 1000
    
    # Nasimulujeme CPP pacienta, které lítalo nahoru a dolů (od 50 do 100)
    test_cpp = np.random.uniform(50, 100, počet_vzorků)
    
    # Vytvoříme umělou U-křivku pro PRx. 
    # Nastavíme "tajnou" ideální hodnotu pacienta na 72.5 mmHg.
    idealni_cpp = 72.5
    
    # Rovnice pro U-křivku (parabola): Čím dál je CPP od 72.5, tím vyšší a horší je PRx
    test_prx = 0.002 * (test_cpp - idealni_cpp)**2 - 0.2 
    
    # Přidáme šum, aby to nebylo matematicky úplně dokonalé
    test_prx += np.random.normal(0, 0.1, počet_vzorků)
    
    # Převedeme numpy pole zpět na běžné Python seznamy pro naši funkci
    cpp_list = test_cpp.tolist()
    prx_list = test_prx.tolist()
    
    # ZAVOLÁME NAŠI FUNKCI
    vypocitane_cppopt = calculate_cppopt(cpp_list, prx_list, bin_size=5.0)
    
    # Výsledek
    print(f"Byl nasimulován pacient s ideálním tlakem (U-křivkou) s minimem na: {idealni_cpp} mmHg")
    print(f"Naše funkce vzala data, roztřídila je a vypočítala CPPopt: {vypocitane_cppopt:.1f} mmHg")
    
    if abs(vypocitane_cppopt - idealni_cpp) <= 2.5:
        print("-> ÚSPĚCH! Funkce úspěšně našla správnou přihrádku.")
    else:
        print("-> NĚCO JE ŠPATNĚ.")