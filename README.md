# Language Tutor: una demostració de role-play amb ALIA 40B

**Català** · [Español](README.es.md)

Language Tutor és una aplicació web que permet practicar converses quotidianes en
**català, castellà o anglès** amb un personatge nadiu interpretat per **ALIA 40B**. Alhora, una
segona instància del mateix model fa de **professor de llengua**: revisa cada missatge de
l'estudiant i, quan se li demana, elabora un informe puntuat de tota la conversa.

L'objectiu és mostrar, en un format que tothom pot provar en un minut, què pot fer ALIA 40B amb
les llengües de l'Estat: mantenir un diàleg natural i dins del personatge, canviar de registre per
explicar gramàtica i donar retroalimentació en la llengua que s'està aprenent.

En línia (xarxa del BSC o VPN): **https://tutor.v.langtech.es**

## Sobre ALIA

[ALIA](https://bsc.es/news/bsc-news/alia-europes-first-public-open-and-multilingual-ai-infrastructure)
és la infraestructura pública, oberta i multilingüe d'intel·ligència artificial de l'Estat,
presentada el gener del 2025 com la primera d'aquest tipus a Europa. La impulsa i lidera la
Secretaria d'Estat de Digitalització i Intel·ligència Artificial (SEDIA) i la coordina el
Barcelona Supercomputing Center (BSC-CNS). El projecte té finançament públic íntegre i vol
reforçar el castellà i les llengües cooficials (català i valencià, basc i gallec) en la IA,
afavorir la sobirania tecnològica i posar la tecnologia lingüística a l'abast de tothom. Parteix
del Pla de Tecnologies del Llenguatge del 2019 i dels projectes AINA (Generalitat de Catalunya) i
ILENIA.

[ALIA-40b](https://huggingface.co/BSC-LT/ALIA-40b) és el model fundacional principal del projecte:

- uns 40.000 milions de paràmetres; és un transformer només descodificador entrenat des de zero
  al superordinador MareNostrum 5;
- entrenat amb un corpus curat de diversos bilions de tokens que cobreix 35 llengües europees i
  codi, amb el castellà, el català, el gallec i el basc sobrerepresentats de manera deliberada;
- publicat obertament amb llicència Apache 2.0, juntament amb variants ajustades per a
  instruccions i per a tasques concretes.

Aquest tutor fa servir **[ALIA-40b-fc-2607](https://huggingface.co/BSC-LT/ALIA-40b-fc-2607)**, un
checkpoint ajustat a partir del model base amb context ampliat, servit des d'un Inference
Endpoint de Hugging Face.

## Què fa l'aplicació

1. **Tria una llengua i una situació.** Cinc situacions quotidianes, cadascuna escrita per a la
   cultura local de la llengua triada:

   | Situació | Català | Castellà | Anglès |
   |---|---|---|---|
   | Fleca | Maria, una fleca de Barcelona | José, una panaderia de Madrid | James, una fleca de Londres |
   | Metge | Dra. Puig | Dr. García | Dr. Smith |
   | Bitllet de tren | Pere, finestreta de Rodalies | Pedro, finestreta de Renfe | Peter, taquilla |
   | Restaurant | Jordi, la Barceloneta | Javier, Madrid | Tom, un pub de Londres |
   | Hotel | Anna, Barcelona | Ana, Madrid | Emma, Londres |

2. **Parla amb el personatge.** ALIA interpreta el paper amb respostes curtes i naturals (de 2 a 3
   frases), es manté en la llengua triada i demana aclariments quan no entén alguna cosa. Les
   respostes apareixen a mesura que es generen.
3. **Rep correccions al moment.** Després de cada missatge, el professor revisa l'ortografia
   (accents inclosos), la gramàtica i l'ordre de les paraules. Sota el missatge apareix una
   etiqueta de *Correcció* o *Correcte*, i la nota completa es mostra a la pestanya
   **Correccions**.
4. **Demana un informe.** A partir de dos intercanvis, **Avalua la conversa** genera puntuacions
   sobre 10 de gramàtica, vocabulari i fluïdesa, amb apartats de gramàtica, vocabulari, fluïdesa,
   consells de pronunciació, expressions útils i següents passos.

Tota la interfície (etiquetes, indicacions i retroalimentació del professor) segueix la llengua
triada.

## Com funciona

```
Navegador ──HTTPS──▶ Traefik (VM01, *.v.langtech.es)
                       │
                       ▼
               server.js (Node, sense dependències)
               ├── serveix public/index.html
               └── POST /api/chat ──token Bearer──▶ Inference Endpoint de HF
                                                      (ALIA-40b-fc-2607, vLLM)
```

- **`app/public/index.html`** conté tota la interfície en un sol fitxer, sense compilació ni
  recursos externs. Inclou les instruccions de les situacions, les del professor i les tres
  llengües de la interfície.
- **`app/server.js`** serveix la pàgina i reenvia les peticions de xat a l'endpoint. El navegador
  no veu mai el token de Hugging Face. El servidor només parla amb l'endpoint i el model
  configurats, valida la llista de missatges, limita la llargada de les respostes (1.024 tokens),
  limita les peticions per IP (40 per minut) i només serveix fitxers de `public/`.
- Cada missatge de l'estudiant genera dues crides al model en paral·lel: la resposta del
  personatge (en streaming) i la nota del professor. Al professor se li demana que comenci amb
  `OK` o `FIX`, i a l'informe que acabi amb una línia `SCORES grammar=… vocabulary=… fluency=…`,
  que la interfície converteix en etiquetes i targetes de puntuació.
- El servidor no desa res. Cada conversa viu a la pestanya del navegador fins que es reinicia o es
  tanca.

## Execució en local

Cal Node.js 18 o posterior i un token de Hugging Face que pugui cridar l'endpoint.

```bash
cd app
LANGTUTOR_HF_TOKEN=hf_... node server.js
```

Després obre http://localhost:8080. Paràmetres opcionals:

| Variable | Valor per defecte |
|---|---|
| `PORT` | `8080` |
| `LANGTUTOR_HF_ENDPOINT_URL` | l'Inference Endpoint d'ALIA 40B (`…/v1`) |
| `LANGTUTOR_HF_MODEL` | `BSC-LT/ALIA-40b-fc-2607` |
| `LANGTUTOR_HF_TOKEN_FILE` | `/run/secrets/langtutor_hf_token` (es llegeix abans que `LANGTUTOR_HF_TOKEN`) |
| `LANGTUTOR_RATE_LIMIT` | `40` peticions per minut i IP |

Funciona amb qualsevol endpoint compatible amb OpenAI si s'hi apunten
`LANGTUTOR_HF_ENDPOINT_URL` i `LANGTUTOR_HF_MODEL`.

## Desplegament a VM01

L'aplicació s'executa com l'stack de swarm `langtutor`: un contenidor `node:22-alpine` estàndard
que munta els fitxers de l'aplicació en només lectura des de `/home/slucas/langtutor`, amb el token
com a secret de Docker i etiquetes de Traefik per a `tutor.v.langtech.es`. No cal construir cap
imatge.

El token de Hugging Face necessita el permís **Make calls to Inference Endpoints** per a
l'organització propietària de l'endpoint (si no, totes les crides fallen amb
`missing permissions: inference.endpoints.infer.write`).

```bash
# 1. Copia l'aplicació
ssh vm 'mkdir -p ~/langtutor/public'
scp app/server.js app/langtutor.stack.yml vm:langtutor/
scp app/public/index.html vm:langtutor/public/

# 2. Crea el secret amb el token (enganxa'l; no es mostra en pantalla)
read -rs HFT && printf %s "$HFT" | ssh vm 'sudo -n docker secret create langtutor_hf_token -'; unset HFT

# 3. Desplega
ssh vm 'sudo -n docker stack deploy -c /home/slucas/langtutor/langtutor.stack.yml langtutor'
```

Per actualitzar-la, copia els fitxers modificats i reinicia el servei:
`ssh vm 'sudo -n docker service update --force langtutor_app'`.
Per aturar-la sense esborrar res: `ssh vm 'sudo -n docker service scale langtutor_app=0'`.

## Limitacions

**Del model**

- **El checkpoint està ajustat per a crides a funcions, no per a tutoria.** ALIA-40b-fc-2607 es va
  ajustar sobretot per fer crides a funcions de manera fiable, i segons la fitxa del model aquest
  postentrenament es va fer principalment en anglès. La capacitat en català i castellà prové del
  preentrenament. Això forma part del que mostra la demo, però també vol dir que la qualitat del
  role-play pot variar.
- **Sense alineament de seguretat.** La fitxa del model indica que aquest checkpoint s'ha ajustat
  amb instruccions però no ha passat cap procés d'alineament de seguretat ni de valors. Les
  respostes poden ser inadequades, enganyoses o esbiaixades, de manera que no s'hauria d'oferir
  al públic sense revisió.
- **El professor es pot equivocar.** Pot passar per alt errors, marcar frases correctes
  (especialment usos regionals o informals) o donar explicacions gramaticals poc fiables. Cal
  prendre la retroalimentació com a suggeriments, no com una avaluació oficial.
- **El format de sortida no està garantit.** Si el model no comença la nota amb `OK`/`FIX`, es
  mostra com una correcció. Si omet la línia `SCORES`, l'informe no té targetes de puntuació.
- **Les puntuacions són orientatives.** Provenen d'un sol judici del model, no estan calibrades
  amb el MECR i poden variar d'una execució a una altra. Les etiquetes A2/B1 de les situacions són
  una guia aproximada, no un nivell al qual s'adapti l'aplicació.

**De l'aplicació**

- **Arrencades en fred.** L'endpoint s'atura quan no s'utilitza. El primer missatge després d'un
  temps d'inactivitat pot trigar uns 4 minuts mentre arrenca; després, les respostes triguen uns
  15 segons. Durant l'espera, la interfície només mostra els punts d'escriptura.
- **Només text.** Aquesta versió no té entrada ni sortida de veu, de manera que els "consells de
  pronunciació" són indicacions escrites. El prototip de veu anterior (vegeu més avall) feia servir
  Whisper i Matxa TTS.
- **Tres llengües.** ALIA també cobreix el basc i el gallec, però el tutor encara no els ofereix.
- **Intern i anònim.** Només s'hi pot accedir des de la xarxa del BSC o la VPN i no té inici de
  sessió. Tots els usuaris comparteixen l'endpoint, protegit només pel límit de peticions per IP.
- **Sense historial.** Les converses i els informes no es desen; si es reinicia o es tanca la
  pestanya, es perden.
- **Disseny per a escriptori.** Està pensat per a pantalles de portàtil i d'escriptori. Per sota
  d'uns 1.180 px el panell del professor passa a ser un calaix lateral, i encara no hi ha una
  versió per a mòbil.

## Propers passos

- Afegir situacions en basc i gallec per cobrir totes les llengües cooficials.
- Comparar checkpoints d'ALIA (per exemple, la versió instruct) amb la mateixa situació.
- Recuperar la veu amb reconeixement de parla Whisper i Matxa TTS per al català.
- Afegir una versió per a mòbil i un avís de "el model s'està iniciant" per a les arrencades en fred.

## Estructura del repositori

| Ruta | Què és |
|---|---|
| `app/` | **La versió actual** (servidor, interfície i fitxer d'stack per a VM01) |
| `LangTutor.html`, `LangTutor.original.html` | Versions anteriors de la interfície en un sol fitxer |
| `proxy_server.js` | El proxy local anterior per a aquestes versions. Reenvia peticions a URL arbitràries, així que és només per a ús local, no per desplegar |
| `SETUP.md`, `SETUP.es.md` | Guia de configuració del prototip de veu |
| `prompts_language_tutor.md` | Recull de les instruccions (prompts) de l'aplicació |

El prototip de veu necessita el servei de TTS Matxa, que es descarrega a part:
`git clone https://github.com/langtech-bsc/minimal-tts-api`.

## Crèdits

Desenvolupat al grup d'Applied Intelligence de l'AI Institute del BSC com a demostració per al
projecte ALIA. Els models ALIA els desenvolupa l'AI Institute del BSC i es
publiquen amb llicència Apache 2.0. ALIA l'impulsa la SEDIA i el coordina el BSC-CNS, amb
finançament de la Generalitat de Catalunya (Aina) i del Govern d'Espanya i el programa
NextGenerationEU de la UE (ILENIA).
