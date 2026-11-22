/*
 * =========================================================================================
 * HC-05 MODO AT - Arduino Uno
 * =========================================================================================
 * FÍSICO NECESSÁRIO:
 * 1. Desligue o Arduino (desconecte USB)
 * 2. Pino KEY (ou EN) do HC-05 -> 3.3V ou 5V (HIGH) ANTES de ligar
 *    - Módulos com botão: segure o botão ENQUANTO liga a alimentação
 *    - Módulos sem botão: jumper KEY/EN -> VCC
 * 3. Ligue o Arduino (USB)
 * 4. LED do HC-05 deve piscar LENTO (~2s) = MODO AT
 *    - Rápido = modo normal (dados)
 * 5. Abra Serial Monitor: 38400 baud, Both NL & CR
 * 6. Digite: AT -> deve responder OK
 *
 * PINOS:
 * HC-05 TX -> Pino 2 (RX SoftwareSerial)
 * HC-05 RX -> Pino 3 (TX SoftwareSerial) [USE DIVISOR DE TENSÃO 2k/3k!]
 * HC-05 KEY/EN -> 3.3V/5V (para entrar modo AT)
 * =========================================================================================
 */

#include <SoftwareSerial.h>

#define BT_RX 2   // HC-05 TX
#define BT_TX 3   // HC-05 RX (com divisor de tensão)

SoftwareSerial btSerial(BT_RX, BT_TX);

void setup() {
  Serial.begin(9600);
  btSerial.begin(9600);  // BAUD PADRÃO MODO AT = 38400

  Serial.println(F("=== HC-05 MODO AT ==="));
  Serial.println(F("LED piscando LENTO (~2s) = OK"));
  Serial.println(F("Baud: 38400, NL & CR"));
  Serial.println(F("Comandos:"));
  Serial.println(F("  AT           -> OK"));
  Serial.println(F("  AT+NAME?     -> nome atual"));
  Serial.println(F("  AT+NAME=X    -> define nome"));
  Serial.println(F("  AT+PSWD?     -> senha atual"));
  Serial.println(F("  AT+PSWD=X    -> define senha"));
  Serial.println(F("  AT+UART?     -> baud rate"));
  Serial.println(F("  AT+UART=9600,0,0 -> 9600,N,1"));
  Serial.println(F("  AT+ROLE?     -> 0=slave, 1=master"));
  Serial.println(F("  AT+ADDR?     -> endereço MAC"));
  Serial.println(F("  AT+VERSION?  -> firmware"));
  Serial.println(F("  AT+RESET     -> reinicia módulo"));
  Serial.println(F("  AT+ORGL      -> reset fábrica"));
  Serial.println(F("===================="));
}

void loop() {
  // HC-05 -> Serial Monitor
  if (btSerial.available()) {
    Serial.write(btSerial.read());
  }

  // Serial Monitor -> HC-05
  if (Serial.available()) {
    btSerial.write(Serial.read());
  }
}