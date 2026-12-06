#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AgroLink - gerador do DIAGRAMA REALISTA (estilo breadboard/foto)

Desenha os componentes como se fossem reais na protoboard:
- Arduino Mega 2560 (retangulo com pinos numerados nas duas laterais)
- GLCD JHD12864E (modulo retangular com pinos na lateral)
- HC-05 (modulo retangular pequeno com 6 pinos)
- DHT11 (cilindro azul com 3 pinos)
- HC-SR04 (modulo com dois "olhos" de ultrassom)
- Sensor de solo capacitivo (placa retangular com pino AOUT)
- Botao fisico (quadrado com 2 pernas)
- Rele da bomba (modulo 1 canal com 3 pinos IN/VCC/GND + bornes saida)
- Rele da ventoinha (mesmo)
- Buzzer (cilindro pequeno)
- Fonte 12V (bloco) -> bomba 12V e ventoinha 12V
- Fios coloridos ligando tudo
- Coluna de texto explicativo a direita (estilo "MAMUTE Eletronica")

Saida: docs/diagrama-realista-agrolink.svg (+ PNG via cairosvg)
"""

import os
import math

OUT_SVG = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       "diagrama-realista-agrolink.svg")

# ------------------------ PALETA ------------------------
BG       = "#fafafa"
INK      = "#111827"
MUTED    = "#6b7280"
WIRE_DIG = "#2563eb"   # azul - sinais digitais 5V
WIRE_ANL = "#ea580c"   # laranja - analogico
WIRE_SER = "#7c3aed"   # roxo - serial 3.3V
WIRE_PWR = "#dc2626"   # vermelho - 5V/12V
WIRE_GND = "#374151"   # cinza escuro - GND
WIRE_BUS = "#0891b2"   # cyan - barramento dados (8 linhas)
BOARD    = "#e5e7eb"   # cor da protoboard
COMP_BG  = "#ffffff"
COMP_STR = "#d1d5db"
TXT_SZ   = 11
TXT_SZ_SM = 9.5
SANS = "DejaVu Sans, Verdana, Arial, sans-serif"
MONO = "DejaVu Sans Mono, Consolas, Menlo, monospace"

W, H = 2000, 1450  # canvas maior para caber tudo com espaco

# ------------------------ HELPERS SVG ------------------------
def esc(s): return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

def txt(x, y, s, size=TXT_SZ, fill=INK, anchor="start", weight="400", family=MONO):
    return ('<text x="%.1f" y="%.1f" font-family="%s" font-size="%.1f" fill="%s" '
            'text-anchor="%s" font-weight="%s">%s</text>'
            % (x, y, family, size, fill, anchor, weight, esc(s)))

def rect(x, y, w, h, fill=COMP_BG, stroke=COMP_STR, rx=6, sw=1.5):
    return ('<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" rx="%.1f" fill="%s" '
            'stroke="%s" stroke-width="%.1f"/>' % (x, y, w, h, rx, fill, stroke, sw))

def line(x1, y1, x2, y2, color=INK, sw=2, cap="round", dash=None):
    d = ' stroke-dasharray="%s"' % dash if dash else ""
    return ('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="%.1f" '
            'stroke-linecap="%s"%s/>' % (x1, y1, x2, y2, color, sw, cap, d))

def polyline(pts, color=INK, sw=2, fill="none"):
    s = " ".join("%.1f,%.1f" % p for p in pts)
    return '<polyline points="%s" fill="%s" stroke="%s" stroke-width="%.1f" stroke-linecap="round" stroke-linejoin="round"/>' % (s, fill, color, sw)

def circ(cx, cy, r, fill, stroke=None, sw=1):
    st = ' stroke="%s" stroke-width="%.1f"' % (stroke, sw) if stroke else ""
    return '<circle cx="%.1f" cy="%.1f" r="%.1f" fill="%s"%s/>' % (cx, cy, r, fill, st)

def path(d, color=INK, sw=2, fill="none"):
    return '<path d="%s" fill="%s" stroke="%s" stroke-width="%.1f" stroke-linecap="round" stroke-linejoin="round"/>' % (d, fill, color, sw)

def wire_path(x1, y1, x2, y2, color, sw=2.5, via=None):
    """Desenha fio com cotovelo (L-shape) opcional via ponto medio."""
    if via:
        return polyline([(x1, y1), via, (x2, y2)], color, sw)
    # roteamento simples: horizontal depois vertical
    mx = (x1 + x2) / 2
    return polyline([(x1, y1), (mx, y1), (mx, y2), (x2, y2)], color, sw)

# ------------------------ DESENHO DOS COMPONENTES ------------------------

def draw_mega(x, y):
    """Arduino Mega 2560 - corpo central com pinos nas duas laterais."""
    w, h = 340, 720
    parts = []
    # corpo
    parts.append(rect(x, y, w, h, "#1f2937", "#111827", 8, 2))
    parts.append(txt(x + w/2, y + 34, "ARDUINO MEGA 2560", 16, "#fbbf24", "middle", "700", SANS))
    parts.append(txt(x + w/2, y + 56, "ATmega2560  ·  8 KB RAM  ·  256 KB flash", 10, "#9ca3af", "middle", "400", SANS))
    parts.append(line(x + 20, y + 70, x + w - 20, y + 70, "#374151", 1))
    # USB e jack
    parts.append(rect(x + w - 45, y + 85, 35, 14, "#374151", "#1f2937", 3, 1))
    parts.append(txt(x + w - 27, y + 95, "USB", 8, "#9ca3af", "middle", "500", SANS))
    parts.append(rect(x + 10, y + 85, 35, 14, "#374151", "#1f2937", 3, 1))
    parts.append(txt(x + 27, y + 95, "JACK", 8, "#9ca3af", "middle", "500", SANS))
    # 5V / 3V3 / GND / RST labels topo
    parts.append(txt(x + 10, y + 108, "3V3 5V GND GND VIN", 9, "#9ca3af", "start", "400", MONO))
    # pinos laterais ESQUERDA (D0-D53, A0-A15) - so os que usamos
    # coordenadas y relativas ao topo do mega
    left_pins = [
        (0, 160, "D0", WIRE_BUS), (0, 190, "D1", WIRE_BUS), (0, 220, "D2", WIRE_BUS),
        (0, 250, "D3", WIRE_BUS), (0, 280, "D4", WIRE_BUS), (0, 310, "D5", WIRE_BUS),
        (0, 340, "D6", WIRE_BUS), (0, 370, "D7", WIRE_BUS),
        (0, 400, "D8", WIRE_DIG),   # HC-05 STATE
        (0, 430, "D9", WIRE_DIG),
        (0, 460, "D10", WIRE_DIG),  # RELE BOMBA
        (0, 490, "D11", WIRE_DIG),  # BUZZER
        (0, 520, "D12", WIRE_DIG),
        (0, 550, "D13", WIRE_DIG),  # RELE VENT
        (0, 580, "D14", WIRE_SER), (0, 610, "D15", WIRE_SER),  # TX3/RX3
        (0, 640, "D16", WIRE_SER), (0, 670, "D17", WIRE_SER),  # TX2/RX2
        (0, 700, "D18 TX1", WIRE_SER), (0, 730, "D19 RX1", WIRE_SER),
    ]
    # pinos A0-A15 na parte inferior esquerda
    analog_pins = [
        (0, 760, "A0", WIRE_ANL), (0, 790, "A1", WIRE_ANL),
        (0, 820, "A2", WIRE_ANL), (0, 850, "A3", WIRE_ANL),
    ]
    for ox, py, label, color in left_pins:
        px = x + ox
        parts.append(circ(px, y + py, 3, color))
        parts.append(txt(px + 8, y + py + 3.5, label, 9, INK, "start", "600", MONO))
    for ox, py, label, color in analog_pins:
        px = x + ox
        parts.append(circ(px, y + py, 3, color))
        parts.append(txt(px + 8, y + py + 3.5, label, 9, INK, "start", "600", MONO))

    # pinos DIREITA - so os que usamos (D22-D42 para GLCD)
    right_pins = [
        (w, 160, "D22", WIRE_BUS), (w, 190, "D24", WIRE_BUS), (w, 220, "D26", WIRE_BUS),
        (w, 250, "D28", WIRE_BUS), (w, 280, "D30", WIRE_BUS), (w, 310, "D32", WIRE_BUS),
        (w, 340, "D34", WIRE_BUS), (w, 370, "D36", WIRE_BUS),
        (w, 400, "D38", WIRE_DIG),  # RS
        (w, 430, "D40", WIRE_DIG),  # RW
        (w, 460, "D42", WIRE_DIG),  # EN
        (w, 490, "D44", WIRE_DIG), (w, 520, "D46", WIRE_DIG),
        (w, 550, "D48", WIRE_DIG), (w, 580, "D50", WIRE_DIG),
        (w, 610, "D52", WIRE_DIG), (w, 640, "D53", WIRE_DIG),
        (w, 670, "GND", WIRE_GND), (w, 700, "5V", WIRE_PWR),
    ]
    for ox, py, label, color in right_pins:
        px = x + ox
        parts.append(circ(px, y + py, 3, color))
        parts.append(txt(px - 8, y + py + 3.5, label, 9, INK, "end", "600", MONO))

    return parts


def draw_glcd(x, y):
    """GLCD JHD12864E (ST7920) - modulo retangular com pinos na lateral esquerda."""
    w, h = 220, 160
    parts = []
    parts.append(rect(x, y, w, h, "#111827", "#1f2937", 4, 2))
    # area do display (azul escuro)
    parts.append(rect(x + 10, y + 10, w - 20, h - 50, "#0f172a", "#1e293b", 2, 1))
    parts.append(txt(x + w/2, y + h/2 - 10, "128x64", 14, "#3b82f6", "middle", "700", SANS))
    parts.append(txt(x + w/2, y + h/2 + 12, "ST7920", 11, "#64748b", "middle", "400", SANS))
    # pinos na lateral esquerda (20 pinos)
    pin_names = ["VSS","VDD","VO","RS","RW","E","D0","D1","D2","D3","D4","D5","D6","D7",
                 "CS1","CS2","RST","VOUT","BLA","BLK"]
    for i, name in enumerate(pin_names):
        py = y + 14 + i * 7
        color = WIRE_BUS if name.startswith("D") else (WIRE_DIG if name in ("RS","RW","E") else WIRE_PWR if name in ("VDD","VSS") else MUTED)
        parts.append(circ(x - 3, py, 2.5, color))
        parts.append(txt(x - 8, py + 2.5, "%d" % (i+1), 7, MUTED, "end", "400", MONO))
        parts.append(txt(x - 10, py + 2.5, name, 7, INK, "end", "500", MONO))
    parts.append(txt(x + w/2, y + h + 18, "GLCD JHD12864E", 10, INK, "middle", "600", SANS))
    return parts


def draw_hc05(x, y):
    """HC-05 modulo Bluetooth - retangulo pequeno 6 pinos."""
    w, h = 90, 56
    parts = []
    parts.append(rect(x, y, w, h, "#1e3a5f", "#1e40af", 4, 1.5))
    parts.append(txt(x + w/2, y + 18, "HC-05", 12, "#60a5fa", "middle", "700", SANS))
    parts.append(txt(x + w/2, y + 34, "Bluetooth SPP", 8, "#93c5fd", "middle", "400", SANS))
    # pinos: EN, VCC, GND, TXD, RXD, STATE
    pins = [("EN", WIRE_DIG), ("VCC", WIRE_PWR), ("GND", WIRE_GND),
            ("TXD", WIRE_SER), ("RXD", WIRE_SER), ("STATE", WIRE_DIG)]
    for i, (name, color) in enumerate(pins):
        py = y + 8 + i * 8
        parts.append(circ(x - 3, py, 2.5, color))
        parts.append(txt(x - 8, py + 2.5, name, 7.5, INK, "end", "500", MONO))
    return parts


def draw_dht11(x, y):
    """DHT11 - cilindro azul com grade, 3 pinos."""
    w, h = 36, 50
    parts = []
    # corpo cilíndrico
    parts.append(rect(x, y, w, h, "#1e40af", "#1e3a5f", 18, 2))
    # grade (furos)
    for gx in range(3):
        for gy in range(5):
            parts.append(circ(x + 8 + gx*10, y + 8 + gy*9, 1.5, "#1e3a5f"))
    # pinos embaixo
    pins = [("VCC", WIRE_PWR), ("DATA", WIRE_DIG), ("GND", WIRE_GND)]
    for i, (name, color) in enumerate(pins):
        px = x + 6 + i * 12
        py = y + h
        parts.append(line(px, py, px, py + 12, color, 2))
        parts.append(circ(px, py + 12, 2.5, color))
        parts.append(txt(px, py + 22, name, 7, INK, "middle", "500", MONO))
    parts.append(txt(x + w/2, y + h + 38, "DHT11", 9, INK, "middle", "600", SANS))
    return parts


def draw_hcsr04(x, y):
    """HC-SR04 - modulo com dois 'olhos' (Tx/Rx ultrassom)."""
    w, h = 70, 40
    parts = []
    parts.append(rect(x, y, w, h, "#374151", "#1f2937", 4, 1.5))
    # dois transdutores (prateados)
    parts.append(circ(x + 18, y + h/2, 10, "#9ca3af", "#6b7280", 1.5))
    parts.append(txt(x + 18, y + h/2 + 3, "T", 10, "#374151", "middle", "700", SANS))
    parts.append(circ(x + w - 18, y + h/2, 10, "#9ca3af", "#6b7280", 1.5))
    parts.append(txt(x + w - 18, y + h/2 + 3, "R", 10, "#374151", "middle", "700", SANS))
    parts.append(txt(x + w/2, y + h/2 + 3, "HC-SR04", 8, "#d1d5db", "middle", "500", SANS))
    # pinos: VCC, TRIG, ECHO, GND
    pins = [("VCC", WIRE_PWR), ("TRIG", WIRE_DIG), ("ECHO", WIRE_DIG), ("GND", WIRE_GND)]
    for i, (name, color) in enumerate(pins):
        px = x + 6 + i * 16
        py = y + h
        parts.append(line(px, py, px, py + 10, color, 2))
        parts.append(circ(px, py + 10, 2.5, color))
        parts.append(txt(px, py + 20, name, 7, INK, "middle", "500", MONO))
    return parts


def draw_soil_sensor(x, y):
    """Sensor de solo capacitivo - placa retangular com pino AOUT."""
    w, h = 80, 40
    parts = []
    parts.append(rect(x, y, w, h, "#064e3b", "#065f46", 3, 1.5))
    parts.append(txt(x + w/2, y + h/2 - 4, "CAPACITIVE", 8, "#34d399", "middle", "700", SANS))
    parts.append(txt(x + w/2, y + h/2 + 8, "SOIL SENSOR", 8, "#34d399", "middle", "700", SANS))
    # pinos: VCC, GND, AOUT
    pins = [("VCC", WIRE_PWR), ("GND", WIRE_GND), ("AOUT", WIRE_ANL)]
    for i, (name, color) in enumerate(pins):
        px = x + 10 + i * 25
        py = y + h
        parts.append(line(px, py, px, py + 10, color, 2))
        parts.append(circ(px, py + 10, 2.5, color))
        parts.append(txt(px, py + 20, name, 7, INK, "middle", "500", MONO))
    return parts


def draw_button(x, y):
    """Botao fisico - quadrado com 2 pernas."""
    w = 28
    parts = []
    parts.append(rect(x, y, w, w, "#f59e0b", "#d97706", 4, 2))
    parts.append(txt(x + w/2, y + w/2 + 3, "BTN", 9, "#1f2937", "middle", "700", SANS))
    # duas pernas
    for px in [x + 6, x + w - 6]:
        py = y + w
        parts.append(line(px, py, px, py + 12, WIRE_DIG, 2))
        parts.append(circ(px, py + 12, 2.5, WIRE_DIG))
    parts.append(txt(x + w/2, y + w + 26, "D7 ↔ GND", 8, INK, "middle", "500", MONO))
    return parts


def draw_relay(x, y, title, pin_label):
    """Modulo rele 1 canal - caixa com 3 pinos controle + 2 bornes saida."""
    w, h = 90, 60
    parts = []
    parts.append(rect(x, y, w, h, "#1f2937", "#374151", 4, 1.5))
    parts.append(txt(x + w/2, y + 16, title, 9, "#fbbf24", "middle", "700", SANS))
    # pinos controle (esquerda): VCC, GND, IN
    for i, (name, color) in enumerate([("VCC", WIRE_PWR), ("GND", WIRE_GND), ("IN", WIRE_DIG)]):
        px = x - 3
        py = y + 10 + i * 15
        parts.append(circ(px, py, 2.5, color))
        parts.append(txt(px - 8, py + 2.5, name, 7.5, INK, "end", "500", MONO))
    # bornes saida (direita): COM, NO
    for i, (name, color) in enumerate([("COM", WIRE_PWR), ("NO", WIRE_PWR)]):
        px = x + w + 3
        py = y + 15 + i * 25
        parts.append(circ(px, py, 3.5, color))
        parts.append(txt(px + 8, py + 2.5, name, 7.5, INK, "start", "500", MONO))
    # label do pino Arduino
    parts.append(txt(x + w/2, y + h + 16, pin_label, 9, INK, "middle", "600", MONO))
    return parts


def draw_buzzer(x, y):
    """Buzzer passivo - cilindro pequeno."""
    w, h = 24, 28
    parts = []
    parts.append(rect(x, y, w, h, "#374151", "#1f2937", 12, 1.5))
    parts.append(circ(x + w/2, y + h/2, 6, "#1f2937"))
    parts.append(txt(x + w/2, y + h/2 + 2, "BZ", 7, "#fbbf24", "middle", "700", SANS))
    # pinos
    for i, (name, color) in enumerate([("+", WIRE_DIG), ("-", WIRE_GND)]):
        px = x + 4 + i * 16
        py = y + h
        parts.append(line(px, py, px, py + 10, color, 2))
        parts.append(circ(px, py + 10, 2.5, color))
    parts.append(txt(x + w/2, y + h + 24, "D11", 8, INK, "middle", "500", MONO))
    return parts


def draw_power12v(x, y):
    """Fonte 12V / bateria - bloco com + e -."""
    w, h = 80, 70
    parts = []
    parts.append(rect(x, y, w, h, "#7f1d1d", "#991b1b", 6, 2))
    parts.append(txt(x + w/2, y + 20, "FONTE 12V", 11, "#fca5a5", "middle", "700", SANS))
    parts.append(txt(x + w/2, y + 36, "ou Bateria", 9, "#fecaca", "middle", "400", SANS))
    # terminais
    parts.append(circ(x + w/2, y + h - 10, 5, "#fef2f2", "#dc2626", 2))
    parts.append(txt(x + w/2, y + h - 10 + 3, "+", 12, "#dc2626", "middle", "700", SANS))
    parts.append(circ(x + w/2, y + h + 8, 5, "#fef2f2", "#dc2626", 2))
    parts.append(txt(x + w/2, y + h + 8 + 3, "−", 12, "#dc2626", "middle", "700", SANS))
    return parts


def draw_load(x, y, name):
    """Carga 12V (bomba ou ventoinha) - motor simples."""
    w, h = 60, 50
    parts = []
    parts.append(rect(x, y, w, h, "#1f2937", "#374151", 4, 1.5))
    # simbolo motor
    parts.append(circ(x + w/2, y + h/2, 14, "#374151", "#6b7280", 1.5))
    parts.append(path("M %.1f %.1f L %.1f %.1f" % (x+w/2-8, y+h/2, x+w/2+8, y+h/2), "#fbbf24", 2))
    parts.append(path("M %.1f %.1f L %.1f %.1f" % (x+w/2, y+h/2-8, x+w/2, y+h/2+8), "#fbbf24", 2))
    parts.append(txt(x + w/2, y + h + 16, name, 9, INK, "middle", "600", SANS))
    # terminais
    parts.append(circ(x + w/2, y - 8, 3.5, WIRE_PWR))
    parts.append(circ(x + w/2, y + h + 8, 3.5, WIRE_GND))
    return parts


# ------------------------ ROTEAMENTO DOS FIOS ------------------------

def route_wires(apnd, comps):
    """
    comps = dict com centros dos componentes: {'mega': (cx,cy), 'glcd': (cx,cy), ...}
    Desenha fios entre pinos especificos.
    apnd = funcao s.append (para adicionar strings SVG na lista)
    """
    mx, my = comps['mega']
    # Mega -> GLCD (D22-D42 = barramento 8 bits + RS/RW/EN)
    gx, gy = comps['glcd']
    for i in range(11):  # 8 dados + 3 ctrl
        y1 = my + 160 + i * 30
        y2 = gy + 14 + i * 7
        color = WIRE_BUS if i < 8 else WIRE_DIG
        apnd(wire_path(mx + 340, y1, gx - 10, y2, color, 1.8))
    # Mega D4/D5 -> HC-SR04 TRIG/ECHO
    ux, uy = comps['hcsr04']
    apnd(wire_path(mx, my + 280, ux + 16, uy + 10, WIRE_DIG, 2))
    apnd(wire_path(mx, my + 310, ux + 54, uy + 10, WIRE_DIG, 2))
    # Mega D6 -> DHT11 DATA
    dx, dy = comps['dht11']
    apnd(wire_path(mx, my + 340, dx + 18, dy + 30, WIRE_DIG, 2))
    # Mega A0 -> Solo AOUT
    sx, sy = comps['soil']
    apnd(wire_path(mx, my + 760, sx + 55, sy + 50, WIRE_ANL, 2))
    # Mega D7 -> Botao
    bx, by = comps['btn']
    apnd(wire_path(mx, my + 400, bx + 14, by + 28, WIRE_DIG, 2))
    # Mega D10 -> Rele Bomba IN
    rbx, rby = comps['relay_bomba']
    apnd(wire_path(mx + 340, my + 460, rbx - 10, rby + 10, WIRE_DIG, 2))
    # Mega D13 -> Rele Vent IN
    rvx, rvy = comps['relay_vent']
    apnd(wire_path(mx + 340, my + 550, rvx - 10, rvy + 10, WIRE_DIG, 2))
    # Mega D11 -> Buzzer
    bzx, bzy = comps['buzzer']
    apnd(wire_path(mx + 340, my + 490, bzx + 12, bzy + 10, WIRE_DIG, 2))
    # Mega D18/D19 -> HC-05 RX/TX
    hx, hy = comps['hc05']
    apnd(wire_path(mx + 340, my + 700, hx + 90, hy + 32, WIRE_SER, 2))  # TX1 -> RXD
    apnd(wire_path(hx + 90, hy + 40, mx, my + 730, WIRE_SER, 2))        # TXD -> RX1
    # Mega D8 -> HC-05 STATE
    apnd(wire_path(mx, my + 400, hx - 10, hy + 48, WIRE_DIG, 2))
    # Alimentacao: 5V/GND do Mega para todos modulos (simplificado - barras)
    # 5V rail horizontal
    apnd(line(140, my + 100, mx + 340, my + 100, WIRE_PWR, 3))
    # GND rail
    apnd(line(140, my + 130, mx + 340, my + 130, WIRE_GND, 3))
    # Fonte 12V -> Rele Bomba COM/NO -> Bomba
    px, py = comps['pwr12']
    apnd(wire_path(px + 40, py + 60, rbx + 93, rby + 15, WIRE_PWR, 2.5))
    apnd(wire_path(rbx + 93, rby + 40, comps['bomba'][0] + 30, comps['bomba'][1] - 8, WIRE_PWR, 2.5))
    # Fonte 12V -> Rele Vent COM/NO -> Vent
    apnd(wire_path(px + 40, py + 68, rvx + 93, rvy + 15, WIRE_PWR, 2.5))
    apnd(wire_path(rvx + 93, rvy + 40, comps['vent'][0] + 30, comps['vent'][1] - 8, WIRE_PWR, 2.5))
    # GND comum
    apnd(line(px + 40, py + 80, 140, my + 130, WIRE_GND, 2.5))


# ------------------------ TEXTO EXPLICATIVO (COLUNA DIREITA) ------------------------

def draw_explanation(x, y):
    """Coluna de texto estilo MAMUTE Eletronica."""
    lines = [
        ("COMO FUNCIONA A LIGAÇÃO", True, 14, INK),
        ("", False, 0, INK),
        ("▸ Arduino Mega 2560 é o cérebro:", False, 11, INK),
        ("  lê sensores, aciona relés,", False, 11, INK),
        ("  mostra no GLCD e fala BT.", False, 11, INK),
        ("", False, 0, INK),
        ("▸ GLCD JHD12864E (ST7920):", False, 11, INK),
        ("  paralelo 8 bits → pinos", False, 11, INK),
        ("  D22–D36 (dados) + D38/40/42", False, 11, INK),
        ("  (RS/RW/EN). CS não usado.", False, 11, INK),
        ("", False, 0, INK),
        ("▸ HC-05 Bluetooth Classic (SPP):", False, 11, INK),
        ("  TX1 (D18) → divisor 1k/2k →", False, 11, INK),
        ("  RXD do HC-05 (3.3 V).", False, 11, INK),
        ("  TXD do HC-05 → RX1 (D19)", False, 11, INK),
        ("  direto (3.3 V = HIGH TTL).", False, 11, INK),
        ("", False, 0, INK),
        ("▸ HC-SR04 (nível água):", False, 11, INK),
        ("  TRIG no D4, ECHO no D5.", False, 11, INK),
        ("  Mede dist. → calcula %.", False, 11, INK),
        ("", False, 0, INK),
        ("▸ DHT11 (temp/umid ar):", False, 11, INK),
        ("  DATA no D6 + pull-up 10k.", False, 11, INK),
        ("", False, 0, INK),
        ("▸ Sensor solo capacitivo:", False, 11, INK),
        ("  AOUT no A0 (pino 54 do Mega).", False, 11, INK),
        ("  Menor valor = mais molhado.", False, 11, INK),
        ("", False, 0, INK),
        ("▸ Botão físico no D7:", False, 11, INK),
        ("  INPUT_PULLUP → GND.", False, 11, INK),
        ("  Toque curto = próxima tela.", False, 11, INK),
        ("", False, 0, INK),
        ("▸ Relé BOMBA (D10, ativo LOW):", False, 11, INK),
        ("  IN no D10. COM/NO → bomba", False, 11, INK),
        ("  12 V (fonte externa).", False, 11, INK),
        ("  TRAVA se reservat. ≤ 15%.", False, 11, INK),
        ("", False, 0, INK),
        ("▸ Relé VENTOINHA (D13, HIGH):", False, 11, INK),
        ("  IN no D13. COM/NO → vent.", False, 11, INK),
        ("  12 V (fonte externa).", False, 11, INK),
        ("", False, 0, INK),
        ("▸ Buzzer no D11:", False, 11, INK),
        ("  bipes de status, conexão", False, 11, INK),
        ("  e alarme nível crítico.", False, 11, INK),
        ("", False, 0, INK),
        ("▸ Alimentação:", False, 11, INK),
        ("  Mega: USB ou jack 7–12 V.", False, 11, INK),
        ("  5 V do Mega → VCC de todos", False, 11, INK),
        ("  módulos (GND comum).", False, 11, INK),
        ("  Bomba e ventoinha usam", False, 11, INK),
        ("  fonte 12 V separada nos", False, 11, INK),
        ("  contatos COM/NO dos relés.", False, 11, INK),
        ("", False, 0, INK),
        ("⚠ ATENÇÃO: no Mega 2560 o", False, 11, "#dc2626"),
        ("“A0” é o pino físico 54.", False, 11, "#dc2626"),
        ("O RS do GLCD usa o pino 38.", False, 11, "#dc2626"),
        ("Confira a montagem na proto!", False, 11, "#dc2626"),
    ]
    parts = []
    yy = y
    for text, bold, size, color in lines:
        if text == "":
            yy += 6
            continue
        w = "700" if bold else "400"
        parts.append(txt(x, yy, text, size, color, "start", w, SANS if bold else MONO))
        yy += size + 3
    # caixa ao redor
    box_h = yy - y + 10
    parts.insert(0, rect(x - 10, y - 8, 480, box_h, "#fefce8", "#fde047", 8, 1.5))
    return parts


# ------------------------ LEGENDA CORES ------------------------

def draw_legend(x, y):
    parts = []
    items = [
        (WIRE_DIG, "Sinal digital (5 V)"),
        (WIRE_ANL, "Sinal analógico"),
        (WIRE_SER, "Serial / 3.3 V"),
        (WIRE_PWR, "Alimentação 5 V / 12 V"),
        (WIRE_GND, "GND (comum)"),
        (WIRE_BUS, "Barramento dados (8 linhas)"),
    ]
    parts.append(txt(x, y, "LEGENDA", 13, INK, "start", "700", SANS))
    for i, (color, label) in enumerate(items):
        yy = y + 24 + i * 22
        parts.append(line(x, yy, x + 40, yy, color, 4))
        parts.append(txt(x + 50, yy + 4, label, 11, MUTED, "start", "400", SANS))
    return parts


# ------------------------ MAIN BUILD ------------------------

def build():
    s = []
    a = s.append
    ext = s.extend

    # fundo
    a('<rect width="%d" height="%d" fill="%s"/>' % (W, H, BG))
    # grade suave de protoboard (opcional)
    for gx in range(0, W, 50):
        a(line(gx, 0, gx, H, "#f3f4f6", 0.3))
    for gy in range(0, H, 50):
        a(line(0, gy, W, gy, "#f3f4f6", 0.3))

    # cabecalho
    a(txt(60, 50, "AGROLINK — Diagrama realista (estilo breadboard)", 26, INK, "start", "700", SANS))
    a(txt(60, 78, "Arduino Mega 2560  ·  GLCD JHD12864E  ·  HC-05  ·  HC-SR04  ·  DHT11  ·  Solo  ·  Relés  ·  Buzzer  ·  12 V", 13, MUTED, "start", "400", SANS))
    a(line(40, 96, W - 40, 96, LINE := "#d1d5db", 1))

    # ------------------------ POSICIONAMENTO DOS COMPONENTES ------------------------
    # Layout: Mega no centro-esquerda, GLCD direita cima, sensores esquerda,
    # relés/buzzer direita baixo, fonte 12V baixo centro, explicacao extrema direita

    # Mega
    mega_x, mega_y = 220, 160
    a_s = draw_mega(mega_x, mega_y)
    ext(a_s)

    # GLCD (acima dos reles, a direita do Mega)
    glcd_x, glcd_y = 680, 160
    a_s = draw_glcd(glcd_x, glcd_y)
    ext(a_s)

    # HC-05 (entre Mega e GLCD, mais baixo)
    hc05_x, hc05_y = 540, 420
    a_s = draw_hc05(hc05_x, hc05_y)
    ext(a_s)

    # DHT11 (esquerda do Mega)
    dht_x, dht_y = 60, 200
    a_s = draw_dht11(dht_x, dht_y)
    ext(a_s)

    # HC-SR04 (esquerda, abaixo DHT)
    hcsr_x, hcsr_y = 60, 300
    a_s = draw_hcsr04(hcsr_x, hcsr_y)
    ext(a_s)

    # Sensor solo (esquerda, abaixo HC-SR04)
    soil_x, soil_y = 60, 400
    a_s = draw_soil_sensor(soil_x, soil_y)
    ext(a_s)

    # Botao (esquerda, abaixo solo)
    btn_x, btn_y = 60, 500
    a_s = draw_button(btn_x, btn_y)
    ext(a_s)

    # Rele Bomba (direita, baixo)
    relay_b_x, relay_b_y = 680, 500
    a_s = draw_relay(relay_b_x, relay_b_y, "RELÉ BOMBA", "D10 (ativo LOW)")
    ext(a_s)

    # Rele Ventoinha (abaixo rele bomba)
    relay_v_x, relay_v_y = 680, 585
    a_s = draw_relay(relay_v_x, relay_v_y, "RELÉ VENT.", "D13 (ativo HIGH)")
    ext(a_s)

    # Buzzer (ao lado do rele vent)
    bz_x, bz_y = 820, 585
    a_s = draw_buzzer(bz_x, bz_y)
    ext(a_s)

    # Fonte 12V (centro baixo)
    pwr_x, pwr_y = 380, 700
    a_s = draw_power12v(pwr_x, pwr_y)
    ext(a_s)

    # Bomba 12V (direita da fonte)
    bomba_x, bomba_y = 560, 720
    a_s = draw_load(bomba_x, bomba_y, "BOMBA 12V")
    ext(a_s)

    # Ventoinha 12V (mais a direita)
    vent_x, vent_y = 700, 720
    a_s = draw_load(vent_x, vent_y, "VENT. 12V")
    ext(a_s)

    # ------------------------ FIOS ------------------------
    comps = {
        'mega': (mega_x, mega_y),
        'glcd': (glcd_x, glcd_y),
        'hc05': (hc05_x, hc05_y),
        'dht11': (dht_x, dht_y),
        'hcsr04': (hcsr_x, hcsr_y),
        'soil': (soil_x, soil_y),
        'btn': (btn_x, btn_y),
        'relay_bomba': (relay_b_x, relay_b_y),
        'relay_vent': (relay_v_x, relay_v_y),
        'buzzer': (bz_x, bz_y),
        'pwr12': (pwr_x, pwr_y),
        'bomba': (bomba_x, bomba_y),
        'vent': (vent_x, vent_y),
    }
    route_wires(a, comps)

    # ------------------------ EXPLICACAO (COLUNA DIREITA) ------------------------
    exp_x = 1200
    exp_y = 160
    a_s = draw_explanation(exp_x, exp_y)
    ext(a_s)

    # ------------------------ LEGENDA ------------------------
    leg_x, leg_y = 60, 920
    a_s = draw_legend(leg_x, leg_y)
    ext(a_s)

    # rodape
    a(txt(W - 60, H - 30, "Gerado por docs/gerar_diagrama_realista.py  ·  revise a pinagem após alterar o firmware",
        10, "#9ca3af", "end", "400", SANS))

    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" '
            'viewBox="0 0 %d %d">\n%s\n</svg>\n'
            % (W, H, W, H, "\n".join(s)))


if __name__ == "__main__":
    svg = build()
    with open(OUT_SVG, "w", encoding="utf-8") as f:
        f.write(svg)
    print("SVG gerado: %s (%d bytes)" % (OUT_SVG, len(svg)))