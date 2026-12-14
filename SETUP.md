# Prototip de veu: guia de configuració

**Català** · [Español](SETUP.es.md)

Aquests passos reprodueixen l'entorn de tutoria per veu (`language_tutor_voice.html`) en un
ordinador nou. És el prototip anterior a la versió actual de només text (`app/`), i s'executa
completament en local. El fitxer `language_tutor_voice.html` no és al repositori perquè contenia
claus d'API escrites al codi; demaneu-ne una còpia sense claus si el necessiteu.

## 1. Requisits

- **Sistema:** macOS o Linux amb accés al micròfon.
- **Docker Desktop** (o Docker Engine) amb permís per exposar els ports `8000` i `9000`, i un port
  web lliure per al proxy local. El proxy fa servir el `3010` per defecte i, si està ocupat, prova
  automàticament els següents.
- **Node.js 18 o posterior** per al proxy local.
- Opcional però recomanable: **suport de GPU** per accelerar Whisper (a Linux, controladors
  d'NVIDIA i `nvidia-container-toolkit`).

## 2. Obtenir el codi

```bash
git clone https://gitlab.bsc.es/applied-intelligence/internal-rd-projects/language-tutor.git "Language Tutor"
cd "Language Tutor"
git clone https://github.com/langtech-bsc/minimal-tts-api
```

## 3. Construir i executar Matxa TTS (port 8000)

```bash
cd minimal-tts-api
docker build -t matxa-tts-api .
docker run -d --name matxa-tts -p 8000:8000 matxa-tts-api
cd ..
```

Comprovació:

```bash
curl -X POST http://localhost:8000/api/tts \
  -H "Content-Type: application/json" \
  -d '{"text":"Bon dia","voice":"quim","accent":"balear","type":"text"}' \
  --output sample.wav
```

Reprodueix `sample.wav` per confirmar que hi ha àudio.

## 4. Executar el servei Whisper ASR (port 9000)

```bash
docker pull onerahmet/openai-whisper-asr-webservice:latest
docker run -d --name whisper-asr -p 9000:9000 \
  -e ASR_MODEL=small \
  onerahmet/openai-whisper-asr-webservice:latest
```

Notes:

- Tria `ASR_MODEL=tiny|base|small|medium|large-v3` segons el compromís entre precisió i latència.
- Afegeix `--gpus all` si tens CUDA i vols descodificar amb GPU.

## 5. Iniciar el proxy local (port 3010 per defecte)

La interfície envia totes les peticions a través de `proxy_server.js` per evitar les restriccions
CORS del navegador.

```bash
node proxy_server.js
```

Deixa aquest terminal obert; el proxy hi registra les peticions. Aquest proxy és només per a ús
local: reenvia peticions a qualsevol URL i no s'ha de desplegar en un servidor compartit.

## 6. Servir la interfície des de localhost

`navigator.mediaDevices.getUserMedia` només funciona des d'orígens segurs, així que cal servir els
fitxers en lloc d'obrir-los amb doble clic.

```bash
npx serve -l 4173 .
# o bé: python3 -m http.server 4173
```

Després obre `http://localhost:4173/language_tutor_voice.html`.

## 7. Configurar l'aplicació

1. Tria un endpoint (propi, Hugging Face o Gepeto) i el model.
2. Tria la llengua i la situació.
3. A **Voice Provider**, selecciona:
   - **OpenAI:** introdueix la teva clau d'API quan se't demani. Les crides a Whisper i TTS passen
     pel proxy cap a OpenAI.
   - **Local:** fa servir el servei Whisper de Docker per al reconeixement de veu i la síntesi del
     navegador per a la reproducció.
   - **Matxa:** fa servir Whisper de Docker per al reconeixement i el contenidor Matxa TTS per a la
     síntesi (tria una veu i un accent).
4. Fes clic a **Start Scenario** per començar. Les respostes d'àudio es reprodueixen amb el
   proveïdor seleccionat.

## 8. Comprovacions

- `docker ps` ha de mostrar `matxa-tts` a `0.0.0.0:8000->8000` i `whisper-asr` a
  `0.0.0.0:9000->9000`.
- El terminal del proxy ha de registrar cada crida a `/proxy/chat/completions`,
  `/proxy/audio/transcriptions` i `/proxy/matxa-tts`.
- Si la transcripció falla, comprova que s'envia el codi de llengua correcte des del selector
  `languageSelect` i que el contenidor Whisper respon a `http://localhost:9000/asr`.

Amb els tres serveis en marxa (Matxa TTS, Whisper ASR i el proxy de Node), la pàgina
`language_tutor_voice.html` permet practicar de veu a veu amb poca latència, tot des de l'ordinador
local.
