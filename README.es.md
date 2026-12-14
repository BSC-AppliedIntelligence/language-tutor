# Language Tutor: una demostración de role-play con ALIA 40B

[Català](README.md) · **Español**

Language Tutor es una aplicación web que permite practicar conversaciones cotidianas en
**catalán, castellano o inglés** con un personaje nativo interpretado por **ALIA 40B**. Al mismo
tiempo, una segunda instancia del mismo modelo hace de **profesor de idiomas**: revisa cada mensaje
del estudiante y, cuando se le pide, elabora un informe puntuado de toda la conversación.

El objetivo es mostrar, en un formato que cualquiera puede probar en un minuto, lo que ALIA 40B
puede hacer con las lenguas del Estado: mantener un diálogo natural y dentro del personaje,
cambiar de registro para explicar gramática y dar retroalimentación en la lengua que se está
aprendiendo.

En línea (red del BSC o VPN): **https://tutor.v.langtech.es**

## Sobre ALIA

[ALIA](https://bsc.es/news/bsc-news/alia-europes-first-public-open-and-multilingual-ai-infrastructure)
es la infraestructura pública, abierta y multilingüe de inteligencia artificial del Estado,
presentada en enero de 2025 como la primera de su tipo en Europa. La impulsa y lidera la Secretaría
de Estado de Digitalización e Inteligencia Artificial (SEDIA) y la coordina el Barcelona
Supercomputing Center (BSC-CNS). El proyecto tiene financiación íntegramente pública y busca
reforzar el castellano y las lenguas cooficiales (catalán y valenciano, euskera y gallego) en la
IA, favorecer la soberanía tecnológica y acercar la tecnología lingüística a todo el mundo. Parte
del Plan de Tecnologías del Lenguaje de 2019 y de los proyectos AINA (Generalitat de Catalunya) e
ILENIA.

[ALIA-40b](https://huggingface.co/BSC-LT/ALIA-40b) es el modelo fundacional principal del proyecto:

- unos 40.000 millones de parámetros; es un transformer solo decodificador entrenado desde cero en
  el superordenador MareNostrum 5;
- entrenado con un corpus curado de varios billones de tokens que abarca 35 lenguas europeas y
  código, con el castellano, el catalán, el gallego y el euskera sobrerrepresentados de forma
  deliberada;
- publicado abiertamente con licencia Apache 2.0, junto con variantes ajustadas para
  instrucciones y para tareas concretas.

Este tutor utiliza **[ALIA-40b-fc-2607](https://huggingface.co/BSC-LT/ALIA-40b-fc-2607)**, un
checkpoint ajustado a partir del modelo base con contexto ampliado, servido desde un Inference
Endpoint de Hugging Face.

## Qué hace la aplicación

1. **Elige un idioma y una situación.** Cinco situaciones cotidianas, cada una escrita para la
   cultura local del idioma elegido:

   | Situación | Catalán | Castellano | Inglés |
   |---|---|---|---|
   | Panadería | Maria, una panadería de Barcelona | José, una panadería de Madrid | James, una panadería de Londres |
   | Médico | Dra. Puig | Dr. García | Dr. Smith |
   | Billete de tren | Pere, ventanilla de Rodalies | Pedro, ventanilla de Renfe | Peter, taquilla |
   | Restaurante | Jordi, la Barceloneta | Javier, Madrid | Tom, un pub de Londres |
   | Hotel | Anna, Barcelona | Ana, Madrid | Emma, Londres |

2. **Habla con el personaje.** ALIA interpreta el papel con respuestas cortas y naturales (de 2 a 3
   frases), se mantiene en el idioma elegido y pide aclaraciones cuando no entiende algo. Las
   respuestas aparecen a medida que se generan.
3. **Recibe correcciones al momento.** Después de cada mensaje, el profesor revisa la ortografía
   (tildes incluidas), la gramática y el orden de las palabras. Bajo el mensaje aparece una
   etiqueta de *Corrección* o *Correcto*, y la nota completa se muestra en la pestaña
   **Correcciones**.
4. **Pide un informe.** A partir de dos intercambios, **Evaluar la conversación** genera
   puntuaciones sobre 10 de gramática, vocabulario y fluidez, con apartados de gramática,
   vocabulario, fluidez, consejos de pronunciación, expresiones útiles y siguientes pasos.

Toda la interfaz (etiquetas, indicaciones y retroalimentación del profesor) sigue el idioma
elegido.

## Cómo funciona

```
Navegador ──HTTPS──▶ Traefik (VM01, *.v.langtech.es)
                       │
                       ▼
               server.js (Node, sin dependencias)
               ├── sirve public/index.html
               └── POST /api/chat ──token Bearer──▶ Inference Endpoint de HF
                                                      (ALIA-40b-fc-2607, vLLM)
```

- **`app/public/index.html`** contiene toda la interfaz en un solo archivo, sin compilación ni
  recursos externos. Incluye las instrucciones de las situaciones, las del profesor y los tres
  idiomas de la interfaz.
- **`app/server.js`** sirve la página y reenvía las peticiones de chat al endpoint. El navegador
  nunca ve el token de Hugging Face. El servidor solo habla con el endpoint y el modelo
  configurados, valida la lista de mensajes, limita la longitud de las respuestas (1.024 tokens),
  limita las peticiones por IP (40 por minuto) y solo sirve archivos de `public/`.
- Cada mensaje del estudiante genera dos llamadas al modelo en paralelo: la respuesta del
  personaje (en streaming) y la nota del profesor. Al profesor se le pide que empiece con `OK` o
  `FIX`, y al informe que termine con una línea `SCORES grammar=… vocabulary=… fluency=…`, que la
  interfaz convierte en etiquetas y tarjetas de puntuación.
- El servidor no guarda nada. Cada conversación vive en la pestaña del navegador hasta que se
  reinicia o se cierra.

## Ejecución en local

Se necesita Node.js 18 o posterior y un token de Hugging Face que pueda llamar al endpoint.

```bash
cd app
LANGTUTOR_HF_TOKEN=hf_... node server.js
```

Después abre http://localhost:8080. Parámetros opcionales:

| Variable | Valor por defecto |
|---|---|
| `PORT` | `8080` |
| `LANGTUTOR_HF_ENDPOINT_URL` | el Inference Endpoint de ALIA 40B (`…/v1`) |
| `LANGTUTOR_HF_MODEL` | `BSC-LT/ALIA-40b-fc-2607` |
| `LANGTUTOR_HF_TOKEN_FILE` | `/run/secrets/langtutor_hf_token` (se lee antes que `LANGTUTOR_HF_TOKEN`) |
| `LANGTUTOR_RATE_LIMIT` | `40` peticiones por minuto e IP |

Funciona con cualquier endpoint compatible con OpenAI si se apuntan
`LANGTUTOR_HF_ENDPOINT_URL` y `LANGTUTOR_HF_MODEL` hacia él.

## Despliegue en VM01

La aplicación se ejecuta como el stack de swarm `langtutor`: un contenedor `node:22-alpine`
estándar que monta los archivos de la aplicación en solo lectura desde `/home/slucas/langtutor`,
con el token como secreto de Docker y etiquetas de Traefik para `tutor.v.langtech.es`. No hace
falta construir ninguna imagen.

El token de Hugging Face necesita el permiso **Make calls to Inference Endpoints** para la
organización propietaria del endpoint (si no, todas las llamadas fallan con
`missing permissions: inference.endpoints.infer.write`).

```bash
# 1. Copia la aplicación
ssh vm 'mkdir -p ~/langtutor/public'
scp app/server.js app/langtutor.stack.yml vm:langtutor/
scp app/public/index.html vm:langtutor/public/

# 2. Crea el secreto con el token (pégalo; no se muestra en pantalla)
read -rs HFT && printf %s "$HFT" | ssh vm 'sudo -n docker secret create langtutor_hf_token -'; unset HFT

# 3. Despliega
ssh vm 'sudo -n docker stack deploy -c /home/slucas/langtutor/langtutor.stack.yml langtutor'
```

Para actualizarla, copia los archivos modificados y reinicia el servicio:
`ssh vm 'sudo -n docker service update --force langtutor_app'`.
Para detenerla sin borrar nada: `ssh vm 'sudo -n docker service scale langtutor_app=0'`.

## Limitaciones

**Del modelo**

- **El checkpoint está ajustado para llamadas a funciones, no para tutoría.** ALIA-40b-fc-2607 se
  ajustó sobre todo para hacer llamadas a funciones de forma fiable y, según la ficha del modelo,
  ese postentrenamiento se hizo principalmente en inglés. La capacidad en catalán y castellano
  procede del preentrenamiento. Esto forma parte de lo que muestra la demo, pero también significa
  que la calidad del role-play puede variar.
- **Sin alineamiento de seguridad.** La ficha del modelo indica que este checkpoint se ha ajustado
  con instrucciones pero no ha pasado ningún proceso de alineamiento de seguridad ni de valores.
  Las respuestas pueden ser inadecuadas, engañosas o sesgadas, por lo que no debería ofrecerse al
  público sin revisión.
- **El profesor puede equivocarse.** Puede pasar por alto errores, marcar frases correctas
  (especialmente usos regionales o informales) o dar explicaciones gramaticales poco fiables. Hay
  que tomar la retroalimentación como sugerencias, no como una evaluación oficial.
- **El formato de salida no está garantizado.** Si el modelo no empieza la nota con `OK`/`FIX`, se
  muestra como una corrección. Si omite la línea `SCORES`, el informe no tiene tarjetas de
  puntuación.
- **Las puntuaciones son orientativas.** Proceden de un solo juicio del modelo, no están calibradas
  con el MCER y pueden variar de una ejecución a otra. Las etiquetas A2/B1 de las situaciones son
  una guía aproximada, no un nivel al que se adapte la aplicación.

**De la aplicación**

- **Arranques en frío.** El endpoint se detiene cuando no se usa. El primer mensaje tras un periodo
  de inactividad puede tardar unos 4 minutos mientras arranca; después, las respuestas tardan unos
  15 segundos. Durante la espera, la interfaz solo muestra los puntos de escritura.
- **Solo texto.** Esta versión no tiene entrada ni salida de voz, así que los "consejos de
  pronunciación" son indicaciones escritas. El prototipo de voz anterior (ver más abajo) usaba
  Whisper y Matxa TTS.
- **Tres idiomas.** ALIA también cubre el euskera y el gallego, pero el tutor todavía no los ofrece.
- **Interno y anónimo.** Solo se puede acceder desde la red del BSC o la VPN y no tiene inicio de
  sesión. Todos los usuarios comparten el endpoint, protegido solo por el límite de peticiones por
  IP.
- **Sin historial.** Las conversaciones y los informes no se guardan; si se reinicia o se cierra la
  pestaña, se pierden.
- **Diseño para escritorio.** Está pensado para pantallas de portátil y de escritorio. Por debajo de
  unos 1.180 px el panel del profesor pasa a ser un cajón lateral, y todavía no hay versión para
  móvil.

## Próximos pasos

- Añadir situaciones en euskera y gallego para cubrir todas las lenguas cooficiales.
- Comparar checkpoints de ALIA (por ejemplo, la versión instruct) con la misma situación.
- Recuperar la voz con reconocimiento de voz Whisper y Matxa TTS para el catalán.
- Añadir una versión para móvil y un aviso de "el modelo se está iniciando" para los arranques en
  frío.

## Estructura del repositorio

| Ruta | Qué es |
|---|---|
| `app/` | **La versión actual** (servidor, interfaz y archivo de stack para VM01) |
| `LangTutor.html`, `LangTutor.original.html` | Versiones anteriores de la interfaz en un solo archivo |
| `proxy_server.js` | El proxy local anterior para esas versiones. Reenvía peticiones a URL arbitrarias, así que es solo para uso local, no para desplegar |
| `SETUP.md`, `SETUP.es.md` | Guía de configuración del prototipo de voz |
| `prompts_language_tutor.md` | Recopilación de las instrucciones (prompts) de la aplicación |

El prototipo de voz necesita el servicio de TTS Matxa, que se descarga aparte:
`git clone https://github.com/langtech-bsc/minimal-tts-api`.

## Créditos

Desarrollado en el grupo de Applied Intelligence del AI Institute del BSC como demostración para el
proyecto ALIA. Los modelos ALIA los desarrolla el AI Institute del BSC y se
publican con licencia Apache 2.0. ALIA lo impulsa la SEDIA y lo coordina el BSC-CNS, con
financiación de la Generalitat de Catalunya (Aina) y del Gobierno de España y el programa
NextGenerationEU de la UE (ILENIA).
