#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AgroLink - gerador do esquema eletrico (Arduino Mega 2560 + GLCD JHD12864E + HC-05)

A pinagem vem do firmware estufa_arduino_mega/estufa_arduino_mega.ino.
Para atualizar o desenho apos mexer no firmware, edite as tabelas abaixo
(MEGA_LEFT / MEGA_RIGHT / blocos) e rode:

    python3 docs/gerar_esquema.py

Saida: docs/esquema-agrolink-mega.svg
"""

import os

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                   "esquema-agrolink-mega.svg")

# ---------------------------------------------------------------- paleta
BG    = "#ffffff"
INK   = "#0f172a"
MUTED = "#64748b"
LINE  = "#cbd5e1"
BLOCK = "#f8fafc"
SIG   = "#2563eb"   # sinal digital 5 V
ANL   = "#ea580c"   # analogico
SER   = "#7c3aed"   # serial / 3.3 V
P5V   = "#dc2626"
GND   = "#334155"
BUS   = "#0891b2"

SANS = "DejaVu Sans, Verdana, Arial, sans-serif"
MONO = "DejaVu Sans Mono, Consolas, Menlo, monospace"

W, H = 1800, 1380

# ---------------------------------------------------------------- helpers


def esc(s):
    return s.replace("&", "&").replace("<", "<").replace(">", ">")


def txt(x, y, s, size=13, fill=INK, anchor="start", weight="400", family=MONO):
    return ('<text x="%s" y="%s" font-family="%s" font-size="%s" fill="%s" '
            'text-anchor="%s" font-weight="%s">%s</text>'
            % (x, y, family, size, fill, anchor, weight, esc(s)))


def txt_mix(x, y, parts, size=13, anchor="start", family=MONO):
    """parts = [(texto, cor, peso), ...]"""
    spans = "".join('<tspan fill="%s" font-weight="%s">%s</tspan>' % (f, w, esc(t))
                    for t, f, w in parts)
    return ('<text x="%s" y="%s" font-family="%s" font-size="%s" '
            'text-anchor="%s">%s</text>' % (x, y, family, size, anchor, spans))


def rect(x, y, w, h, fill=BLOCK, stroke=LINE, rx=8, sw=1.5):
    return ('<rect x="%s" y="%s" width="%s" height="%s" rx="%s" fill="%s" '
            'stroke="%s" stroke-width="%s"/>' % (x, y, w, h, rx, fill, stroke, sw))


def line(x1, y1, x2, y2, color=LINE, sw=1.5, cap="round", dash=None):
    d = ' stroke-dasharray="%s"' % dash if dash else ""
    return ('<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s" '
            'stroke-linecap="%s"%s/>' % (x1, y1, x2, y2, color, sw, cap, d))


def circ(cx, cy, r, fill):
    return '<circle cx="%s" cy="%s" r="%s" fill="%s"/>' % (cx, cy, r, fill)


def comp_box(x, y, w, h, accent, title, sub, footer=None, foot_color=MUTED):
    """Caixa de modulo com barra de cor, titulo, subtitulo e rodape."""
    o = [rect(x, y, w, h)]
    o.append('<rect x="%s" y="%s" width="5" height="%s" rx="2.5" fill="%s"/>'
             % (x, y, h, accent))
    o.append(txt(x + 20, y + 27, title, 14, INK, weight="700", family=SANS))
    o.append(txt(x + 20, y + 46, sub, 11.5, MUTED, family=SANS))
    if footer:
        o.append(txt(x + 20, y + h - 13, footer, 11, foot_color, family=SANS))
    return o


def out_box(x, y, w, h, accent, title, pin_label, desc, footer, pin_y):
    """Caixa de saida (rele / buzzer) com o pino de comando ao lado."""
    o = [rect(x, y, w, h)]
    o.append('<rect x="%s" y="%s" width="5" height="%s" rx="2.5" fill="%s"/>'
             % (x, y, h, accent))
    o.append(txt(x + 20, y + 27, title, 14, INK, weight="700", family=SANS))
    o += pin_stub(x - 22, pin_y, x, accent, pin_label, x + 16)
    o.append(txt(x + 20, y + h - 34, desc, 11.5, MUTED, family=SANS))
    o.append(txt(x + 20, y + h - 13, footer, 11, MUTED, family=SANS))
    return o


def wire(x1, y1, x2, y2, color, sw=2.5):
    return line(x1, y1, x2, y2, color, sw)


def pin_stub(x1, y, x2, color, label=None, lx=None, anchor="start", size=11.5):
    """Pino do modulo: stub curto + nome (rotulo sempre DENTRO da caixa)."""
    o = [line(x1, y, x2, y, color, 2.5)]
    if label:
        o.append(txt(lx if lx is not None else x2 + 14, y + 4, label, size,
                     MUTED, anchor=anchor))
    return o


# ---------------------------------------------------------------- geometria
LX, LW = 140, 405           # coluna esquerda
MRX, MRW = 660, 440        # bloco Mega
RX, RW = 1180, 580         # coluna direita

MEGA_Y, MEGA_H = 160, 800

# (pino, funcao, y, cor do fio)
MEGA_LEFT = [
    ("D4",  "TRIG",   232, SIG),
    ("D5",  "ECHO",   272, SIG),
    ("D6",  "DHT",    382, SIG),
    ("D7",  "BTN",    492, SIG),
    ("A0",  "SOLO",   605, ANL),
    ("D8",  "STATE",  722, SIG),
    ("D18", "TX1",    772, SER),
    ("D19", "RX1",    822, SER),
]

MEGA_RIGHT = [
    ("D22", "D0", 232, BUS),
    ("D24", "D1", 262, BUS),
    ("D26", "D2", 292, BUS),
    ("D28", "D3", 322, BUS),
    ("D30", "D4", 352, BUS),
    ("D32", "D5", 382, BUS),
    ("D34", "D6", 412, BUS),
    ("D36", "D7", 442, BUS),
    ("D38", "RS", 472, SIG),
    ("D40", "RW", 502, SIG),
    ("D42", "EN", 532, SIG),
    ("D10", "BOMBA", 660, SIG),
    ("D13", "VENT",   795, SIG),
    ("D11", "BUZZ",  925, SIG),
]

GLCD_PINS = [
    ("D0", 232), ("D1", 262), ("D2", 292), ("D3", 322),
    ("D4", 352), ("D5", 382), ("D6", 412), ("D7", 442),
    ("RS", 472), ("RW", 502), ("EN", 532),
]


def build():
    s = []
    a = s.append

    # ---------------- fundo / cabecalho
    a('<rect width="%d" height="%d" fill="%s"/>' % (W, H, BG))
    a(txt(48, 56, "AGROLINK - Esquema eletrico", 30, INK, weight="700", family=SANS))
    a(txt(48, 82, "Arduino Mega 2560  ·  Display GLCD JHD12864E (ST7920)  ·  "
                  "Bluetooth HC-05 (SPP)  ·  sensores e atuadores da estufa",
          14, MUTED, family=SANS))
    a(txt(1752, 56, "estufa_arduino_mega.ino", 13, MUTED, anchor="end", family=MONO))
    a(txt(1752, 78, "biblioteca openGLCD  ·  protocolo 9600 baud + \\n", 13, MUTED,
          anchor="end", family=MONO))
    a(line(40, 104, 1760, 104, LINE, 1.5))

    # ---------------- fios (desenhados antes das caixas = ficam por baixo)
    left_map = [
        (232, SIG),    # HC-SR04 TRIG  -> D4
        (272, SIG),    # HC-SR04 ECHO  -> D5
        (382, SIG),    # DHT11 DATA    -> D6
        (492, SIG),    # botao         -> D7
        (605, ANL),    # solo          -> A0
        (722, SIG),    # HC-05 STATE   -> D8
        (772, SER),    # Mega TX1 -> HC-05 RX
        (822, SER),    # HC-05 TX -> Mega RX1
    ]
    for y, c in left_map:
        a(wire(LX + LW + 22, y, MRX, y, c))

    right_map = [
        (232, BUS), (262, BUS), (292, BUS), (322, BUS),
        (352, BUS), (382, BUS), (412, BUS), (442, BUS),
        (472, SIG), (502, SIG), (532, SIG),
        (660, SIG),   # bomba
        (795, SIG),   # ventoinha
        (925, SIG),   # buzzer
    ]
    for y, c in right_map:
        a(wire(MRX + MRW, y, RX - 22, y, c))

    # ---------------- bloco Mega 2560
    a(rect(MRX, MEGA_Y, MRW, MEGA_H, "#eef4fb", "#93b4d6", 10, 2))
    a(txt(MRX + 22, MEGA_Y + 34, "ARDUINO MEGA 2560", 20, "#0e4a7a",
          weight="700", family=SANS))
    a(txt(MRX + 22, MEGA_Y + 54, "ATmega2560  ·  8 KB RAM  ·  256 KB flash",
          12, "#5b7c9d", family=SANS))
    a(line(MRX + 22, MEGA_Y + 68, MRX + MRW - 22, MEGA_Y + 68, "#c7dcef", 1.5))
    a(line(880, MEGA_Y + 84, 880, MEGA_Y + MEGA_H - 56, "#c7dcef", 1.2, dash="5 7"))

    # pinos da esquerda (rotulo DENTRO do bloco, encostado no pino)
    for name, func, y, c in MEGA_LEFT:
        a(circ(MRX, y, 3.5, c))
        a(txt_mix(MRX + 12, y + 4, [(name, INK, "700"), ("  " + func, MUTED, "400")],
                  12.5, anchor="start"))
    # pinos da direita: rotulo simples (so o numero do pino).
    # A funcao ja aparece nas caixas e na tabela de mapeamento do GLCD.
    # Obs.: nao usar dois <tspan> com text-anchor="end" - alguns renderizadores
    # ancoreiam cada tspan separadamente e o texto fica sobreposto.
    for name, func, y, c in MEGA_RIGHT:
        a(circ(MRX + MRW, y, 3.5, c))
        a(txt(MRX + MRW - 14, y + 4, name, 12.5, INK, anchor="end", weight="700"))

    a(txt(MRX + 22, MEGA_Y + MEGA_H - 22,
          "Alimentacao: USB ou jack 7-12 V  ·  saidas 5V e 3V3 disponiveis",
          12, "#5b7c9d", family=SANS))

    # ---------------- coluna esquerda
    s += comp_box(LX, 165, LW, 140, SIG, "HC-SR04 - Ultrassonico",
                  "Mede o nivel d'agua do reservatorio (distancia em cm)",
                  "VCC: 5 V      GND: GND")
    s += pin_stub(LX + LW, 232, LX + LW + 22, SIG, "TRIG", LX + LW - 12, anchor="end")
    s += pin_stub(LX + LW, 272, LX + LW + 22, SIG, "ECHO", LX + LW - 12, anchor="end")

    s += comp_box(LX, 330, LW, 95, SIG, "DHT11 - Temperatura / umidade do ar",
                  "Leitura digital de 1 fio", "VCC: 5 V      GND: GND")
    s += pin_stub(LX + LW, 382, LX + LW + 22, SIG, "DATA", LX + LW - 12, anchor="end")

    s += comp_box(LX, 450, LW, 85, SIG, "BOTAO FISICO",
                  "Troca de tela · toque curto = proxima tela",
                  "Pino ↔ GND · INPUT_PULLUP (ativo LOW)")
    s += pin_stub(LX + LW, 492, LX + LW + 22, SIG, "SINAL", LX + LW - 12, anchor="end")

    s += comp_box(LX, 560, LW, 90, ANL, "SENSOR DE SOLO CAPACITIVO",
                  "Higrometro · menor valor = mais molhado",
                  "VCC: 5 V      GND: GND")
    s += pin_stub(LX + LW, 605, LX + LW + 22, ANL, "AOUT", LX + LW - 12, anchor="end")

    s += comp_box(LX, 680, LW, 180, SER, "HC-05 - Bluetooth Classico (SPP)",
                  "Pareia com o app Android com.agrolink.estufa",
                  "VCC: 5 V      GND: GND      STATE: HIGH = conectado")
    s += pin_stub(LX + LW, 722, LX + LW + 22, SIG, "STATE", LX + LW - 12, anchor="end")
    s += pin_stub(LX + LW, 772, LX + LW + 22, SER, "RX", LX + LW - 12, anchor="end")
    s += pin_stub(LX + LW, 822, LX + LW + 22, SER, "TX", LX + LW - 12, anchor="end")

    # ---------------- coluna direita
    s += comp_box(RX, 165, RW, 420, BUS, "GLCD JHD12864E 128x64 (ST7920)",
                  "Display do firmware · modo paralelo de 8 bits · biblioteca openGLCD")
    for nm, y in GLCD_PINS:
        a(circ(RX, y, 3.5, BUS if nm.startswith("D") else SIG))
        s += pin_stub(RX - 22, y, RX, BUS if nm.startswith("D") else SIG,
                      nm, RX + 14)
    a(txt(RX + 20, 570, "VCC: 5 V      GND: GND      RST: 5 V      CS: nao usado",
          11.5, MUTED, family=SANS))

    # tabela de mapeamento Mega <-> GLCD
    tx, ty = RX + 300, 232
    a(txt(tx, ty, "Pino Mega  →  pino GLCD", 12.5, INK, weight="700", family=SANS))
    a(line(tx, ty + 9, RX + RW - 20, ty + 9, LINE, 1.2))
    mapa = [("22", "D0"), ("24", "D1"), ("26", "D2"), ("28", "D3"),
            ("30", "D4"), ("32", "D5"), ("34", "D6"), ("36", "D7"),
            ("38", "RS"), ("40", "RW"), ("42", "EN")]
    for i, (mp, gp) in enumerate(mapa):
        col = 0 if i < 6 else 1
        row = i if i < 6 else i - 6
        x = tx + col * 128
        y = ty + 28 + row * 19
        a(txt_mix(x, y, [(mp, INK, "700"), ("  →  ", MUTED, "400"),
                         (gp, BUS if gp.startswith("D") else SIG, "700")], 12))

    s += out_box(RX, 605, RW, 115, SIG, "RELE DA BOMBA  (D10 - ativo LOW)",
                 "IN", "Relé modular: LOW no pino 10 = bomba ligada",
                 "Contato COM/NO → bomba 12 V (fonte externa)", 660)

    s += out_box(RX, 740, RW, 115, SIG, "RELE DA VENTOINHA  (D13 - ativo HIGH)",
                 "IN", "Relé modular: HIGH no pino 13 = ventoinha ligada",
                 "Contato COM/NO → ventoinha 12 V (fonte externa)", 795)

    s += out_box(RX, 875, RW, 100, SIG, "BUZZER  (D11)",
                 "IN", "Alarme sonoro · bipes de conexão, status e nível crítico",
                 "VCC: 5 V      GND: GND", 925)

    # ---------------- rodape: alimentacao
    ax, ay, aw, ah = 140, 1000, 790, 215
    a(rect(ax, ay, aw, ah))
    a(txt(ax + 20, ay + 28, "ALIMENTACAO E COMUM", 14, INK, weight="700", family=SANS))
    a(line(ax + 20, ay + 38, ax + aw - 20, ay + 38, LINE, 1.2))
    alim = [
        ("5 V do Mega", "→ VCC de HC-SR04, DHT11, sensor de solo, GLCD, HC-05, relés e buzzer"),
        ("GND do Mega", "→ GND de todos os módulos (GND comum a tudo)"),
        ("Botão", "→ uma perna no D7 e outra no GND (o pull-up interno do Mega faz o resto)"),
        ("HC-05", "→ VCC em 5 V; o módulo tem regulador interno e saida de 3.3 V"),
        ("Cargas 12 V", "→ bomba e ventoinha usam fonte externa: 12 V+ no COM, NO na carga"),
        ("Mega", "→ alimentado por USB ou pelo jack (7–12 V)"),
    ]
    for i, (k, v) in enumerate(alim):
        y = ay + 60 + i * 25
        a(txt(ax + 22, y, "•", 13, MUTED))
        a(txt_mix(ax + 40, y, [(k + "  ", INK, "700"), (v, MUTED, "400")], 12))

    # ---------------- rodape: observacoes
    ox, oy, ow, oh = 950, 1000, 810, 215
    a(rect(ox, oy, ow, oh))
    a(txt(ox + 20, oy + 28, "CUIDADOS E DETALHES", 14, INK, weight="700", family=SANS))
    a(line(ox + 20, oy + 38, ox + ow - 20, oy + 38, LINE, 1.2))
    obs = [
        ("HC-05 RX", "recebe do TX1 (pino 18) por divisor de tensão 1 kΩ / 2 kΩ — o RX do HC-05 é 3.3 V"),
        ("HC-05 TX", "vai direto ao RX1 (pino 19): 3.3 V já é lido como HIGH (entradas em modo TTL)"),
        ("GLCD", "RST fixado em 5 V, CS não usado (paralelo 8 bits); backlight por 10 kΩ → VCC"),
        ("ATENÇÃO", "no Mega 2560 o “A0” é o pino 54: o solo usa o 54 e o RS do GLCD usa o 38 — confira a montagem"),
        ("Pinos do GLCD", "ficam configurados em avrglcd.h da biblioteca openGLCD"),
        ("Protocolo", "SPP/RFCOMM, 9600 baud, comandos terminados em \\n (B1/B0, V1/V0, A1/A0, S, T)"),
    ]
    for i, (k, v) in enumerate(obs):
        y = oy + 60 + i * 25
        a(txt(ox + 22, y, "•", 13, MUTED))
        a(txt_mix(ox + 40, y, [(k + "  ", INK, "700"), (v, MUTED, "400")], 12))

    # ---------------- legenda
    lx, ly, lw, lh = 140, 1235, 1620, 110
    a(rect(lx, ly, lw, lh))
    a(txt(lx + 20, ly + 28, "LEGENDA", 13, INK, weight="700", family=SANS))
    leg = [
        (175, SIG, "sinal digital (5 V)"),
        (430, ANL, "sinal analogico"),
        (660, SER, "serial / 3.3 V"),
        (880, P5V, "5 V"),
        (1030, GND, "GND"),
        (1200, BUS, "barramento de dados (8 linhas)"),
    ]
    for x, c, lab in leg:
        a(line(x, ly + 62, x + 34, ly + 62, c, 3.2))
        a(txt(x + 44, ly + 66, lab, 12, MUTED, family=SANS))

    a(txt(1760, 1362, "Documento gerado por docs/gerar_esquema.py · revise a pinagem "
                      "apos alterar o firmware", 11, "#94a3b8", anchor="end", family=SANS))

    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" '
            'viewBox="0 0 %d %d">\n%s\n</svg>\n'
            % (W, H, W, H, "\n".join(s)))


if __name__ == "__main__":
    svg = build()
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(svg)
    print("SVG gerado: %s (%d bytes)" % (OUT, len(svg)))
