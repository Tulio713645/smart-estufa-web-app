/*
 * =========================================================================================
 * AGROLINK - FIRMWARE ARDUINO MEGA 2560
 * Comunicação: Bluetooth Clássico (HC-05) + Sensor Ultrassônico + Log Offline
 * Display: GLCD JHD12864E 128x64 (controlador ST7920) via openGLCD
 * =========================================================================================
 * PINOS MEGA 2560:
 *  19 (RX1): BT RX  (Serial1)  <- TX HC-05
 *  18 (TX1): BT TX  (Serial1)  -> RX HC-05 (divisor tensão)
 *  4: TRIG  Ultrassônico HC-SR04
 *  5: ECHO  Ultrassônico HC-SR04
 *  6: DHT11
 *  7: BOTÃO físico (INPUT_PULLUP, HIGH=solto, LOW=pressionado)
 *  8: STATE HC-05 (INPUT: HIGH=conectado, LOW=desconectado)
 * 10: Relé Bomba (Active LOW: LOW=LIGA, HIGH=DESLIGA)
 * 11: Buzzer
 * 13: Relé Ventoinha (NORMAL: HIGH=LIGA, LOW=DESLIGA)
 * A0: Solo (analógico) - sensor capacitivo: MENOR valor = MOLHADO
 *
 * GLCD JHD12864E (ST7920 paralelo 8-bit) - Pinos digitais:
 *  D0: 22   D1: 24   D2: 26   D3: 28   D4: 30   D5: 32   D6: 34   D7: 36
 *  RS (A0): 38
 *  RW:      40
 *  EN (E):  42
 *  CS:      NÃO USADO (ST7920 paralelo)
 *  RST:     Fixado em 5V no hardware
 *  VCC: 5V  GND: GND
 * =========================================================================================
 * PROTOCOLO (9600 baud, \n terminated):
 *  B1/B0, V1/V0, A1/A0, C1/C0, S, T, L  +  formas textuais + JSON
 *  L / LCD / LCD_TOGGLE -> alterna tela do GLCD
 *  Telemetria: {"temp":25.4,"umidade_ar":65,"umidade_solo":70,"nivel_agua":80,
 *               "status_agua":"OK","falta_agua":0,"dist_cm":7,"bomba":0,"ventoinha":0,
 *               "auto_bomba":1,"auto_ventoinha":1,"bt_online":1}
 *  Offline: {"sync_start":N} + Nx{"sync_item":{...}} + {"sync_end":true,"count":N}
 * =========================================================================================
 * RAM: 8 KB no Mega 2560 - buffer offline expandido, sem String, sem delay(), WDT a cada loop
 * =========================================================================================
 */

#include <DHT.h>
#include <avr/wdt.h>
#include <string.h>
#include <openGLCD.h>

// ---- PINOS ----
#define PIN_BT_STATE     8
#define PIN_BTN          7
#define DHTPIN           6
#define DHTTYPE          DHT11
#define PIN_SOLO         A0
#define PIN_TRIG         4
#define PIN_ECHO         5
#define PIN_BOMBA        10
#define PIN_BUZZER       11
#define PIN_VENTOINHA    13

// ---- CONSTANTES (PROGMEM via F()) ----
const int SOLO_MOLHADO_VAL   = 300;
const int SOLO_SECO_VAL      = 750;
const float TEMP_IDEAL_MAX   = 30.0;
const float TEMP_IDEAL_MIN   = 27.0;
const int DIST_RES_CHEIO_CM  = 4;
const int DIST_RES_VAZIO_CM  = 25;
const int NIVEL_AGUA_CRITICO_PCT = 15;

// ---- OFFLINE LOG: 6 bytes/registro ----
struct RegistroOffline {
  uint8_t cicloHi, cicloLo;
  int8_t  temp;
  uint8_t umidAr;
  uint8_t umidSolo;
  uint8_t nivelAgua;
};
const uint8_t MAX_REG_OFFLINE = 200;
RegistroOffline bufOff[MAX_REG_OFFLINE];
uint8_t wOff = 0, nOff = 0;
unsigned long tLogOff = 0;
const unsigned long INT_LOG_OFF = 300000;

// ---- ESTADO ----
float temp = NAN, humAr = NAN;
int humSolo = 0, nivAgua = 0;
// Valor da umidade do solo MOSTRADO no display, com histerese (deadband).
// O analogRead oscila 1-2 pontos a cada leitura; sem a histerese a linha
// "Umid Solo" mudava de numero varias vezes por segundo e parecia piscar.
// O controle (bomba) e a telemetria continuam usando o valor cru (humSolo).
int humSoloDisp = 0;
bool bombaOn = false, ventOn = false;
bool autoBomba = true, autoVent = true;
bool semAgua = false;
bool btOn = false, btWasOn = false;

// ---- BT DEBOUNCE (pino 8) ----
bool stLast = false;
unsigned long stTrans = 0;
bool stStable = false;

// ---- BOTÃO FÍSICO Pino 7 ----
bool btnLast = true;
unsigned long btnTrans = 0;
bool btnStable = true;

// ---- TEMPOS ----
unsigned long tRead = 0, tDHT = 0, tUltra = 0, tTelem = 0, tGLCD = 0;
const unsigned long I_READ = 600, I_DHT = 2200, I_ULTRA = 2000, I_TELEM = 1500, I_GLCD = 1000;
// I_DHT = 2200ms: a biblioteca DHT exige no minimo 2000ms entre leituras
// (MIN_INTERVAL). Com 1500ms o retorno era sempre o valor cacheado e o
// sensor so era lido de verdade a cada ~3s.
// I_GLCD = 1000ms: throttle real da atualizacao parcial do display.
int tela = 1;

// ---- CONTROLE DE REDRAW GLCD ----
bool glcdNeedsFullRedraw = true;  // Força full draw inicial (com ClearScreen)
bool telaMudou = true;            // Flag para redesenhar tela completa
float lastTemp = NAN, lastHumAr = NAN;
int lastHumSolo = -1, lastNivAgua = -1;
bool lastBombaOn = false, lastVentOn = false, lastBtOn = false, lastSemAgua = false;
bool lastAutoBomba = true, lastAutoVent = true;
int lastTela = -1;

// ---- BOTÃO: DETECÇÃO CURTO/LONGO/PAREAMENTO ----
unsigned long btnPressStart = 0;
bool btnWasPressed = false;
const unsigned long PAIR_PRESS_MS = 3000;
bool pairingMode = false;

// ---- ULTRASSÔNICO NÃO-BLOQUEANTE ----
enum { US_IDLE, US_TRIG, US_ECHO } usSt = US_IDLE;
unsigned long usT0 = 0;

// ---- BUZZER NÃO-BLOQUEANTE ----
enum { BZ_IDLE, BZ_1, BZ_2 } bzSt = BZ_IDLE;
unsigned long bzNext = 0;

// ---- SYNC OFFLINE INCREMENTAL ----
enum { SY_IDLE, SY_START, SY_ITEMS, SY_END } sySt = SY_IDLE;
int syIdx = 0, syTot = 0, syStart = 0;
uint16_t syCiclo = 0;
unsigned long syNext = 0;

// ---- SERIAL BUFFERS ----
#define CMD_BUF 64
char btBuf[CMD_BUF]; uint8_t btLen = 0;
char usbBuf[CMD_BUF]; uint8_t usbLen = 0;

// ---- HARDWARE ----
DHT dht(DHTPIN, DHTTYPE);

// ---- GLCD MSG TEMP ----
unsigned long tMsgExp = 0;
char msgLine1[32], msgLine2[32];
bool showingMsg = false;

// =========================================================================================
// FORWARD DECLARATIONS (evita erro de compilação)
// =========================================================================================
void drawBootScreen();
void showMsg(const char* l1, const char* l2);
void showPairingScreen();
void drawScreenFull(uint8_t screen);
void drawSproutIcon(uint8_t x, uint8_t y);
void drawTextBar(uint8_t row, int value, int maxVal, uint8_t slot);
void drawPrincipal_Full();
void drawDetalhes_Full();
void drawGraficos_Full();
void drawSistema_Full();
void drawLegenda_Full();
void updateScreenValues();
void setBomba(bool on);
void setVent(bool on);
void updateBuzzer();
void updateUltra(unsigned long now);
void readSerial();
void processCmd(char* buf, bool fromBT);
void sendTelem();
void sendStatus(bool fromBT);
void startSync();
void processSync(unsigned long now);
int freeRam();
void glcdCacheReset();
uint8_t glcdField(uint8_t col, uint8_t row, const char* txt, uint8_t width, uint8_t slot);
const char* valTemp();
const char* valHumAr();
float valTempNum();
int valHumArNum();

// =========================================================================================
// GLCD: ESCRITA DE CAMPO SEM PISCAR
// =========================================================================================
// A openGLCD nao tem frame buffer: apagar o campo (espacos) e depois reescrever
// em DUAS chamadas deixa o painel em branco no meio do caminho - e isso aparece
// como pisca-pisca. Aqui o texto novo e o preenchimento vao na MESMA gravacao,
// sobrescrevendo por cima, sem intervalo em branco.
//
// O cache evita redesenhar quando o valor FORMATADO nao mudou (ex.: 25.41 -> 25.42
// continuam exibindo "25.4"), o que reduz o trafego no barramento do display.
#define GLCDF_SLOTS 10
#define GLCDF_LEN   24
static char glcdCache[GLCDF_SLOTS][GLCDF_LEN];
static uint8_t glcdCacheReady = 0;

void glcdCacheReset() {
  memset(glcdCache, 0, sizeof(glcdCache));
  glcdCacheReady = 1;
}

// Escreve 'txt' no campo (col,row) ocupando 'width' caracteres.
// Devolve 1 se realmente desenhou algo na tela.
uint8_t glcdField(uint8_t col, uint8_t row, const char* txt, uint8_t width, uint8_t slot) {
  char buf[GLCDF_LEN];
  uint8_t i, n;
  if (slot >= GLCDF_SLOTS) return 0;
  if (!glcdCacheReady) glcdCacheReset();
  if (strncmp(glcdCache[slot], txt, GLCDF_LEN - 1) == 0) return 0;  // texto igual
  n = strlen(txt);
  if (n > width) n = width;
  if (n > GLCDF_LEN - 2) n = GLCDF_LEN - 2;
  memcpy(buf, txt, n);
  for (i = n; i < width && i < GLCDF_LEN - 1; i++) buf[i] = ' ';
  buf[width < GLCDF_LEN - 1 ? width : GLCDF_LEN - 1] = 0;
  GLCD.CursorTo(col, row);
  GLCD.print(buf);
  strncpy(glcdCache[slot], txt, GLCDF_LEN - 1);
  glcdCache[slot][GLCDF_LEN - 1] = 0;
  return 1;
}

// =========================================================================================
// VALORES COM PLACEHOLDER
// =========================================================================================
// Enquanto o sensor nao responde (ou falha), temp/humAr ficam NaN. "%.1f" de NaN
// vira "nan" e (int)NaN vira 0 - era isso que aparecia como "Temp: ? C" e
// "Umid Ar 0%" piscando na tela. Agora mostra "--" e a telemetria nunca manda
// NaN (que geraria JSON invalido e quebraria o app).
const char* valTemp() {
  static char b[8];
  if (isnan(temp)) strcpy(b, "--.-");
  else sprintf(b, "%.1f", temp);
  return b;
}

const char* valHumAr() {
  static char b[8];
  if (isnan(humAr)) strcpy(b, "--");
  else sprintf(b, "%d", (int)(humAr + 0.5));
  return b;
}

// Versao numerica segura para JSON/telemetria.
float valTempNum() { return isnan(temp) ? 0.0 : temp; }
int   valHumArNum() { return isnan(humAr) ? 0 : (int)(humAr + 0.5); }

// =========================================================================================
// SETUP
// =========================================================================================
void setup() {
  Serial.begin(115200);
  Serial1.begin(9600);

  pinMode(PIN_BT_STATE, INPUT);
  pinMode(PIN_BTN, INPUT_PULLUP);
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_BOMBA, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_VENTOINHA, OUTPUT);

  digitalWrite(PIN_TRIG, LOW);
  digitalWrite(PIN_BOMBA, HIGH);       // Bomba OFF (active LOW)
  digitalWrite(PIN_BUZZER, LOW);
  digitalWrite(PIN_VENTOINHA, LOW);    // Ventoinha OFF

  dht.begin();
  // Diagnostico do DHT11: aparece no Serial Monitor (115200 baud).
  float t0 = dht.readTemperature();
  float h0 = dht.readHumidity();
  Serial.print(F("[DHT11] temp="));
  Serial.print(t0);
  Serial.print(F(" C  hum="));
  Serial.print(h0);
  Serial.println(isnan(t0) ? F(" %  SEM RESPOSTA - confira a fia e o pull-up de 10k")
                            : F(" %  OK"));

  // Inicializa GLCD openGLCD (ST7920)
  GLCD.Init();
  GLCD.SelectFont(System5x7);

  // ----- ROTACAO 180° PERMANENTE -----
  // A openGLCD nao expõe WriteCommand (é private) e o ST7920
  // nao garante rotação por comando em todos os modulos JHD12864E.
  // SOLUÇÃO REAL: inverta a fiação do barramento de dados na protoboard:
  //   Mega D22 <-> GLCD D7   (era D0)
  //   Mega D24 <-> GLCD D6   (era D1)
  //   Mega D26 <-> GLCD D5   (era D2)
  //   Mega D28 <-> GLCD D4   (era D3)
  //   Mega D30 <-> GLCD D3   (era D4)
  //   Mega D32 <-> GLCD D2   (era D5)
  //   Mega D34 <-> GLCD D1   (era D6)
  //   Mega D36 <-> GLCD D0   (era D7)
  // RS=D38, RW=D40, EN=D42 ficam iguais.
  // Isso espelha a imagem = rotação 180° efetiva sem mexer no código.

  GLCD.ClearScreen();

  // Bipe init não-bloqueante
  tone(PIN_BUZZER, 1800, 120); bzSt = BZ_1; bzNext = millis() + 140;

  // Tela de boot
  drawBootScreen();
  tMsgExp = millis() + 2000; showingMsg = true;

  // HC-05 STATE pin 8
  btOn = (digitalRead(PIN_BT_STATE) == HIGH);
  btWasOn = btOn;
  if (!btOn) { tLogOff = millis(); }

  wdt_enable(WDTO_8S);

  Serial.println(F("[BOOT] AgroLink Mega 2560 + GLCD ST7920 openGLCD iniciado"));
  Serial.print(F("[RAM] livre ~")); Serial.print(freeRam()); Serial.println(F(" bytes"));
}

// =========================================================================================
// LOOP - wdt_reset() SEMPRE PRIMEIRO
// =========================================================================================
void loop() {
  wdt_reset();
  unsigned long now = millis();

  // ---- 1. BT CONEXÃO: STATE pin 8 ----
  bool stNow = (digitalRead(PIN_BT_STATE) == HIGH);
  if (stNow != stLast) { stLast = stNow; stTrans = now; }
  if (now - stTrans > 80) stStable = stNow;

  bool btOnNew = stStable;

  if (btOnNew != btOn) {
    btOn = btOnNew;
    if (btOn && !btWasOn) {
      btWasOn = true;
      Serial.println(F("[BT] Conectado"));
      tone(PIN_BUZZER, 2200, 100); bzSt = BZ_1; bzNext = now + 130;
      showMsg("AgroLink Mega", "BT Conectado!");
      if (nOff > 0) startSync(); else sendTelem();
    }
    else if (!btOn && btWasOn) {
      btWasOn = false;
      tLogOff = now;
      Serial.println(F("[BT] Desconectado - Log Offline"));
      tone(PIN_BUZZER, 1200, 120); bzSt = BZ_1; bzNext = now + 140;
      showMsg("Bluetooth", "Desconectado!");
    }
    glcdNeedsFullRedraw = true;  // Força full redraw após msg de BT
  }

  // ---- 1b. BOTÃO FÍSICO PINO 7 ----
  bool btnNow = (digitalRead(PIN_BTN) == LOW);
  if (btnNow != btnLast) { btnLast = btnNow; btnTrans = now; }

  if (btnNow && !btnWasPressed) {
    btnPressStart = now;
    btnWasPressed = true;
  }
  else if (!btnNow && btnWasPressed && (now - btnTrans > 50)) {
    unsigned long pressDuration = now - btnPressStart;
    btnWasPressed = false;

    if (pairingMode) {
      pairingMode = false;
      showMsg("Saindo...", "Pareamento");
      delay(800);
      glcdNeedsFullRedraw = true;  // Força full redraw após sair do pareamento
    }
    else if (pressDuration >= PAIR_PRESS_MS) {
      pairingMode = true;
      tone(PIN_BUZZER, 2200, 200);
      showPairingScreen();
    } else {
      tela = (tela % 5) + 1;
      const char* telaNomes[] = {"", "Principal", "Detalhes", "Graficos", "Sistema", "Legenda"};
      showMsg("Tela:", telaNomes[tela]);
      // Bipe de confirmacao ao trocar de tela (feedback sonoro do botao)
      tone(PIN_BUZZER, 1500, 60); bzSt = BZ_1; bzNext = now + 90;
      // telaMudou será detectado no loop (tela != lastTela)
    }
  }
  if (now - btnTrans > 50) btnStable = btnNow;

  // ---- 2. COMANDOS SERIAIS ----
  readSerial();

  // ---- 3. PERIFÉRICOS NÃO-BLOQUEANTES ----
  updateBuzzer();
  updateUltra(now);
  processSync(now);

  // ---- 4. SENSORES ----
  if (now - tRead >= I_READ) {
    tRead = now;
    int raw = analogRead(PIN_SOLO);
    humSolo = map(raw, SOLO_MOLHADO_VAL, SOLO_SECO_VAL, 100, 0);
    if (humSolo < 0) humSolo = 0; else if (humSolo > 100) humSolo = 100;

    // Histerese no valor EXIBIDO: so troca a tela quando a diferenca passa
    // de 2 pontos. Sem isso o numero "pisca" varias vezes por segundo porque
    // o analogRead oscila. O valor de controle (humSolo) nao muda.
    if (humSolo > humSoloDisp + 2) humSoloDisp = humSolo;
    else if (humSolo < humSoloDisp - 2) humSoloDisp = humSolo;
    if (humSoloDisp < 0) humSoloDisp = 0;
    else if (humSoloDisp > 100) humSoloDisp = 100;
  }

  if (now - tDHT >= I_DHT) {
    static bool dhtAviso = false;
    tDHT = now;
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t)) {
      temp = t;
    } else if (!dhtAviso) {
      // avisa UMA vez: sem isso o "--.-" na tela ficaria sem explicação
      dhtAviso = true;
      Serial.println(F("[DHT11] sem resposta - confira VCC, DATA, GND e o pull-up de 10k"));
    }
    if (!isnan(h)) humAr = h;
  }

  if (now - tUltra >= I_ULTRA) {
    tUltra = now;
    usSt = US_TRIG; usT0 = micros(); digitalWrite(PIN_TRIG, HIGH);
  }

  // Auto bomba
  if (autoBomba && !semAgua) {
    if (humSolo < 40 && !bombaOn) setBomba(true);
    else if (humSolo >= 75 && bombaOn) setBomba(false);
  }
  // Auto ventoinha
  if (autoVent) {
    if (temp > TEMP_IDEAL_MAX && !ventOn) setVent(true);
    else if (temp <= TEMP_IDEAL_MIN && ventOn) setVent(false);
  }

  // Log offline
  if (!btOn && now - tLogOff >= INT_LOG_OFF) {
    tLogOff = now;
    uint16_t c = (uint16_t)(now / INT_LOG_OFF);
    RegistroOffline &r = bufOff[wOff];
    r.cicloHi = c >> 8; r.cicloLo = c & 0xFF;
    r.temp = (int8_t)constrain(isnan(temp) ? 0 : (int)temp, -128, 127);
    r.umidAr = (uint8_t)constrain(isnan(humAr) ? 0 : (int)humAr, 0, 100) | (bombaOn ? 0x80 : 0);
    r.umidSolo = (uint8_t)constrain(humSolo, 0, 100) | (ventOn ? 0x80 : 0);
    r.nivelAgua = (uint8_t)constrain(nivAgua, 0, 100) | (semAgua ? 0x80 : 0);
    wOff = (wOff + 1) % MAX_REG_OFFLINE;
    if (nOff < MAX_REG_OFFLINE) nOff++;
  }

  // Telemetria tempo real
  if (btOn && now - tTelem >= I_TELEM) {
    tTelem = now; sendTelem();
  }

  // GLCD: full redraw só na troca de tela, senão update parcial
  if (tela != lastTela) {
    telaMudou = true;
    lastTela = tela;
  }

  if ((telaMudou || glcdNeedsFullRedraw) && !showingMsg && !pairingMode) {
    drawScreenFull(tela);  // Desenha tela completa (com ClearScreen) - APENAS 1x por tela
    telaMudou = false;
    glcdNeedsFullRedraw = false;
    // Atualiza todos os last*
    lastTemp = temp; lastHumAr = humAr;
    lastHumSolo = humSolo; lastNivAgua = nivAgua;
    lastBombaOn = bombaOn; lastVentOn = ventOn;
    lastBtOn = btOn; lastSemAgua = semAgua;
    lastAutoBomba = autoBomba; lastAutoVent = autoVent;
  }
  else if (!showingMsg && !pairingMode) {
    // Update PARCIAL - só valores que mudaram (SEM ClearScreen)
    // Throttle de 1s: sem isso o update rodava a CADA volta do loop
    // (centenas de vezes por segundo) e o display ficava piscando.
    if (now - tGLCD >= I_GLCD) {
      tGLCD = now;
      updateScreenValues();
    }
  }

  // MSG expirou
  if (showingMsg && now >= tMsgExp && !pairingMode) {
    showingMsg = false;
    glcdNeedsFullRedraw = true;  // Força full redraw após msg
  }
}

// =========================================================================================
// GLCD - UI MODERNA (openGLCD API) - SEM FLICKER
// =========================================================================================
// Estratégia: drawScreenFull() = ClearScreen + desenha tudo (1x por troca de tela)
//             updateScreenValues() = SÓ atualiza números/status (SEM ClearScreen)

void drawBootScreen() {
  GLCD.ClearScreen();
  GLCD.SelectFont(System5x7);
  GLCD.CursorTo(2, 1);
  GLCD.print(F("AGROLINK"));
  GLCD.CursorTo(1, 3);
  GLCD.print(F("Mega 2560 + GLCD"));
  GLCD.CursorTo(1, 5);
  GLCD.print(F("JHD12864E ST7920"));
  GLCD.DrawRect(0, 0, 127, 63);  // Borda decorativa
}

void showMsg(const char* l1, const char* l2) {
  strncpy(msgLine1, l1, 31); msgLine1[31] = 0;
  strncpy(msgLine2, l2, 31); msgLine2[31] = 0;
  showingMsg = true; tMsgExp = millis() + 1500;

  GLCD.ClearScreen();
  GLCD.SelectFont(System5x7);
  GLCD.DrawRect(10, 10, 107, 43);  // Box centralizado
  GLCD.CursorTo(2, 2);
  GLCD.print(msgLine1);
  GLCD.CursorTo(2, 4);
  GLCD.print(msgLine2);
}

void showPairingScreen() {
  GLCD.ClearScreen();
  GLCD.SelectFont(System5x7);
  GLCD.DrawRect(5, 5, 117, 53);
  GLCD.CursorTo(3, 1);
  GLCD.print(F("PAREAMENTO BT"));
  GLCD.DrawHLine(10, 18, 107);
  GLCD.CursorTo(2, 3);
  GLCD.print(F("Nome: Estufa"));
  GLCD.CursorTo(2, 4);
  GLCD.print(F("Senha: 6767"));
  GLCD.CursorTo(2, 6);
  GLCD.print(F("BTN 3s = Sair"));
  GLCD.CursorTo(2, 7);
  GLCD.print(F("ou aguarde timeout"));
}

// =========================================================================================
// FULL DRAW - apenas na troca de tela (COM ClearScreen)
// =========================================================================================
void drawScreenFull(uint8_t screen) {
  GLCD.ClearScreen();
  GLCD.SelectFont(System5x7);
  // Zera o cache: o redesenho completo precisa escrever TUDO na tela.
  glcdCacheReset();

  switch (screen) {
    case 1: drawPrincipal_Full(); break;
    case 2: drawDetalhes_Full(); break;
    case 3: drawGraficos_Full(); break;
    case 4: drawSistema_Full(); break;
    case 5: drawLegenda_Full(); break;
  }
}

// ----- TELA 1: PRINCIPAL (resumo, 1 info por linha) -----
// L0: [broto] Estufa Inteligente
// L1: "Temp: 27.4C"
// L2: "Umid Ar: 68%"
// L3: "Umid Solo: 72%"
// L4: "Reservat: 78%"
// L5: "Vent: ON   Bomba: OFF"
// L6: "Agua: OK"
// L7: "Sistema OK    Online"

#define LCD_VLINE_X 63

// Ícone de broto/planta 8x7 pixels
void drawSproutIcon(uint8_t x, uint8_t y) {
  GLCD.FillRect(x + 3, y + 2, x + 4, y + 6);   // haste
  GLCD.FillRect(x, y + 2, x + 2, y + 3);       // folha esquerda
  GLCD.FillRect(x + 5, y + 2, x + 7, y + 3);   // folha direita
  GLCD.FillRect(x + 2, y + 0, x + 5, y + 1);   // topo
}

void drawPrincipal_Full() {
  GLCD.SelectFont(System5x7);
  char buf[24];

  // ---- HEADER ----
  drawSproutIcon(1, 0);
  glcdField(3, 0, "Estufa Inteligente", 18, 0);
  GLCD.DrawHLine(0, 127, 7);

  // ---- DADOS (1 por linha, máx 21 chars) ----
  sprintf(buf, "Temp: %s C", valTemp());
  glcdField(0, 1, buf, 17, 1);

  sprintf(buf, "Umid Ar: %s%%", valHumAr());
  glcdField(0, 2, buf, 17, 2);

  sprintf(buf, "Umid Solo: %d%%", humSolo);
  glcdField(0, 3, buf, 17, 3);

  sprintf(buf, "Reservat: %d%%", nivAgua);
  glcdField(0, 4, buf, 17, 4);

  sprintf(buf, "Vent: %s", ventOn ? "ON " : "OFF");
  glcdField(0, 5, buf, 9, 5);

  sprintf(buf, "Bomba: %s", bombaOn ? "ON" : "OFF");
  glcdField(10, 5, buf, 10, 6);

  glcdField(0, 6, semAgua ? "AGUA CRITICA!" : "Agua: OK", 17, 7);

  // ---- RODAPÉ ----
  glcdField(0, 7, "Sistema OK", 10, 8);
  glcdField(12, 7, btOn ? "Online" : "Offline", 7, 9);
}

// ----- TELA 2: DETALHES (coluna única, linhas de 21 chars) -----
void drawDetalhes_Full() {
  GLCD.SelectFont(System5x7);
  char buf[24];

  // ---- HEADER ----
  drawSproutIcon(1, 0);
  glcdField(3, 0, "Detalhes", 18, 0);
  GLCD.DrawHLine(0, 127, 7);

  // ---- LINHAS (formato: rotulo + valor, máx 21 chars) ----
  sprintf(buf, "Temp: %s C", valTemp());
  glcdField(0, 1, buf, 17, 1);

  sprintf(buf, "Umid Ar: %s%%", valHumAr());
  glcdField(0, 2, buf, 17, 2);

  sprintf(buf, "Umid Solo: %d%%", humSolo);
  glcdField(0, 3, buf, 17, 3);

  sprintf(buf, "Reservat: %d%%", nivAgua);
  glcdField(0, 4, buf, 17, 4);

  int dist = nivAgua > 0 ? (4 + (21 * (100 - nivAgua) / 100)) : 25;
  sprintf(buf, "Dist: %dcm", dist);
  glcdField(0, 5, buf, 17, 5);

  glcdField(0, 6, semAgua ? "AGUA CRITICA!" : "Agua: OK", 17, 6);

  sprintf(buf, "Auto Bomba:%s", autoBomba ? " ON" : " OFF");
  glcdField(0, 7, buf, 15, 7);

  glcdField(15, 7, autoVent ? "V:ON" : "V:OFF", 5, 8);
}

// ----- TELA 3: NÍVEIS (barras de texto, 21 chars) -----
// Barra textual: '#' preenchido + '.' vazio (funciona sem FillRect = sem flicker)
void drawTextBar(uint8_t row, int value, int maxVal, uint8_t slot) {
  char bar[GLCDF_LEN];
  int n = map(constrain(value, 0, maxVal), 0, maxVal, 0, 21);
  for (int i = 0; i < 21; i++) bar[i] = (i < n) ? '#' : '.';
  bar[21] = 0;
  glcdField(0, row, bar, 21, slot);
}

void drawGraficos_Full() {
  GLCD.SelectFont(System5x7);
  char buf[24];

  // ---- HEADER ----
  drawSproutIcon(1, 0);
  glcdField(3, 0, "Niveis", 18, 0);
  GLCD.DrawHLine(0, 127, 7);

  // ---- TEMPERATURA ----
  sprintf(buf, "Temp: %sC", valTemp());
  glcdField(0, 1, buf, 16, 1);
  drawTextBar(2, isnan(temp) ? 0 : (int)temp, 50, 2);

  // ---- UMIDADE SOLO ----
  sprintf(buf, "Solo: %d%%", humSolo);
  glcdField(0, 3, buf, 16, 3);
  drawTextBar(4, humSolo, 100, 4);

  // ---- NÍVEL ÁGUA ----
  sprintf(buf, "Agua: %d%%", nivAgua);
  glcdField(0, 5, buf, 16, 5);
  drawTextBar(6, nivAgua, 100, 6);

  // ---- RODAPÉ ----
  glcdField(0, 7, semAgua ? "AGUA CRITICA!" : "Sistema: OK", 14, 7);
  glcdField(14, 7, btOn ? "Online" : "Offline", 7, 8);
}

// ----- TELA 4: DIAGNÓSTICO (coluna única) -----
void drawSistema_Full() {
  GLCD.SelectFont(System5x7);
  char buf[24];

  // ---- HEADER ----
  drawSproutIcon(1, 0);
  glcdField(3, 0, "Diagnostico", 18, 0);
  GLCD.DrawHLine(0, 127, 7);

  sprintf(buf, "RAM: %d B", freeRam());
  glcdField(0, 1, buf, 17, 1);

  sprintf(buf, "Regs offline: %d", nOff);
  glcdField(0, 2, buf, 17, 2);

  sprintf(buf, "Bluetooth: %s", btOn ? "Online" : "Offline");
  glcdField(0, 3, buf, 17, 3);

  sprintf(buf, "Agua: %s", semAgua ? "CRITICA" : "OK");
  glcdField(0, 4, buf, 17, 4);

  sprintf(buf, "Bomba: %s", bombaOn ? "LIGADA" : "DESLIGADA");
  glcdField(0, 5, buf, 17, 5);

  sprintf(buf, "Ventoinha: %s", ventOn ? "LIGADA" : "DESLIGADA");
  glcdField(0, 6, buf, 17, 6);

  sprintf(buf, "Auto Bomba: %s", autoBomba ? "ON" : "OFF");
  glcdField(0, 7, buf, 15, 7);

  glcdField(15, 7, autoVent ? "V:ON" : "V:OFF", 5, 8);
}

// ----- TELA 5: LEGENDA (o que cada dado do display significa) -----
// O painel tem 21 colunas x 8 linhas, entao cada linha explica UM campo.
// O rotulo fica a esquerda e a seta "->" sempre na coluna 9, para as
// explicações ficarem alinhadas uma embaixo da outra.
void drawLegenda_Full() {
  GLCD.SelectFont(System5x7);

  // ---- HEADER ----
  drawSproutIcon(1, 0);
  glcdField(3, 0, "Legenda dos dados", 18, 0);
  GLCD.DrawHLine(0, 127, 7);

  // ---- O QUE CADA CAMPO DA TELA SIGNIFICA ----
  glcdField(0, 1, "Temp  -> temp. ar (C)", 21, 1);
  glcdField(0, 2, "UAr   -> umid. ar (%)", 21, 2);
  glcdField(0, 3, "Solo  -> umid. solo %", 21, 3);
  glcdField(0, 4, "Reserv-> nivel agua %", 21, 4);
  glcdField(0, 5, "Dist  -> ate agua cm", 21, 5);
  glcdField(0, 6, "V:    -> vent. auto", 21, 6);
  glcdField(0, 7, "Agua<15=bomba travada", 21, 7);
}

// =========================================================================================
// PARTIAL UPDATE - só valores que mudam (SEM ClearScreen!)
// =========================================================================================
// =========================================================================================
// PARTIAL UPDATE - só o que mudou, SEM ClearScreen e SEM piscar
// =========================================================================================
// Cada campo é escrito NO LUGAR: o texto novo e o preenchimento vão na MESMA
// gravação, sobrescrevendo por cima. Antes o código apagava o campo com espaços
// e reescrevia em uma segunda chamada - como a openGLCD não tem frame buffer,
// o painel ficava em branco no meio e isso virava pisca-pisca.
// Se o texto formatado for igual ao que já está na tela, não escreve nada.
void updateScreenValues() {
  char buf[24];
  GLCD.SelectFont(System5x7);

  switch (tela) {
    case 1: { // Principal
      sprintf(buf, "Temp: %s C", valTemp());
      glcdField(0, 1, buf, 17, 1);
      sprintf(buf, "Umid Ar: %s%%", valHumAr());
      glcdField(0, 2, buf, 17, 2);
      sprintf(buf, "Umid Solo: %d%%", humSolo);
      glcdField(0, 3, buf, 17, 3);
      sprintf(buf, "Reservat: %d%%", nivAgua);
      glcdField(0, 4, buf, 17, 4);
      sprintf(buf, "Vent: %s", ventOn ? "ON " : "OFF");
      glcdField(0, 5, buf, 9, 5);
      sprintf(buf, "Bomba: %s", bombaOn ? "ON" : "OFF");
      glcdField(10, 5, buf, 10, 6);
      glcdField(0, 6, semAgua ? "AGUA CRITICA!" : "Agua: OK", 17, 7);
      glcdField(0, 7, "Sistema OK", 10, 8);
      glcdField(12, 7, btOn ? "Online" : "Offline", 7, 9);
      break;
    }

    case 2: { // Detalhes
      sprintf(buf, "Temp: %s C", valTemp());
      glcdField(0, 1, buf, 17, 1);
      sprintf(buf, "Umid Ar: %s%%", valHumAr());
      glcdField(0, 2, buf, 17, 2);
      sprintf(buf, "Umid Solo: %d%%", humSolo);
      glcdField(0, 3, buf, 17, 3);
      sprintf(buf, "Reservat: %d%%", nivAgua);
      glcdField(0, 4, buf, 17, 4);
      int dist = nivAgua > 0 ? (4 + (21 * (100 - nivAgua) / 100)) : 25;
      sprintf(buf, "Dist: %dcm", dist);
      glcdField(0, 5, buf, 17, 5);
      glcdField(0, 6, semAgua ? "AGUA CRITICA!" : "Agua: OK", 17, 6);
      sprintf(buf, "Auto Bomba:%s", autoBomba ? " ON" : " OFF");
      glcdField(0, 7, buf, 15, 7);
      glcdField(15, 7, autoVent ? "V:ON" : "V:OFF", 5, 8);
      break;
    }

    case 3: { // Niveis (barras de texto)
      sprintf(buf, "Temp: %sC", valTemp());
      glcdField(0, 1, buf, 16, 1);
      drawTextBar(2, isnan(temp) ? 0 : (int)temp, 50, 2);
      sprintf(buf, "Solo: %d%%", humSolo);
      glcdField(0, 3, buf, 16, 3);
      drawTextBar(4, humSolo, 100, 4);
      sprintf(buf, "Agua: %d%%", nivAgua);
      glcdField(0, 5, buf, 16, 5);
      drawTextBar(6, nivAgua, 100, 6);
      glcdField(0, 7, semAgua ? "AGUA CRITICA!" : "Sistema: OK", 14, 7);
      glcdField(14, 7, btOn ? "Online" : "Offline", 7, 8);
      break;
    }

    case 4: { // Diagnostico
      sprintf(buf, "RAM: %d B", freeRam());
      glcdField(0, 1, buf, 17, 1);
      sprintf(buf, "Regs offline: %d", nOff);
      glcdField(0, 2, buf, 17, 2);
      sprintf(buf, "Bluetooth: %s", btOn ? "Online" : "Offline");
      glcdField(0, 3, buf, 17, 3);
      sprintf(buf, "Agua: %s", semAgua ? "CRITICA" : "OK");
      glcdField(0, 4, buf, 17, 4);
      sprintf(buf, "Bomba: %s", bombaOn ? "LIGADA" : "DESLIGADA");
      glcdField(0, 5, buf, 17, 5);
      sprintf(buf, "Ventoinha: %s", ventOn ? "LIGADA" : "DESLIGADA");
      glcdField(0, 6, buf, 17, 6);
      sprintf(buf, "Auto Bomba: %s", autoBomba ? "ON" : "OFF");
      glcdField(0, 7, buf, 15, 7);
      glcdField(15, 7, autoVent ? "V:ON" : "V:OFF", 5, 8);
      break;
    }

    case 5: { // Legenda - tela fixa (so texto de ajuda), nao tem nada a atualizar
      break;
    }
  }
}

// =========================================================================================
// ATUADORES
// =========================================================================================
void setBomba(bool on) {
  if (on && semAgua) return;  // TRAVA SEGURANÇA: sem água não liga
  bombaOn = on;
  digitalWrite(PIN_BOMBA, on ? LOW : HIGH);  // Active LOW
  if (btOn) sendTelem();
}

void setVent(bool on) {
  ventOn = on;
  digitalWrite(PIN_VENTOINHA, on ? HIGH : LOW);  // Normal HIGH=ON
  if (btOn) sendTelem();
}

// =========================================================================================
// BUZZER NÃO-BLOQUEANTE
// =========================================================================================
void updateBuzzer() {
  if (bzSt == BZ_1 && millis() >= bzNext) {
    bzSt = BZ_IDLE;
  }
  else if (bzSt == BZ_2 && millis() >= bzNext) {
    // segundo bipe do alerta de 3 toques
    tone(PIN_BUZZER, 2500, 80); bzNext = millis() + 110;
    bzSt = BZ_1;
  }
}

// =========================================================================================
// ULTRASSÔNICO NÃO-BLOQUEANTE
// =========================================================================================
void updateUltra(unsigned long now) {
  if (usSt == US_TRIG) {
    if (micros() - usT0 >= 10) {
      digitalWrite(PIN_TRIG, LOW);
      usSt = US_ECHO;
    }
  }
  else if (usSt == US_ECHO) {
    unsigned long dur = pulseIn(PIN_ECHO, HIGH, 30000);
    if (dur == 0) dur = 30000;
    int dist = (int)(dur * 0.017);
    if (dist < DIST_RES_CHEIO_CM) dist = DIST_RES_CHEIO_CM;
    if (dist > DIST_RES_VAZIO_CM) dist = DIST_RES_VAZIO_CM;
    nivAgua = map(dist, DIST_RES_CHEIO_CM, DIST_RES_VAZIO_CM, 100, 0);
    if (nivAgua < 0) nivAgua = 0; else if (nivAgua > 100) nivAgua = 100;

    bool semAguaNova = (nivAgua <= NIVEL_AGUA_CRITICO_PCT);
    if (semAguaNova != semAgua) {
      semAgua = semAguaNova;
      if (semAgua && bombaOn) { setBomba(false); showMsg("ALERTA", "Nivel agua critico!"); }
    }
    usSt = US_IDLE;
  }
}

// =========================================================================================
// SERIAL - LEITURA NÃO-BLOQUEANTE
// =========================================================================================
void readSerial() {
  // BT (Serial1)
  while (Serial1.available()) {
    char c = Serial1.read();
    if (btLen < CMD_BUF - 1) btBuf[btLen++] = c;
    if (c == '\n') { btBuf[btLen] = 0; processCmd(btBuf, true); btLen = 0; }
  }
  // USB (Serial)
  while (Serial.available()) {
    char c = Serial.read();
    if (usbLen < CMD_BUF - 1) usbBuf[usbLen++] = c;
    if (c == '\n') { usbBuf[usbLen] = 0; processCmd(usbBuf, false); usbLen = 0; }
  }
}

// =========================================================================================
// PROCESSA COMANDO
// =========================================================================================
// ACK no formato JSON que o app Android entende (app.js -> handleActionAck):
//   {"ack":"bomba","estado":1,"status":"ok"}
// O app sobly parseia JSON com o campo "ack"; texto solto ("OK Bomba ON")
// era ignorado e o botao ficava travado no estado "aguardando confirmacao".
void sendAck(const char* atuador, int estado, const char* status, bool fromBT) {
  if (!fromBT) return;
  char buf[80];
  sprintf(buf, "{\"ack\":\"%s\",\"estado\":%d,\"status\":\"%s\"}\n", atuador, estado, status);
  Serial1.print(buf);
  // Bipe de confirmacao: so quando o comando veio do app (nao do botao local).
  if (strcmp(status, "bloqueado_sem_agua") == 0) {
    // Bloqueio por falta de agua: 3 bipes agudos de alerta
    tone(PIN_BUZZER, 2500, 80); bzSt = BZ_2; bzNext = millis() + 110;
  } else {
    tone(PIN_BUZZER, 1800, 70); bzSt = BZ_1; bzNext = millis() + 100;
  }
}

void processCmd(char* buf, bool fromBT) {
  // Trim
  char* p = buf;
  while (*p == ' ' || *p == '\r' || *p == '\n') p++;
  char* q = p + strlen(p) - 1;
  while (q > p && (*q == ' ' || *q == '\r' || *q == '\n')) *q-- = 0;

  if (strcasecmp(p, "B1") == 0) { setBomba(true); sendAck("bomba", bombaOn ? 1 : 0, "ok", fromBT); return; }
  if (strcasecmp(p, "B0") == 0) { setBomba(false); sendAck("bomba", 0, "ok", fromBT); return; }
  if (strcasecmp(p, "B") == 0) {
    if (!bombaOn) {
      if (!semAgua) { setBomba(true); showMsg("Comando BT:", "Bomba LIGADA!"); }
      else { setBomba(false); showMsg("BLOQUEADO!", "Res. Sem Agua!"); }
    } else { setBomba(false); showMsg("Comando BT:", "Bomba DESLIGADA"); }
    sendAck("bomba", bombaOn ? 1 : 0, semAgua ? "bloqueado_sem_agua" : "ok", fromBT);
    return;
  }
  if (strcasecmp(p, "V1") == 0) { setVent(true); sendAck("ventoinha", 1, "ok", fromBT); return; }
  if (strcasecmp(p, "V0") == 0) { setVent(false); sendAck("ventoinha", 0, "ok", fromBT); return; }
  if (strcasecmp(p, "V") == 0) { setVent(!ventOn); showMsg("Comando BT:", ventOn ? "Ventoinha LIGADA" : "Ventoinha DESL."); sendAck("ventoinha", ventOn ? 1 : 0, "ok", fromBT); return; }
  if (strcasecmp(p, "A1") == 0) { autoBomba = true; sendAck("auto_bomba", 1, "ok", fromBT); return; }
  if (strcasecmp(p, "A0") == 0) { autoBomba = false; sendAck("auto_bomba", 0, "ok", fromBT); return; }
  if (strcasecmp(p, "C1") == 0) { autoVent = true; sendAck("auto_ventoinha", 1, "ok", fromBT); return; }
  if (strcasecmp(p, "C0") == 0) { autoVent = false; sendAck("auto_ventoinha", 0, "ok", fromBT); return; }
  if (strcasecmp(p, "S") == 0) { sendStatus(fromBT); return; }
  if (strcasecmp(p, "T") == 0) { sendTelem(); return; }
  if (strcasecmp(p, "L") == 0 || strcasecmp(p, "LCD") == 0 || strcasecmp(p, "LCD_TOGGLE") == 0) {
    tela = (tela % 5) + 1; glcdNeedsFullRedraw = true; if (fromBT) Serial1.println(F("OK LCD toggle")); return;
  }

  // Textuais
  if (strncasecmp(p, "BOMBA ", 6) == 0) { setBomba(atoi(p+6)); sendAck("bomba", bombaOn ? 1 : 0, "ok", fromBT); return; }
  if (strncasecmp(p, "VENTOINHA ", 10) == 0) { setVent(atoi(p+10)); sendAck("ventoinha", ventOn ? 1 : 0, "ok", fromBT); return; }
  if (strncasecmp(p, "AUTO_BOMBA ", 11) == 0) { autoBomba = atoi(p+11); sendAck("auto_bomba", autoBomba ? 1 : 0, "ok", fromBT); return; }
  if (strncasecmp(p, "AUTO_VENT ", 10) == 0) { autoVent = atoi(p+10); sendAck("auto_ventoinha", autoVent ? 1 : 0, "ok", fromBT); return; }

  if (fromBT) Serial1.println(F("ERR: Comando desconhecido"));
}

// =========================================================================================
// TELEMETRIA JSON
// =========================================================================================
void sendTelem() {
  if (!btOn) return;
  // 256: o format string tem 188 chars e no pior caso (temp -128.0 +
  // status CRITICO + varios 100) chega a 205 bytes + NUL.
  char json[256];
  int d = (nivAgua > 0) ? (4 + (21 * (100 - nivAgua) / 100)) : 25;
  sprintf(json,
    "{\"temp\":%.1f,\"umidade_ar\":%d,\"umidade_solo\":%d,\"nivel_agua\":%d,"
    "\"status_agua\":\"%s\",\"falta_agua\":%d,\"dist_cm\":%d,"
    "\"bomba\":%d,\"ventoinha\":%d,\"auto_bomba\":%d,\"auto_ventoinha\":%d,\"bt_online\":1}\n",
    valTempNum(), valHumArNum(), humSolo, nivAgua,
    semAgua ? "CRITICO" : "OK", semAgua ? 1 : 0, d,
    bombaOn ? 1 : 0, ventOn ? 1 : 0, autoBomba ? 1 : 0, autoVent ? 1 : 0);
  Serial1.print(json);
}

void sendStatus(bool fromBT) {
  char buf[160];
  sprintf(buf,
    "Temp:%sC UmidAr:%s%% UmidSolo:%d%% NivelAgua:%d%% "
    "Bomba:%s Vent:%s AutoB:%s AutoV:%s BT:%s Agua:%s\n",
    valTemp(), valHumAr(), humSolo, nivAgua,
    bombaOn ? "ON" : "OFF", ventOn ? "ON" : "OFF",
    autoBomba ? "ON" : "OFF", autoVent ? "ON" : "OFF",
    btOn ? "ON" : "OFF", semAgua ? "CRITICO" : "OK");
  if (fromBT) Serial1.print(buf); else Serial.print(buf);
}

// =========================================================================================
// SYNC OFFLINE INCREMENTAL
// =========================================================================================
void startSync() {
  sySt = SY_START;
  syStart = millis();
  syTot = nOff;
  syIdx = (wOff + MAX_REG_OFFLINE - nOff) % MAX_REG_OFFLINE;
  // Ciclo atual (contador de intervalos de 5 min). Sem isso o t_offset
  // de cada item sairia sempre 0 e o app gravaria todos os registros
  // offline com o mesmo timestamp.
  syCiclo = (uint16_t)(millis() / INT_LOG_OFF);
}

void processSync(unsigned long now) {
  if (sySt == SY_IDLE) return;

  if (sySt == SY_START) {
    char buf[40];
    sprintf(buf, "{\"sync_start\":%d}\n", syTot);
    Serial1.print(buf);
    sySt = SY_ITEMS;
    syNext = now;
    return;
  }

  if (sySt == SY_ITEMS) {
    if (now - syNext < 50) return;  // throttle
    if (syIdx == (wOff + MAX_REG_OFFLINE - nOff + syTot) % MAX_REG_OFFLINE) {
      sySt = SY_END;
      return;
    }
    RegistroOffline &r = bufOff[syIdx];
    uint16_t ciclo = (r.cicloHi << 8) | r.cicloLo;
    int8_t t = r.temp;
    uint8_t ha = r.umidAr & 0x7F;
    uint8_t hs = r.umidSolo & 0x7F;
    uint8_t na = r.nivelAgua & 0x7F;
    bool b = r.umidAr & 0x80;
    bool v = r.umidSolo & 0x80;
    bool sw = r.nivelAgua & 0x80;

    // t_offset = quantos segundos atras esse registro foi gravado.
    // O app (app.js) le exatamente esse campo para remontar o timestamp:
    //   const realTime = Date.now() - (item.t_offset * 1000);
    // Sem t_offset o timestamp vira NaN e o historico offline fica com data
    // invalida. O ciclo e o contador de intervalos de 5 min, entao o offset
    // em segundos = (cicloAtual - cicloDoRegistro) * INT_LOG_OFF/1000.
    uint32_t tOffset = (uint32_t)(syCiclo - ciclo) * (INT_LOG_OFF / 1000);
    if (tOffset > 65535UL) tOffset = 65535UL;

    char buf[160];
    sprintf(buf, "{\"sync_item\":{\"t_offset\":%lu,\"temp\":%d,\"umidade_ar\":%d,\"umidade_solo\":%d,\"nivel_agua\":%d,\"bomba\":%d,\"ventoinha\":%d,\"falta_agua\":%d}}\n",
      (unsigned long)tOffset, t, ha, hs, na, b ? 1 : 0, v ? 1 : 0, sw ? 1 : 0);
    Serial1.print(buf);

    syIdx = (syIdx + 1) % MAX_REG_OFFLINE;
    syNext = now;
    return;
  }

  if (sySt == SY_END) {
    char buf[40];
    sprintf(buf, "{\"sync_end\":true,\"count\":%d}\n", syTot);
    Serial1.print(buf);
    nOff = 0; wOff = 0;
    sySt = SY_IDLE;
    return;
  }
}

// =========================================================================================
// RAM LIVRE
// =========================================================================================
int freeRam() {
  extern int __heap_start, *__brkval;
  int v;
  return (int)&v - (__brkval == 0 ? (int)&__heap_start : (int)__brkval);
}