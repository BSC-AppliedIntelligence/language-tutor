# Prototipo de voz: guía de configuración

[Català](SETUP.md) · **Español**

Estos pasos reproducen el entorno de tutoría por voz (`language_tutor_voice.html`) en un ordenador
nuevo. Es el prototipo anterior a la versión actual de solo texto (`app/`), y se ejecuta
completamente en local. El archivo `language_tutor_voice.html` no está en el repositorio porque
contenía claves de API escritas en el código; pedid una copia sin claves si lo necesitáis.

## 1. Requisitos

- **Sistema:** macOS o Linux con acceso al micrófono.
- **Docker Desktop** (o Docker Engine) con permiso para exponer los puertos `8000` y `9000`, y un
  puerto web libre para el proxy local. El proxy usa el `3010` por defecto y, si está ocupado,
  prueba automáticamente los siguientes.
- **Node.js 18 o posterior** para el proxy local.
- Opcional pero recomendable: **soporte de GPU** para acelerar Whisper (en Linux, controladores de
  NVIDIA y `nvidia-container-toolkit`).

## 2. Obtener el código

```bash
git clone https://gitlab.bsc.es/applied-intelligence/internal-rd-projects/language-tutor.git "Language Tutor"
cd "Language Tutor"
git clone https://github.com/langtech-bsc/minimal-tts-api
```

## 3. Construir y ejecutar Matxa TTS (puerto 8000)

```bash
cd minimal-tts-api
docker build -t matxa-tts-api .
docker run -d --name matxa-tts -p 8000:8000 matxa-tts-api
cd ..
```

Comprobación:

```bash
curl -X POST http://localhost:8000/api/tts \
  -H "Content-Type: application/json" \
  -d '{"text":"Bon dia","voice":"quim","accent":"balear","type":"text"}' \
  --output sample.wav
```

Reproduce `sample.wav` para confirmar que hay audio.

## 4. Ejecutar el servicio Whisper ASR (puerto 9000)

```bash
docker pull onerahmet/openai-whisper-asr-webservice:latest
docker run -d --name whisper-asr -p 9000:9000 \
  -e ASR_MODEL=small \
  onerahmet/openai-whisper-asr-webservice:latest
```

Notas:

- Elige `ASR_MODEL=tiny|base|small|medium|large-v3` según el equilibrio entre precisión y latencia.
- Añade `--gpus all` si tienes CUDA y quieres decodificar con GPU.

## 5. Iniciar el proxy local (puerto 3010 por defecto)

La interfaz envía todas las peticiones a través de `proxy_server.js` para evitar las restricciones
CORS del navegador.

```bash
node proxy_server.js
```

Deja este terminal abierto; el proxy registra ahí las peticiones. Este proxy es solo para uso
local: reenvía peticiones a cualquier URL y no debe desplegarse en un servidor compartido.

## 6. Servir la interfaz desde localhost

`navigator.mediaDevices.getUserMedia` solo funciona desde orígenes seguros, así que hay que servir
los archivos en lugar de abrirlos con doble clic.

```bash
npx serve -l 4173 .
# o bien: python3 -m http.server 4173
```

Después abre `http://localhost:4173/language_tutor_voice.html`.

## 7. Configurar la aplicación

1. Elige un endpoint (propio, Hugging Face o Gepeto) y el modelo.
2. Elige el idioma y la situación.
3. En **Voice Provider**, selecciona:
   - **OpenAI:** introduce tu clave de API cuando se te pida. Las llamadas a Whisper y TTS pasan por
     el proxy hacia OpenAI.
   - **Local:** usa el servicio Whisper de Docker para el reconocimiento de voz y la síntesis del
     navegador para la reproducción.
   - **Matxa:** usa Whisper de Docker para el reconocimiento y el contenedor Matxa TTS para la
     síntesis (elige una voz y un acento).
4. Haz clic en **Start Scenario** para empezar. Las respuestas de audio se reproducen con el
   proveedor seleccionado.

## 8. Comprobaciones

- `docker ps` debe mostrar `matxa-tts` en `0.0.0.0:8000->8000` y `whisper-asr` en
  `0.0.0.0:9000->9000`.
- El terminal del proxy debe registrar cada llamada a `/proxy/chat/completions`,
  `/proxy/audio/transcriptions` y `/proxy/matxa-tts`.
- Si la transcripción falla, comprueba que se envía el código de idioma correcto desde el selector
  `languageSelect` y que el contenedor Whisper responde en `http://localhost:9000/asr`.

Con los tres servicios en marcha (Matxa TTS, Whisper ASR y el proxy de Node), la página
`language_tutor_voice.html` permite practicar de voz a voz con poca latencia, todo desde el
ordenador local.
