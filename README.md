# DeepFlow

- software pro sber, detekci anomalii a imputaci signalu pomoci deep learningu
- focus na neurokriticke signaly

- pocitani PRx, CPP, CPPopt atd z realtime signalu i z historickeho (ukazatele)

# architektura
## frontend
- nabizi dve okenka pro kazdy signal
- muzete si bud zvolit streamovani ze backendu 1 nebo upload historickych dat ve formatu .hdf5
- muzete si zazadat o export v PDF
- bude ukazovat ukazatele v realtimu
### uvodni stranka wireframe
<img width="1064" height="663" alt="image" src="https://github.com/user-attachments/assets/cc0d83a1-a074-413b-ac4f-7719a1927406" />
### realtime wireframe
<img width="1075" height="705" alt="image" src="https://github.com/user-attachments/assets/7d7d7a16-56fc-405d-8a6b-c518b5c8c57f" />

### knihovny a pomucky
- na grafy: https://www.scichart.com/demo/javascript/javascript-vital-signs-ecg-medical-chart-example
## backend cislo 1: sberac signalu
- v realu by sedel v nemocnici u luzek a sbiral signaly
### endpointy 
- /list-beds ktere vrati luzka
- /pick-bed udela websocket ktery bude posilat signal ze zvoleneho luzka. jeste se dohodneme jakou frekvenci (ruzne signaly maji ruzne sampling frekvence, idk jak to resit ted)
- pro nas tam bude jenom "virtualni luzko", ktere bude streamovat dane .hdf5 data
- tipuju ze payload bude neco jako:
  ```
  data: {
  'ICP':[11],
  'ABP':[120],
  ...
  }
  ```

## backend cislo 2:
- pripoji se na backend cislo 1 a bude poslouchat signaly
- az se naplni buffer na 10s, muze prohnat modelama
- na frontend bude posilat s danou frekvenci napr 100hz nebo 50hz
- bude vzdy ale posilat s 10s opozdenim!! to je kvuli tomu ze modely budou potrebovat 10s okna
### model 1:
- hleda anomalie v 10s signalech, generuje masku kde presne jsou
- podle masky se casti signalu vynuluji / nahradi konstantou
### model 2:
- je naucen aby doplnil vynulovany/nahrazeny signal
### pocitani ukazatelu
- z cisteneho signalu se budou pocitat na backendu ukazatele
---
- cisteny signal se posila na frontend s ukazateli

---

Správce repozitáře: Pavel Falta · [pavelfalta.cz](https://pavelfalta.cz)
