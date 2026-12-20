# Turbulencias en tierra

Visualización interactiva del **retraso por gestión del tráfico aéreo (ATFM) de llegada** en los aeropuertos europeos entre 2019 y 2025.

Práctica final (Parte II) de la asignatura *Visualización de datos* del Máster Universitario en Ciencia de Datos de la UOC.
Autor: **Carlos Gracia Ruiz**.

**Visualización publicada:** https://carlosgr01.github.io/turbulencias-en-tierra/

## Preguntas que responde

| | Pregunta | Vista |
|---|---|---|
| O1 | ¿Ha superado Europa el retraso previo a la pandemia, y con cuánto tráfico? | Serie mensual, índice 2019 = 100 y gráfico de pendientes por aeropuerto |
| O2 | ¿Qué causas explican el retraso de cada aeropuerto? | Barras al 100 % ordenables, tipologías (k-means) y mapa |
| O3 | ¿El retraso es constante o llega en episodios? | Curva de concentración y calendario diario por aeropuerto |
| O4 | ¿Crece el retraso de forma no lineal con la congestión? | Deciles de tráfico propio, por temporada y tipología |
| O5 | ¿Cómo se desplaza el retraso en verano y a cuántas personas afecta? | Mapa animado por meses y pasajeros-minuto estimados |
| — | ¿Cómo está mi aeropuerto? | Explorador por aeropuerto |

## Estructura

```
index.html            página principal
css/style.css         estilos
js/app.js             gráficos e interacción
lib/                  Plotly.js 2.35.2, D3.js 7.9.0 y Scrollama 3.2.0 (copias locales)
data/                 datos agregados que usa la web (generados por el script)
scripts/prepare_data.py  descarga y preparación de los datos
```

## Ejecutar en local

La página carga los datos con `fetch`, así que hay que servirla con un servidor web (no basta con abrir el fichero):

```bash
python -m http.server 8000
# y abrir http://localhost:8000
```

## Regenerar los datos

```bash
pip install pandas numpy scikit-learn
python scripts/prepare_data.py          # descarga las fuentes en raw/ y genera data/
python scripts/prepare_data.py --offline  # si raw/ ya contiene los ficheros
```

Decisiones de preparación:

- Periodo 2019–2025: 694.923 registros aeropuerto-día, 293 aeropuertos, 44 estados.
- Los 16 códigos de causa se agrupan en cuatro familias: meteorología (W, D), capacidad del aeropuerto (G, M, R, V), control aéreo (C, S) y disrupciones y otros (resto).
- Los días sin datos de retraso se tratan como cero minutos al sumar (hipótesis de «día sin regulación»).
- Los ratios se calculan siempre como cociente de sumas (minutos ÷ llegadas), nunca como media de ratios.
- Los ratios por aeropuerto solo se muestran para aeropuertos con al menos 10 llegadas diarias de media.
- Tipologías: k-means (k = 4) sobre el peso de cada familia de causas y el peso del verano (2023–2025), en aeropuertos con más de 20.000 minutos de retraso.
- Pasajeros-minuto (estimación): minutos de retraso × (pasajeros a bordo ÷ movimientos), con Eurostat *avia_paoa*; solo aeropuertos cubiertos por Eurostat.
- Los ficheros de EUROCONTROL mezclan líneas en UTF-8 y Latin-1; se decodifican línea a línea.
- Dos códigos sin coordenadas en OurAirports (EDDT, Berlín-Tegel, cerrado en 2020; LESJ, Palma-Son San Juan) no aparecen en los mapas.

## Fuentes

- EUROCONTROL, Aviation Intelligence Portal: *Airport arrival ATFM delays* y *Airport traffic*. https://ansperformance.eu/
- OurAirports, *airports.csv* (dominio público). https://ourairports.com/data/
- Eurostat, *avia_paoa* (pasajeros por aeropuerto). https://ec.europa.eu/eurostat/
- Eurostat GISCO, límites de países (escala 1:20M). https://gisco-services.ec.europa.eu/

## Licencia

Código bajo licencia MIT (ver `LICENSE`). Los datos pertenecen a sus respectivas fuentes.
