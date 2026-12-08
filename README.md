# 🌱 AgroLink — Gestão Inteligente de Estufas Automatizadas

![Logo AgroLink](assets/logo.png)

> **AgroLink** é uma plataforma completa de monitoramento agronômico, telemetria em tempo real e automação de estufas agrícolas. Desenvolvido para quem cultiva em casa ou em pequenos viveiros, o sistema conecta o microcontrolador **Arduino Mega 2560** via **Bluetooth Clássico (HC-05)** ao aplicativo **Android AgroLink (.APK)**, com **Sistema de Data Logging Offline (estilo Smartwatch)**, **display gráfico GLCD 128×64**, **medição ultrassônica do reservatório** e **travas de segurança ativas**.

<p align="center">
  <img src="docs/esquema-agrolink-mega.png" alt="Esquema elétrico do AgroLink — Arduino Mega 2560" width="100%">
</p>

<p align="center"><sub><b>Esquema elétrico completo:</b> Arduino Mega 2560, sensores, atuadores, display GLCD e módulo Bluetooth HC-05.</sub></p>

---

## 📌 Sumário

- [Destaques do Projeto](#-destaques-do-projeto)
- [Arquitetura do Sistema](#-arquitetura-do-sistema)
- [Tabela Oficial de Pinagem (Arduino Mega 2560)](#-tabela-oficial-de-pinagem-arduino-mega-2560)
- [Circuito do Módulo Bluetooth HC-05](#-circuito-do-módulo-bluetooth-hc-05)
- [Sistema de Log Offline e Sincronização em Lote](#-sistema-de-log-offline-e-sincronização-em-lote)
- [Protocolo de Comandos e Telemetria](#-protocolo-de-comandos-e-telemetria)
- [Travas de Segurança e Parâmetros Agronômicos](#-travas-de-segurança-e-parâmetros-agronômicos)
- [As 5 Telas do Display GLCD](#-as-5-telas-do-display-glcd)
- [Aplicativo Mobile AgroLink (Android APK)](#-aplicativo-mobile-agrolink-android-apk)
- [Manual de Instalação, Compilação e Uso](#-manual-de-instalação-compilação-e-uso)
- [Documentação e Materiais de Apoio](#-documentação-e-materiais-de-apoio)

---

## 🚀 Destaques do Projeto

- **Comunicação Bluetooth Direta (sem Wi-Fi, sem internet):** Conexão ponto a ponto entre o celular e a estufa via perfil serial SPP (*Serial Port Profile*). Funciona em qualquer lugar, sem depender de roteador.
- **Detecção em Tempo Real de Conexão (Pino 8 — STATE):** O firmware monitora continuamente o pino de estado do HC-05 com filtro anti-ruído (debounce de 80 ms), sabendo exatamente quando o celular está por perto ou fora de alcance.
- **Log Offline na Memória RAM (Estilo Smartwatch):** Enquanto o celular estiver desconectado, o Arduino continua monitorando os sensores e compacta as leituras em um buffer circular interno de **200 registros × 6 bytes**. Ao reconectar, descarrega todo o histórico automaticamente.
- **Display Gráfico Local com 5 Telas (GLCD 128×64 — ST7920):** visualizing informações agronômicas, barras de nível, diagnóstico técnico e legenda — tudo funcionando **sem depender do celular**.
- **Sensor Ultrassônico no Reservatório:** Cálculo em tempo real do nível de água (0% a 100%) e distância da lâmina d'água (4 cm = cheio, 25 cm = vazio).
- **Trava de Segurança Contra Queima a Seco:** A bomba d'água é terminantemente bloqueada se o nível do reservatório estiver crítico (≤ 15%), tanto em modo automático quanto por acionamento manual.
- **Firmware Não-Bloqueante e Resiliente:** Zero `delay()` no laço principal, zero alocação dinâmica de memória, watchdog timer de 8 s e atualização do display sem *flicker* (redraw completo apenas na troca de tela, atualização parcial nos demais casos).
- **Interface Android de Alto Padrão:** Design system escuro com tons de verde e ciano, gráficos históricos em Canvas com filtros Dia/Mês e representação real de lacunas offline (sem interpolações fictícias).

---

## 🏛️ Arquitetura do Sistema

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                    APLICATIVO ANDROID "AGROLINK" (APK)                       │
│  - Painel de Telemetria em Tempo Real       - Banco de Dados Local           │
│  - Gráficos Históricos (Dia / Mês)          - Gestão Multi-Estufas           │
│  - Controles Manuais com Debounce           - Sincronização de Dados         │
│  - Notificações Inteligentes                - IndexedDB (retenção 90 dias)   │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │
                                       │ Conexão Sem Fio Bluetooth Clássico
                                       │ Perfil Serial SPP (RFCOMM) — 9600 baud
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ UNIDADE DA ESTUFA (ARDUINO MEGA 2560 - ATmega2560)                           │
│                                                                              │
│   ┌───────────────────────────┐                ┌─────────────────────────┐   │
│   │ MÓDULO BLUETOOTH HC-05    │                │ DISPLAY GLCD 128×64      │   │
│   │ - TX (Pino 19 / RX1)      │                │ JHD12864E / ST7920      │   │
│   │ - RX (Pino 18 / TX1)      │                │ - Barramento D0-D7      │   │
│   │ - STATE: Pino 8 (Status)  │                │ - RS/RW/EN: 38/40/42    │   │
│   └─────────────┬─────────────┘                └────────────▲────────────┘   │
│                 │                                           │                │
│                 ▼                                           ▼                │
│   ┌─────────────────────────────────────────────────────────┴────────────┐   │
│   │ NÚCLEO DO FIRMWARE (estufa_arduino_mega.ino)                        │   │
│   │ - Monitoramento de STATE (HIGH = Conectado / LOW = Offline)          │   │
│   │ - Data Logging em RAM Buffer (200 registros x 6 bytes)               │   │
│   │ - Descarregamento em lote não-bloqueante com Watchdog Timer          │   │
│   │ - Automação Agronômica e Intertravamento de Segurança                │   │
│   │ - Redraw do GLCD sem flicker (cache de campos + update parcial)      │   │
│   └──────┬──────────────────────┬─────────────────────────┬──────────────┘   │
│          │                      │                         │                  │
│          ▼                      ▼                         ▼                  │
│   ┌──────────────┐       ┌──────────────┐          ┌──────────────┐          │
│   │ SENSORES     │       │ ATUADORES    │          │ SEGURANÇA    │          │
│   │ - DHT11 (D6) │       │ - Bomba (D10)│          │ - Trava Seco │          │
│   │ - Solo (A0)  │       │ - Vento (D13)│          │ - Buzzer(D11)│          │
│   │ - Ultra(D4/5)│       │              │          │ - WDT 8s     │          │
│   └──────────────┘       └──────────────┘          └──────────────┘          │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 📐 Diagrama Realista do Sistema

<p align="center">
  <img src="docs/diagrama-realista-agrolink.png" alt="Diagrama realista do AgroLink em estilo breadboard" width="100%">
</p>

<p align="center"><sub><b>Visão breadboard:</b> como os componentes se conectam fisicamente na protoboard, com a pinagem completa anotada.</sub></p>

---

## 🔌 Tabela Oficial de Pinagem (Arduino Mega 2560)

| Componente | Tipo de Sinal | Pino Arduino | Descrição / Função |
| :--- | :--- | :---: | :--- |
| **Bluetooth HC-05 (TX)** | Serial Entrada | **Pino 19 (RX1)** | Recebe dados do módulo HC-05 via `Serial1` |
| **Bluetooth HC-05 (RX)** | Serial Saída | **Pino 18 (TX1)** | Envia dados ao HC-05 *(utilizar divisor de tensão 5V → 3.3V)* |
| **Bluetooth HC-05 (STATE)** | Digital Entrada | **Pino 8** | Leitura contínua: **HIGH = Conectado** / **LOW = Modo Offline** |
| **Sensor DHT11** | Digital Bidirecional | **Pino 6** | Mede Temperatura do Ar (°C) e Umidade Relativa (%) |
| **Sensor Capacitivo de Solo** | Analógico | **Pino A0** | Calibragem de 0% a 100% — *menor valor = mais molhado* |
| **Sensor Ultrassônico (TRIG)** | Digital Saída | **Pino 4** | Emissão de pulso ultrassônico (HC-SR04) |
| **Sensor Ultrassônico (ECHO)** | Digital Entrada | **Pino 5** | Recepção do eco para cálculo da distância da água (cm) |
| **Botão Físico** | Digital Entrada (Pull-up) | **Pino 7** | Toque curto troca a tela do GLCD · segurar 3 s entra em modo pareamento |
| **Bomba d'Água (Relé)** | Digital Saída | **Pino 10** | Controle da bomba de irrigação *(Active LOW + trava contra queima a seco)* |
| **Alarme Sonoro (Buzzer)** | Digital (PWM) | **Pino 11** | Bipes harmônicos de conexão, status e alarme de nível crítico |
| **Ventoinha / Cooler (Relé)** | Digital Saída | **Pino 13** | Exaustão e resfriamento térmico da estufa |
| **GLCD — Dados D0–D7** | Barramento Paralelo 8-bit | **Pinos 22, 24, 26, 28, 30, 32, 34, 36** | Barramento de dados do display gráfico |
| **GLCD — RS / RW / EN** | Controle | **Pinos 38 / 40 / 42** | Seleção comando/dado, read/write e enable (clock) |

> **Por que o Mega 2560 e não o Uno?** Mais RAM (8 KB vs 2 KB) para o buffer offline, mais pinos digitais (54 vs 14) para acomodar o barramento paralelo do GLCD, e **4 portas seriais** — `Serial1` para o Bluetooth e `Serial0` para o cabo USB de depuração, simultaneamente.

---

## ⚡ Circuito do Módulo Bluetooth HC-05

O módulo HC-05 opera com nível lógico de **3.3V** no seu pino de recepção (RX). Como as saídas digitais do Arduino Mega 2560 fornecem **5V**, é mandatório utilizar um divisor resistivo de tensão para preservar a integridade do módulo:

```
Pino 18 (TX1 do Arduino) ───[ Resistor 1kΩ ]───┬───► Pino RX do HC-05 (3.3V Seguro)
                                             │
                                     [ Resistor 2kΩ ]
                                             │
                                            GND
```

- **Pino TX do HC-05:** Conectado diretamente ao **Pino 19 (RX1)** do Mega (o Arduino Mega reconhece 3.3V como nível lógico ALTO de forma confiável).
- **Pino STATE do HC-05:** Conectado diretamente ao **Pino 8** do Arduino.
- **Alimentação:** VCC do HC-05 conectado ao pino **5V** do Arduino e GND compartilhado.

---

## 🔄 Sistema de Log Offline e Sincronização em Lote

### 1. Detecção Automática pelo Pino 8 (STATE)
- **Celular Desconectado (Pino 8 LOW):**
  - O sistema emite o bipe sonoro de desconexão.
  - A cada **5 minutos**, o firmware realiza uma leitura completa de todos os sensores e armazena os dados em uma `struct` compacta na memória RAM:
  ```cpp
  struct RegistroOffline {
    uint8_t cicloHi, cicloLo; // Contador de ciclos (2 bytes)
    int8_t  temp;             // Temperatura (-128 a 127 °C)
    uint8_t umidAr;           // Umidade do Ar (0 a 100%) | bit7 = bomba
    uint8_t umidSolo;         // Umidade do Solo (0 a 100%) | bit7 = ventoinha
    uint8_t nivelAgua;        // Nível do Reservatório (0 a 100%) | bit7 = falta d'água
  };
  ```
  - **Eficiência de Memória:** Cada registro ocupa apenas **6 bytes**. O buffer de 200 amostras consome **1.200 bytes de RAM** (confortável dentro dos 8.192 bytes de SRAM do Mega 2560).
  - Os **bits de estado** (bomba, ventoinha, falta d'água) são "empacotados" no bit 7 de cada byte de medição — economia de memória sem perder informação.

- **Reconexão do Celular (Pino 8 transita para HIGH):**
  - O Arduino toca o bipe de conexão (`tone()` em 2200 Hz).
  - Exibe mensagem imediata no GLCD: `"BT Conectado!"`.
  - Inicia imediatamente o descarregamento do lote offline para o aplicativo Android.

### 2. Protocolo de Descarregamento em Lote (*Batch Sync*)
```
Arduino Mega 2560 (HC-05)                       Aplicativo Android (AgroLink)
        │                                                     │
        │─── {"sync_start": 42} ─────────────────────────────►│ Abre banner de progresso
        │                                                     │
        │─── {"sync_item":{"ciclo":12,"temp":24.5,...}} ─────►│ Calcula timestamp real
        │─── {"sync_item":{"ciclo":13,"temp":24.6,...}} ─────►│ Grava no Banco Local
        │    (envio sequencial linha a linha, throttled)      │
        │                                                     │
        │─── {"sync_end": true, "count": 42} ────────────────►│ Conclui sincronização,
        │                                                     │ atualiza gráficos e UI
```

> **Garantia de Não-Travamento:** O descarregamento é feito por máquina de estados não-bloqueante (um item a cada 50 ms), permitindo que o sistema continue respondendo a comandos manuais enviados pelo produtor (como desligar a bomba ou ligar a ventoinha) **sem aguardar o fim do lote**.

---

## 📡 Protocolo de Comandos e Telemetria

### 1. Comandos de Controle Rápido (ASCII e JSON)
O firmware possui um decodificador tolerante a falhas que aceita tanto códigos curtos quanto formas textuais em português/inglês:

| Ação Desejada | Código ASCII Rápido | Resposta do Arduino (ACK) |
| :--- | :---: | :--- |
| **Ligar Bomba d'Água** | `B1` | `OK Bomba ON` |
| **Desligar Bomba d'Água** | `B0` | `OK Bomba OFF` |
| **Ligar Ventoinha** | `V1` | `OK Ventoinha ON` |
| **Desligar Ventoinha** | `V0` | `OK Ventoinha OFF` |
| **Ativar Auto Bomba** | `A1` | `OK Auto Bomba ON` |
| **Desativar Auto Bomba** | `A0` | `OK Auto Bomba OFF` |
| **Ativar Auto Ventoinha** | `C1` | `OK Auto Ventoinha ON` |
| **Desativar Auto Ventoinha** | `C0` | `OK Auto Ventoinha OFF` |
| **Forçar Sincronização** | `S` | Inicia `{"sync_start":N}` |
| **Solicitar Telemetria** | `T` | Pacote completo de telemetria |
| **Alternar tela do GLCD** | `L` | `OK LCD toggle` |

### 2. Pacote de Telemetria Contínua (Enviado a cada 1,5 segundos)
```json
{
  "temp": 24.8,
  "umidade_ar": 65,
  "umidade_solo": 72,
  "nivel_agua": 85,
  "status_agua": "OK",
  "falta_agua": 0,
  "dist_cm": 7,
  "bomba": 0,
  "ventoinha": 0,
  "auto_bomba": 1,
  "auto_ventoinha": 1,
  "bt_online": 1
}
```

---

## 🛡️ Travas de Segurança e Parâmetros Agronômicos

1. **Trava Crítica do Reservatório (Proteção Anti-Queima a Seco):**
   - Se o sensor ultrassônico detectar que o reservatório está com **≤ 15% de água**:
     - A bomba d'água é **imediatamente desligada** caso esteja ligada.
     - Qualquer tentativa manual ou automática de acionar a bomba é rejeitada pelo firmware.
     - O Buzzer emite alertas periódicos e o GLCD exibe `"AGUA CRITICA!"`.
2. **Umidade do Solo (Capacidade de Campo Ideal: 60% a 80%):**
   - **Solo Seco (< 40%):** Se o modo automático estiver ativo e houver água segura no reservatório, a bomba é ligada automaticamente.
   - **Solo Satisfeito (≥ 75%):** A bomba é desligada, evitando saturação e apodrecimento radicular.
3. **Temperatura do Ar (Ideal: 20°C a 30°C):**
   - **Estresse Térmico (> 30.0°C):** A ventoinha liga para resfriar a estufa.
   - **Resfriamento Concluído (≤ 27.0°C):** A ventoinha é desligada automaticamente.
4. **Proteção por Hardware (Watchdog Timer — WDT 8 s):**
   - Em caso de falha transitória ou travamento de sensor no barramento, o microcontrolador é reinicializado automaticamente em até 8 segundos, restaurando as saídas para nível seguro.

---

## 🖥️ As 5 Telas do Display GLCD

O display gráfico **JHD12864E (ST7920)** possui 128 × 64 pixels (21 colunas × 8 linhas de texto). O botão físico (Pino 7) alterna as telas em ciclo; segurar por 3 s entra no modo pareamento.

| Tela | Nome | O que mostra |
| :---: | :--- | :--- |
| **1** | **Principal** | Resumo: temperatura, umidade do ar, umidade do solo, nível do reservatório, estado da bomba e da ventoinha, status do Bluetooth |
| **2** | **Detalhes** | Tudo da tela 1 + **distância até a água em cm** + estado dos modos automáticos |
| **3** | **Níveis** | **Barras gráficas de texto** (`#` preenchido / `.` vazio) para temperatura (0–50 °C), solo e água |
| **4** | **Diagnóstico** | **RAM livre**, **registros offline salvos**, estado do Bluetooth, da água e de todos os atuadores |
| **5** | **Legenda** | Explica o significado de cada abreviação das outras telas |

> **Atualização sem piscar:** O redraw completo (`ClearScreen`) acontece apenas na primeira exibição e na troca de tela. Nas demais vezes, apenas os campos cujo valor **formatado** mudou são reescritos — e como o `openGLCD` não possui frame buffer, texto novo e preenchimento são gravados na **mesma** operação, eliminando o *flicker*.

---

## 📱 Aplicativo Mobile AgroLink (Android APK)

- **Semáforo Visual de Conexão Bluetooth:**
  - ⚪ **Cinza:** Módulo desconectado. Toque para conectar.
  - 🔵 **Azul Pulsante:** Conectando / Sincronizando lote offline em segundo plano.
  - 🟢 **Verde:** Conectado em tempo real.
- **Gráficos Históricos em Canvas com Filtro Dia/Mês:**
  - Exibe a evolução da Temperatura do Ar, Umidade do Ar e Umidade do Solo.
  - **Tratamento Rigoroso de Períodos Offline:** Caso a estufa tenha ficado desligada da tomada, o gráfico exibe o período em **linha pontilhada/quebrada**, sem inventar curvas falsas.
  - Estatísticas do período: mínima, média, máxima e **faixa ideal agronômica** sombreada.
- **Banco de Dados Local (IndexedDB):**
  - Banco `AgroLink_IoT_DB`, store `telemetry_logs`, com índices por `greenhouse_id`, `timestamp` e composto `gh_time`.
  - Armazena milhares de leituras no próprio celular, com **retenção automática de 90 dias** e *fallback* para `localStorage` em caso de falha.
- **Blocos Interativos de Atuadores:**
  - Visual em cubo com cantos arredondados e animação temática (água caindo na Bomba d'Água; rotação suave na Ventoinha).
  - Estado intermediário piscante (`waiting`) enquanto aguarda confirmação do microcontrolador, com *timeout* de 4 s.
- **Gestão Multi-Estufas:**
  - Cards com resumo de temperatura, solo e água; *long press* ou botão `⋮` para editar, excluir ou trocar o módulo Bluetooth vinculado.

---

## 🔧 Manual de Instalação, Compilação e Uso

### 1. Gravação do Firmware no Arduino Mega 2560
1. Baixe e instale a [Arduino IDE](https://www.arduino.cc/en/software) (versão 1.8.x ou 2.x).
2. Pelo Gerenciador de Bibliotecas da IDE, instale:
   - `DHT sensor library` (por Adafruit)
   - `openGLCD` (por Bill Perry) — para o display JHD12864E / ST7920
3. Abra o arquivo [`estufa_arduino_mega/estufa_arduino_mega.ino`](estufa_arduino_mega/estufa_arduino_mega.ino).
4. Em **Ferramentas**:
   - Placa: **Arduino Mega 2560** (ou *Arduino Mega or Mega2560*)
   - Porta: Selecione a porta COM correspondente ao seu cabo USB.
5. Clique em **Carregar** (ícone de seta).
6. O display GLCD ligará e exibirá a tela de boot `"AGROLINK / Mega 2560 + GLCD"`.

> **Dica:** Se o display aparecer espelhado (de cabeça para baixo), inverta a fiação do barramento de dados D0–D7 — isso gera uma rotação de 180° sem alterar o código.

### 2. Pareamento do Módulo HC-05 no Android
1. No seu celular Android, vá em **Configurações > Bluetooth**.
2. Ative o Bluetooth e procure por novos dispositivos.
3. Selecione o dispositivo chamado **`Estufa_Inteligente`** (nome exibido no GLCD ao segurar o botão por 3 s).
4. Quando solicitado o PIN de pareamento, digite **`6767`** (ou `1234` / `0000`, conforme o módulo).
5. O módulo agora constará na lista de "Dispositivos Pareados".

### 3. Geração e Instalação do Aplicativo Android (.APK)
1. Abra o **Android Studio**.
2. Clique em **File > Open** e selecione a pasta `android/` deste repositório.
3. Aguarde o Gradle sincronizar os pacotes e dependências.
4. Conecte seu celular Android ao computador via USB (com Depuração USB ativada) ou vá no menu superior:
   - **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
5. Ao concluir, clique no aviso que surge no canto inferior: **locate**.
6. O arquivo gerado estará em:
   `android/app/build/outputs/apk/debug/app-debug.apk`
7. Transfira para o seu celular Android e instale!

> **Alternativa rápida:** o app também roda direto no navegador, sem instalar nada — abra o arquivo [`index.html`](index.html) e use o **modo simulador** (a simulação de estufa funciona sem hardware).

---

## 📄 Documentação e Materiais de Apoio

| Material | Descrição |
| :--- | :--- |
| [`guia-apresentacao.html`](guia-apresentacao.html) | **Guia completo de estudo** — código do firmware, hardware, componentes, app e respostas para a apresentação |
| [`cola-apresentacao.html`](cola-apresentacao.html) | **Cola rápida** — resumo objetivo para consulta durante a apresentação |
| [`documentacao_agrolink.html`](documentacao_agrolink.html) | Documentação acadêmica auto-contida, pronta para impressão ou PDF |
| [`banner-guiomar/banner.html`](banner-guiomar/banner.html) | **Banner** do projeto para a II GUIOT — Mostra de Robótica (imprimir em A4 e montar) |
| [`docs/esquema-agrolink-mega.png`](docs/esquema-agrolink-mega.png) | Esquema elétrico com pinagem completa do Mega 2560 |
| [`docs/diagrama-realista-agrolink.png`](docs/diagrama-realista-agrolink.png) | Diagrama em estilo breadboard com as conexões anotadas |
| [`estufa_arduino_mega/`](estufa_arduino_mega/) | Firmware principal (Mega 2560 + GLCD) |
| [`estufa_arduino_uno/`](estufa_arduino_uno/) | Firmware alternativo para Arduino Uno + LCD 16×2 I2C |

---

## 👥 Equipe

**Túlio Bastos Santos Alcântara** · **Thiago Nascimento Viana** · **Antonio Artur Cordeiro Evangelista** · **Felipe Lima Parente** · **Maria Evelyn Martins de Lima**

**Orientador:** Prof. Renner Aguiar
**Curso:** Técnico em Desenvolvimento de Sistemas — EEEP Guiomar Belchior Aguiar

---

## 📜 Licença

Desenvolvido para modernização de casas de vegetação e estufas hortícolas inteligentes.
Distribuído sob licença aberta para fins educacionais e de pesquisa tecnológica.
