/**
 * =========================================================================================
 * AGROLINK - APLICATIVO ANDROID OFICIAL DEFINITIVO
 * Script Principal: app.js
 * Comunicação: Bluetooth Clássico (Estufa Inteligente) + Sensor Ultrassônico + Sincronização Offline
 * =========================================================================================
 *
 * Funcionalidades:
 *  - Comunicação serial direta via Bluetooth Clássico (ponte nativa Android e modo simulador)
 *  - Sincronização em lote estilo smartwatch (Log Offline acumulado quando desconectado)
 *  - Monitoramento do Nível de Água em tempo real com Sensor Ultrassônico HC-SR04
 *  - Trava de segurança ativa: impede acionamento da bomba se o reservatório estiver crítico
 *  - Gerenciamento de múltiplas estufas com long press e menu de opções
 *  - Gráficos históricos locais via IndexedDB (visão Dia e Mês, com detecção de estufa offline)
 *  - Interface 100% livre de referências Wi-Fi/MQTT e classificações de frutas
 * =========================================================================================
 */

(function () {
  'use strict';

  // Chaves de Armazenamento Local
  const STORAGE_KEYS = {
    GREENHOUSES: 'agrolink_estufas_v3',
    ACTIVE_GREENHOUSE: 'agrolink_active_greenhouse_v3',
    HISTORY_PREFIX: 'agrolink_history_v3_',
    NOTIFICATIONS: 'agrolink_notifications_v3',
    LAST_BT_DEVICE: 'agrolink_last_bt_device'
  };

  // Estufas Padrão de Inicialização
  const DEFAULT_GREENHOUSES = [
    {
      id: 'estufa_01',
      nome: 'Estufa 1 (Principal)',
      icon: 'tomato', // Ícone personalizado: tomate
      online: false,
      telemetria: {
        temp: 24.5,
        umidade_ar: 68,
        umidade_solo: 72,
        nivel_agua: 85,
        dist_cm: 7,
        status_agua: 'OK',
        bomba: 0,
        ventoinha: 0,
        auto_bomba: 1,
        auto_ventoinha: 1
      }
    },
    {
      id: 'estufa_02',
      nome: 'Estufa 2 (Secundária)',
      icon: 'pepper', // Ícone personalizado: pimentão
      online: false,
      telemetria: {
        temp: 23.0,
        umidade_ar: 70,
        umidade_solo: 65,
        nivel_agua: 78,
        dist_cm: 9,
        status_agua: 'OK',
        bomba: 0,
        ventoinha: 0,
        auto_bomba: 1,
        auto_ventoinha: 1
      }
    }
  ];

  // Ícone genérico de estufa (sem legume específico)
  const GREENHOUSE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V9"/><path d="M15 22V9"/><path d="M12 22V14"/></svg>`;

  // Estado Central da Aplicação
  const state = {
    greenhouses: [],
    activeGreenhouseId: null,
    selectedOptionGreenhouseId: null,

    // Conexão Bluetooth (Estufa Inteligente)
    bluetooth: {
      connected: false,
      isSyncing: false,
      connectedDeviceName: null,
      connectedDeviceAddress: null,
      syncTotal: 0,
      syncCount: 0,
      pairedDevices: []
    },

    // Controle de espera por confirmação de comando (estado intermediário piscando)
    pendingAck: {
      bomba: { waiting: false, timer: null, targetState: null },
      ventoinha: { waiting: false, timer: null, targetState: null },
      auto_bomba: { waiting: false, timer: null, targetState: null },
      auto_ventoinha: { waiting: false, timer: null, targetState: null }
    },

    // Dedup de leituras: evita gravar duas vezes o mesmo timestamp (ex.: sync_item repetido)
    lastSavedTimestamp: {},

    // Controle do Gráfico Histórico
    currentGraphMetric: 'temp', // 'temp', 'hum', 'soil'
    currentGraphFilter: 'day',  // 'day', 'month'
    chartRenderedPoints: [],    // Pontos ativos desenhados no canvas {t, val, x, y}
    chartGaps: [],              // Lacunas detectadas de períodos offline
    historyCache: {},           // Cache em memória de histórico por estufa

    // Notificações
    notifications: []
  };

  // Referências dos Elementos do DOM
  const dom = {
    // Header & Navegação
    btnBrandHome: document.getElementById('btnBrandHome'),
    headerSubtitle: document.getElementById('headerSubtitle'),
    headerBtFloating: document.getElementById('headerBtFloating'),
    headerBtFloatingText: document.getElementById('headerBtFloatingText'),
    btnAddGreenhouse: document.getElementById('btnAddGreenhouse'),
    btnOpenTutorial: document.getElementById('btnOpenTutorial'),
    btnOpenNotifications: document.getElementById('btnOpenNotifications'),
    notificationBadge: document.getElementById('notificationBadge'),

    // Visões
    viewGreenhousesList: document.getElementById('viewGreenhousesList'),
    viewGreenhouseDetail: document.getElementById('viewGreenhouseDetail'),
    greenhousesGrid: document.getElementById('greenhousesGrid'),
    onlineCountBadge: document.getElementById('onlineCountBadge'),

    // Detalhes da Estufa
    btnBackToList: document.getElementById('btnBackToList'),
    activeGreenhouseName: document.getElementById('activeGreenhouseName'),
    activeGreenhouseId: document.getElementById('activeGreenhouseId'),
    detailAvatarBox: document.getElementById('detailAvatarBox'),
    detailStatusBadge: document.getElementById('detailStatusBadge'),
    detailStatusDot: document.getElementById('detailStatusDot'),
    detailStatusText: document.getElementById('detailStatusText'),

    // Card de Conexão Bluetooth (Estufa Inteligente)
    btActionCard: document.getElementById('btActionCard'),
    detailBtStatus: document.getElementById('detailBtStatus'),
    btIconBadge: document.getElementById('btIconBadge'),
    btCardTitle: document.getElementById('btCardTitle'),
    btCardSubtitle: document.getElementById('btCardSubtitle'),
    btnToggleConnection: document.getElementById('btnToggleConnection'),
    btnConnectionLabel: document.getElementById('btnConnectionLabel'),
    btnManualSync: document.getElementById('btnManualSync'),

    // Banner de Sincronização Offline
    syncBanner: document.getElementById('syncBanner'),
    syncProgressText: document.getElementById('syncProgressText'),

    // Solo & Bomba
    cardSoilMetric: document.getElementById('cardSoilMetric'),
    valSoil: document.getElementById('valSoil'),
    badgeSoil: document.getElementById('badgeSoil'),
    soilBarFill: document.getElementById('soilBarFill'),
    blockPump: document.getElementById('blockPump'),
    pumpStateBadge: document.getElementById('pumpStateBadge'),
    pumpWaitingText: document.getElementById('pumpWaitingText'),
    switchAutoPump: document.getElementById('switchAutoPump'),
    pumpSafetyBanner: document.getElementById('pumpSafetyBanner'),

    // Clima & Ventoinha
    cardTempMetric: document.getElementById('cardTempMetric'),
    valTemp: document.getElementById('valTemp'),
    badgeTemp: document.getElementById('badgeTemp'),
    cardHumMetric: document.getElementById('cardHumMetric'),
    valHum: document.getElementById('valHum'),
    badgeHum: document.getElementById('badgeHum'),
    blockFan: document.getElementById('blockFan'),
    fanStateBadge: document.getElementById('fanStateBadge'),
    fanWaitingText: document.getElementById('fanWaitingText'),
    switchAutoFan: document.getElementById('switchAutoFan'),

    // Reservatório de Água (Sensor Ultrassônico HC-SR04)
    valWaterPercent: document.getElementById('valWaterPercent'),
    valWaterDist: document.getElementById('valWaterDist'),
    valWaterLevel: document.getElementById('valWaterLevel'),
    valWaterIdeal: document.getElementById('valWaterIdeal'),
    waterLevelDesc: document.getElementById('waterLevelDesc'),
    waterVisualTank: document.getElementById('waterVisualTank'),
    waterTankLiquid: document.getElementById('waterTankLiquid'),

    // Modal de Dispositivos Bluetooth (Estufa Inteligente)
    modalBluetoothDevices: document.getElementById('modalBluetoothDevices'),
    btDevicesList: document.getElementById('btDevicesList'),
    btnCloseBtModal: document.getElementById('btnCloseBtModal'),
    btnCancelBtModal: document.getElementById('btnCancelBtModal'),
    btnRefreshBtDevices: document.getElementById('btnRefreshBtDevices'),

    // Modais e Bottom Sheet
    modalGreenhouseOptions: document.getElementById('modalGreenhouseOptions'),
    optionsSheetTitle: document.getElementById('optionsSheetTitle'),
    optionsSheetSubtitle: document.getElementById('optionsSheetSubtitle'),
    btnSheetOpen: document.getElementById('btnSheetOpen'),
    btnSheetEdit: document.getElementById('btnSheetEdit'),
    btnSheetDelete: document.getElementById('btnSheetDelete'),
    btnSheetCancel: document.getElementById('btnSheetCancel'),

    modalEditGreenhouse: document.getElementById('modalEditGreenhouse'),
    inputEditGreenhouseName: document.getElementById('inputEditGreenhouseName'),
    btnCloseEditModal: document.getElementById('btnCloseEditModal'),
    btnCancelEditModal: document.getElementById('btnCancelEditModal'),
    btnSaveEditModal: document.getElementById('btnSaveEditModal'),
    btnPickBtDeviceEdit: document.getElementById('btnPickBtDeviceEdit'),
    btDeviceSelectedEdit: document.getElementById('btDeviceSelectedEdit'),

    modalConfirmDelete: document.getElementById('modalConfirmDelete'),
    deleteConfirmText: document.getElementById('deleteConfirmText'),
    btnCloseDeleteModal: document.getElementById('btnCloseDeleteModal'),
    btnCancelDeleteModal: document.getElementById('btnCancelDeleteModal'),
    btnConfirmDeleteModal: document.getElementById('btnConfirmDeleteModal'),

    modalHistoricalGraph: document.getElementById('modalHistoricalGraph'),
    graphHeaderIcon: document.getElementById('graphHeaderIcon'),
    graphModalTitle: document.getElementById('graphModalTitle'),
    btnCloseGraph: document.getElementById('btnCloseGraph'),
    btnFilterDay: document.getElementById('btnFilterDay'),
    btnFilterMonth: document.getElementById('btnFilterMonth'),
    graphStatMin: document.getElementById('graphStatMin'),
    graphStatAvg: document.getElementById('graphStatAvg'),
    graphStatMax: document.getElementById('graphStatMax'),
    graphStatCompliance: document.getElementById('graphStatCompliance'),
    chartTooltip: document.getElementById('chartTooltip'),
    historicalChartCanvas: document.getElementById('historicalChartCanvas'),
    graphCurrentNumber: document.getElementById('graphCurrentNumber'),
    graphCurrentUnit: document.getElementById('graphCurrentUnit'),
    graphCurrentTime: document.getElementById('graphCurrentTime'),
    graphStatIdealRange: document.getElementById('graphStatIdealRange'),

    modalTutorial: document.getElementById('modalTutorial'),
    btnCloseTutorial: document.getElementById('btnCloseTutorial'),
    btnGotItTutorial: document.getElementById('btnGotItTutorial'),

    modalAddGreenhouse: document.getElementById('modalAddGreenhouse'),
    btnCloseAddModal: document.getElementById('btnCloseAddModal'),
    btnCancelAddModal: document.getElementById('btnCancelAddModal'),
    btnSaveGreenhouse: document.getElementById('btnSaveGreenhouse'),
    inputGreenhouseName: document.getElementById('inputGreenhouseName'),
    inputGreenhouseId: document.getElementById('inputGreenhouseId'),
    btnPickBtDeviceAdd: document.getElementById('btnPickBtDeviceAdd'),
    btDeviceSelectedAdd: document.getElementById('btDeviceSelectedAdd'),

    modalNotifications: document.getElementById('modalNotifications'),
    btnCloseNotifications: document.getElementById('btnCloseNotifications'),
    btnClearNotifications: document.getElementById('btnClearNotifications'),
    notificationsList: document.getElementById('notificationsList'),

    toastContainer: document.getElementById('toastContainer')
  };

  // =========================================================================================
  // GESTÃO DE ESTUFAS (STORAGE & MEMÓRIA)
  // =========================================================================================

  function loadGreenhouses() {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.GREENHOUSES);
      if (stored) {
        state.greenhouses = JSON.parse(stored);
      } else {
        state.greenhouses = JSON.parse(JSON.stringify(DEFAULT_GREENHOUSES));
        saveGreenhouses();
      }
    } catch (e) {
      console.warn('Erro ao carregar estufas:', e);
      state.greenhouses = JSON.parse(JSON.stringify(DEFAULT_GREENHOUSES));
    }

    const savedActive = localStorage.getItem(STORAGE_KEYS.ACTIVE_GREENHOUSE);
    if (savedActive && state.greenhouses.some(g => g.id === savedActive)) {
      state.activeGreenhouseId = savedActive;
    } else if (state.greenhouses.length > 0) {
      state.activeGreenhouseId = state.greenhouses[0].id;
    }
  }

  function saveGreenhouses() {
    try {
      localStorage.setItem(STORAGE_KEYS.GREENHOUSES, JSON.stringify(state.greenhouses));
    } catch (e) {
      console.warn('Erro ao salvar estufas:', e);
    }
  }

  function getActiveGreenhouse() {
    return state.greenhouses.find(g => g.id === state.activeGreenhouseId) || null;
  }

  function getGreenhouseById(id) {
    return state.greenhouses.find(g => g.id === id) || null;
  }

  // =========================================================================================
  // SISTEMA DE TOASTS E NOTIFICAÇÕES VISUAIS
  // =========================================================================================

  function showToast(mensagem, tipo = 'info', duracaoMs = 3200) {
    if (!dom.toastContainer) return;
    const toast = document.createElement('div');
    toast.className = `toast-item ${tipo}`;

    const icon = (tipo === 'success') ? '✅' : (tipo === 'error' ? '⚠️' : 'ℹ️');
    toast.innerHTML = `
      <span class="toast-icon">${icon}</span>
      <span class="toast-msg">${mensagem}</span>
    `;

    dom.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('fade-out');
      setTimeout(() => toast.remove(), 300);
    }, duracaoMs);
  }

  function addNotification(titulo, mensagem, tipo = 'info') {
    const notif = {
      id: Date.now() + Math.random().toString(16).substring(2, 6),
      titulo,
      mensagem,
      tipo,
      horario: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    };

    state.notifications.unshift(notif);
    if (state.notifications.length > 30) state.notifications.pop();

    try {
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(state.notifications));
    } catch (e) {}

    renderNotificationsBadge();
    renderNotificationsList();
  }

  function renderNotificationsBadge() {
    if (!dom.notificationBadge) return;
    if (state.notifications.length > 0) {
      dom.notificationBadge.textContent = state.notifications.length;
      dom.notificationBadge.classList.remove('hidden');
    } else {
      dom.notificationBadge.classList.add('hidden');
    }
  }

  function renderNotificationsList() {
    if (!dom.notificationsList) return;
    if (state.notifications.length === 0) {
      dom.notificationsList.innerHTML = '<div class="empty-notif">Nenhum aviso no momento. Sua estufa está operando em parâmetros normais.</div>';
      return;
    }

    dom.notificationsList.innerHTML = state.notifications.map(n => `
      <div class="notif-item ${n.tipo}">
        <strong>${n.titulo}</strong>
        <span>${n.mensagem}</span>
        <small>${n.horario}</small>
      </div>
    `).join('');
  }

  // =========================================================================================
  // BANCO DE DADOS LOCAL ROBUSTO (INDEXEDDB COM RETENÇÃO PERSISTENTE E RESILIÊNCIA)
  // =========================================================================================

  const AgroLinkDB = {
    DB_NAME: 'AgroLink_IoT_DB',
    DB_VERSION: 1,
    STORE_NAME: 'telemetry_logs',
    db: null,

    init() {
      return new Promise((resolve) => {
        if (!window.indexedDB) {
          console.warn('[AgroLinkDB] IndexedDB não suportado. Usando modo de resiliência local.');
          return resolve(false);
        }

        try {
          const req = window.indexedDB.open(this.DB_NAME, this.DB_VERSION);

          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(this.STORE_NAME)) {
              const store = db.createObjectStore(this.STORE_NAME, { keyPath: 'id', autoIncrement: true });
              store.createIndex('greenhouse_id', 'greenhouse_id', { unique: false });
              store.createIndex('timestamp', 'timestamp', { unique: false });
              store.createIndex('gh_time', ['greenhouse_id', 'timestamp'], { unique: false });
            }
          };

          req.onsuccess = (e) => {
            this.db = e.target.result;
            this.purgeOldRecords(90); // Auto-expiração inteligente após 90 dias
            resolve(true);
          };

          req.onerror = (e) => {
            console.warn('[AgroLinkDB] Erro ao abrir IndexedDB:', e);
            resolve(false);
          };
        } catch (err) {
          console.warn('[AgroLinkDB] Exceção ao inicializar IndexedDB:', err);
          resolve(false);
        }
      });
    },

    saveReading(greenhouseId, telemetria) {
      if (!greenhouseId || !telemetria) return;
      const now = telemetria.timestamp || Date.now();

      // DEDUP: ignora leituras duplicadas (mesmo timestamp já persistido nesta estufa)
      if (state.lastSavedTimestamp[greenhouseId] === now) return;
      state.lastSavedTimestamp[greenhouseId] = now;

      const entry = {
        greenhouse_id: greenhouseId,
        timestamp: now,
        temp: parseFloat(telemetria.temp) || 0,
        hum: parseInt(telemetria.umidade_ar, 10) || 0,
        soil: parseInt(telemetria.umidade_solo, 10) || 0,
        water: parseInt(telemetria.nivel_agua, 10) || 0
      };

      // 1. Gravação no IndexedDB
      if (this.db) {
        try {
          const tx = this.db.transaction([this.STORE_NAME], 'readwrite');
          const store = tx.objectStore(this.STORE_NAME);
          store.add(entry);
        } catch (e) {
          console.warn('[AgroLinkDB] Erro ao persistir leitura no IndexedDB:', e);
        }
      }

      // 2. Cache em memória para resposta instantânea na UI
      if (!state.historyCache[greenhouseId]) {
        state.historyCache[greenhouseId] = [];
      }
      state.historyCache[greenhouseId].push({
        t: now,
        temp: entry.temp,
        hum: entry.hum,
        soil: entry.soil,
        water: entry.water
      });

      // Mantém ordenado por timestamp
      state.historyCache[greenhouseId].sort((a, b) => a.t - b.t);

      if (state.historyCache[greenhouseId].length > 4000) {
        state.historyCache[greenhouseId].shift();
      }

      // 3. Backup de snapshot recente no localStorage
      try {
        const recent = state.historyCache[greenhouseId].slice(-500);
        localStorage.setItem(STORAGE_KEYS.HISTORY_PREFIX + greenhouseId, JSON.stringify(recent));
      } catch (e) {}
    },

    async getHistory(greenhouseId, startTime, endTime) {
      // 1. Tenta recuperar do IndexedDB
      if (this.db) {
        try {
          const list = await new Promise((resolve) => {
            const tx = this.db.transaction([this.STORE_NAME], 'readonly');
            const store = tx.objectStore(this.STORE_NAME);
            const index = store.index('gh_time');
            const range = IDBKeyRange.bound([greenhouseId, startTime], [greenhouseId, endTime]);
            const req = index.getAll(range);

            req.onsuccess = () => {
              const res = (req.result || []).map(r => ({
                t: r.timestamp,
                temp: r.temp,
                hum: r.hum,
                soil: r.soil,
                water: r.water || 80
              }));
              resolve(res);
            };

            req.onerror = () => resolve([]);
          });

          if (list && list.length > 0) return list;
        } catch (e) {
          console.warn('[AgroLinkDB] Falha na consulta indexada do IndexedDB:', e);
        }
      }

      // 2. Fallback de cache em memória ou localStorage
      let cached = state.historyCache[greenhouseId];
      if (!cached || cached.length === 0) {
        try {
          const stored = localStorage.getItem(STORAGE_KEYS.HISTORY_PREFIX + greenhouseId);
          if (stored) {
            cached = JSON.parse(stored);
            state.historyCache[greenhouseId] = cached;
          }
        } catch (e) {}
      }

      if (Array.isArray(cached)) {
        return cached.filter(r => r.t >= startTime && r.t <= endTime);
      }
      return [];
    },

    purgeOldRecords(daysToKeep) {
      if (!this.db) return;
      try {
        const cutoff = Date.now() - (daysToKeep * 24 * 60 * 60 * 1000);
        const tx = this.db.transaction([this.STORE_NAME], 'readwrite');
        const store = tx.objectStore(this.STORE_NAME);
        const index = store.index('timestamp');
        const range = IDBKeyRange.upperBound(cutoff);
        const req = index.openCursor(range);

        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
      } catch (e) {}
    }
  };

  async function ensureSeedHistory(greenhouseId) {
    const now = Date.now();
    const thirtyDaysAgo = now - (30 * 24 * 60 * 60 * 1000);
    const existing = await AgroLinkDB.getHistory(greenhouseId, thirtyDaysAgo, now);
    if (existing && existing.length > 10) return existing;

    const seed = [];
    const oneDay = 24 * 60 * 60 * 1000;
    const interval = 25 * 60 * 1000; // a cada 25 minutos

    for (let t = thirtyDaysAgo; t <= now; t += interval) {
      const d = new Date(t);
      const hour = d.getHours();
      const daysAgo = Math.floor((now - t) / oneDay);

      // Simulação realista de lacunas offline (sem telemetria):
      // 1. Queda de energia há 2 dias atrás das 13h às 18h
      if (daysAgo === 2 && hour >= 13 && hour <= 18) continue;
      // 2. Estufa desligada na madrugada de ontem das 02h às 05h
      if (daysAgo === 1 && hour >= 2 && hour <= 5) continue;
      // 3. Estufa desligada hoje das 03h às 05h da madrugada
      if (daysAgo === 0 && hour >= 3 && hour <= 5) continue;

      // Variação agronômica diurna e noturna real:
      const dayCycle = Math.sin(((hour - 9) / 24) * 2 * Math.PI);
      const temp = +(24.2 + dayCycle * 3.5 + (Math.random() - 0.5) * 0.6).toFixed(1);
      const hum = Math.round(70 - dayCycle * 7 + (Math.random() - 0.5) * 3);
      const soil = Math.round(68 + Math.sin(t / (4 * 3600000)) * 6 + (Math.random() - 0.5) * 2);
      const water = Math.round(82 - (daysAgo * 0.5) + (Math.random() - 0.5) * 2);

      seed.push({ t, temp, hum, soil, water });
    }

    state.historyCache[greenhouseId] = seed;
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY_PREFIX + greenhouseId, JSON.stringify(seed.slice(-500)));
    } catch (e) {}

    if (AgroLinkDB.db) {
      try {
        const tx = AgroLinkDB.db.transaction([AgroLinkDB.STORE_NAME], 'readwrite');
        const store = tx.objectStore(AgroLinkDB.STORE_NAME);
        seed.forEach(item => {
          store.add({
            greenhouse_id: greenhouseId,
            timestamp: item.t,
            temp: item.temp,
            hum: item.hum,
            soil: item.soil,
            water: item.water
          });
        });
      } catch (e) {}
    }

    return seed;
  }

  // =========================================================================================
  // GERENCIADOR DE COMUNICAÇÃO BLUETOOTH CLÁSSICO (ESTUFA INTELIGENTE) & SINCRONIZAÇÃO OFFLINE
  // =========================================================================================

  const BluetoothManager = {
    isSimulator: false,
    simTimer: null,
    simOfflineData: [],

    init() {
      // Registra callbacks globais para o bridge nativo do Android
      window.onBluetoothDataReceived = (line) => {
        this.handleDataReceived(line);
      };

      window.onBluetoothStatusChanged = (status, details) => {
        this.handleStatusChanged(status, details);
      };

      if (window.AndroidBluetooth && window.AndroidBluetooth.isBluetoothSupported()) {
        console.log('[AgroLink BT] Ponte nativa AndroidBluetooth conectada.');
      } else {
        console.log('[AgroLink BT] Modo navegador web / simulador disponível.');
      }
    },

    openDevicePicker() {
      if (!dom.modalBluetoothDevices) {
        showToast('Interface de seleção de Bluetooth indisponível.', 'error');
        return;
      }
      dom.modalBluetoothDevices.classList.remove('hidden');
      this.refreshDeviceList();
    },

    openDevicePickerForGreenhouse(onSelect) {
      if (!dom.modalBluetoothDevices) {
        showToast('Interface de seleção de Bluetooth indisponível.', 'error');
        return;
      }
      // Armazena o callback de seleção para uso posterior
      this._greenhouseSelectCallback = onSelect;
      this._isGreenhouseSelectionMode = true;
      dom.modalBluetoothDevices.classList.remove('hidden');
      this.refreshDeviceListForGreenhouse();
    },

    closeDevicePicker() {
      this._isGreenhouseSelectionMode = false;
      this._greenhouseSelectCallback = null;
      if (dom.modalBluetoothDevices) dom.modalBluetoothDevices.classList.add('hidden');
    },

    refreshDeviceListForGreenhouse() {
      if (!dom.btDevicesList) return;
      dom.btDevicesList.innerHTML = '<div class="bt-device-loading">Procurando dispositivos pareados no celular...</div>';

      if (window.AndroidBluetooth && window.AndroidBluetooth.isBluetoothSupported()) {
        try {
          const raw = window.AndroidBluetooth.getPairedDevices();
          const list = JSON.parse(raw);
          state.bluetooth.pairedDevices = list;
          this.renderPairedDevicesForGreenhouse(list);
          return;
        } catch (e) {
          console.warn('Erro ao obter dispositivos pareados:', e);
        }
      }

      // Em ambiente de navegador web: lista dispositivo simulado
      dom.btDevicesList.innerHTML = `
        <div class="bt-device-item" role="button" id="simulatedDeviceItem">
          <div class="bt-device-meta">
            <strong>Estufa Inteligente AgroLink</strong>
            <small>98:D3:31:FD:A2:14 · Módulo Bluetooth SPP</small>
          </div>
          <button class="btn btn-primary btn-sm">Selecionar</button>
        </div>
      `;

      const simItem = document.getElementById('simulatedDeviceItem');
      if (simItem) {
        simItem.addEventListener('click', () => {
          if (this._greenhouseSelectCallback) {
            this._greenhouseSelectCallback({ address: '98:D3:31:FD:A2:14', name: 'Estufa AgroLink' });
            this.closeDevicePicker();
          }
        });
      }
    },

    renderPairedDevicesForGreenhouse(devices) {
      if (!dom.btDevicesList) return;
      if (!devices || devices.length === 0) {
        dom.btDevicesList.innerHTML = `
          <div class="bt-device-loading">
            Nenhum módulo Bluetooth pareado encontrado.<br/>
            <small style="color: #94a3b8;">Vá em Configurações > Bluetooth do seu celular, pareie com a <strong>Estufa Inteligente</strong> (PIN 1234 ou 0000) e volte aqui!</small>
          </div>
        `;
        return;
      }

      dom.btDevicesList.innerHTML = '';
      devices.forEach(dev => {
        const item = document.createElement('div');
        item.className = 'bt-device-item';
        item.innerHTML = `
          <div class="bt-device-meta">
            <strong>${dev.name || 'Dispositivo Estufa'}</strong>
            <small>${dev.address}</small>
          </div>
          <button class="btn btn-primary btn-sm">Selecionar</button>
        `;
        item.addEventListener('click', () => {
          if (this._greenhouseSelectCallback) {
            this._greenhouseSelectCallback(dev);
            this.closeDevicePicker();
          }
        });
        dom.btDevicesList.appendChild(item);
      });
    },

    refreshDeviceList() {
      if (!dom.btDevicesList) return;
      dom.btDevicesList.innerHTML = '<div class="bt-device-loading">Procurando dispositivos pareados no celular...</div>';

      if (window.AndroidBluetooth && window.AndroidBluetooth.isBluetoothSupported()) {
        try {
          const raw = window.AndroidBluetooth.getPairedDevices();
          const list = JSON.parse(raw);
          state.bluetooth.pairedDevices = list;
          this.renderPairedDevices(list);
          return;
        } catch (e) {
          console.warn('Erro ao obter dispositivos pareados:', e);
        }
      }

      // Em ambiente de navegador web: lista dispositivo simulado
      dom.btDevicesList.innerHTML = `
        <div class="bt-device-item" role="button" id="simulatedDeviceItem">
          <div class="bt-device-meta">
            <strong>Estufa Inteligente AgroLink</strong>
            <small>98:D3:31:FD:A2:14 · Módulo Bluetooth SPP</small>
          </div>
          <button class="btn btn-primary btn-sm">Conectar</button>
        </div>
      `;

      const simItem = document.getElementById('simulatedDeviceItem');
      if (simItem) {
        simItem.addEventListener('click', () => {
          this.connectToDevice('98:D3:31:FD:A2:14', 'Estufa AgroLink');
        });
      }
    },

    renderPairedDevices(devices) {
      if (!dom.btDevicesList) return;
      if (!devices || devices.length === 0) {
        dom.btDevicesList.innerHTML = `
          <div class="bt-device-loading">
            Nenhum módulo Bluetooth pareado encontrado.<br/>
            <small style="color: #94a3b8;">Vá em Configurações > Bluetooth do seu celular, pareie com a <strong>Estufa Inteligente</strong> (PIN 1234 ou 0000) e volte aqui!</small>
          </div>
        `;
        return;
      }

      dom.btDevicesList.innerHTML = '';
      devices.forEach(dev => {
        const item = document.createElement('div');
        item.className = 'bt-device-item';
        item.innerHTML = `
          <div class="bt-device-meta">
            <strong>${dev.name || 'Dispositivo Estufa'}</strong>
            <small>${dev.address}</small>
          </div>
          <button class="btn btn-primary btn-sm">Conectar</button>
        `;
        item.addEventListener('click', () => {
          this.connectToDevice(dev.address, dev.name);
        });
        dom.btDevicesList.appendChild(item);
      });
    },

    connectToDevice(address, name) {
      this.closeDevicePicker();
      showToast(`Conectando à Estufa "${name || 'Estufa Inteligente'}"...`, 'info');

      if (window.AndroidBluetooth && window.AndroidBluetooth.isBluetoothSupported()) {
        this.isSimulator = false;
        window.AndroidBluetooth.connect(address);
      } else {
        this.startSimulatedConnection(name || 'Estufa Inteligente');
      }
    },

    disconnect() {
      if (this.isSimulator) {
        this.stopSimulatedConnection();
      } else if (window.AndroidBluetooth) {
        window.AndroidBluetooth.disconnect();
      }
      this.handleStatusChanged('disconnected', 'Conexão encerrada pelo usuário.');
    },

    sendCommand(cmd) {
      let wireCmd = '';
      let cmdObj = null;

      if (typeof cmd === 'string') {
        wireCmd = cmd.trim();
        if (wireCmd === 'B1') cmdObj = { cmd: 'bomba', val: 1 };
        else if (wireCmd === 'B0') cmdObj = { cmd: 'bomba', val: 0 };
        else if (wireCmd === 'V1') cmdObj = { cmd: 'ventoinha', val: 1 };
        else if (wireCmd === 'V0') cmdObj = { cmd: 'ventoinha', val: 0 };
        else if (wireCmd === 'A1') cmdObj = { cmd: 'auto_bomba', val: 1 };
        else if (wireCmd === 'A0') cmdObj = { cmd: 'auto_bomba', val: 0 };
        else if (wireCmd === 'C1') cmdObj = { cmd: 'auto_ventoinha', val: 1 };
        else if (wireCmd === 'C0') cmdObj = { cmd: 'auto_ventoinha', val: 0 };
        else if (wireCmd === 'S' || wireCmd.toLowerCase() === 'sync') cmdObj = { cmd: 'sync' };
        else if (wireCmd === 'T' || wireCmd.toLowerCase() === 'status') cmdObj = { cmd: 'status' };
        else cmdObj = { cmd: wireCmd };
      } else if (typeof cmd === 'object' && cmd !== null) {
        cmdObj = cmd;
        if (cmd.cmd === 'bomba') wireCmd = (cmd.val === 1) ? 'B1' : 'B0';
        else if (cmd.cmd === 'ventoinha') wireCmd = (cmd.val === 1) ? 'V1' : 'V0';
        else if (cmd.cmd === 'auto_bomba') wireCmd = (cmd.val === 1) ? 'A1' : 'A0';
        else if (cmd.cmd === 'auto_ventoinha') wireCmd = (cmd.val === 1) ? 'C1' : 'C0';
        else if (cmd.cmd === 'sync') wireCmd = 'S';
        else if (cmd.cmd === 'status') wireCmd = 'T';
        else wireCmd = JSON.stringify(cmd);
      }

      console.log(`[Bluetooth Outgoing] -> "${wireCmd}"`);

      if (this.isSimulator) {
        this.handleSimulatedCommand(cmdObj || { cmd: wireCmd });
        return true;
      } else if (window.AndroidBluetooth && state.bluetooth.connected) {
        return window.AndroidBluetooth.send(wireCmd);
      }
      return false;
    },

    requestOfflineSync() {
      showToast('Solicitando lote de histórico offline ao Arduino...', 'info');
      this.sendCommand({ cmd: 'sync' });
    },

    handleStatusChanged(status, details) {
      const active = getActiveGreenhouse();
      const pairingModal = document.getElementById('btPairingModal');
      const pairingSuccess = document.getElementById('pairingSuccess');
      const pairingProgress = document.getElementById('pairingProgress');
      const btnPairingDone = document.getElementById('btnPairingDone');

      if (status === 'connected') {
        state.bluetooth.connected = true;
        state.bluetooth.connectedDeviceName = details;
        if (active) active.online = true;

        showToast(`Bluetooth Conectado com Sucesso! (${details})`, 'success');
        updateBluetoothUI('connected', details);
        renderGreenhousesList();
        if (active) updateDetailViewUI(active.telemetria, true);

        // Se o modal de pareamento estiver aberto, mostra sucesso
        if (pairingModal && !pairingModal.classList.contains('hidden')) {
          if (pairingProgress) pairingProgress.classList.add('hidden');
          if (pairingSuccess) pairingSuccess.classList.remove('hidden');
          if (btnPairingDone) btnPairingDone.classList.remove('hidden');
        }
      }
      else if (status === 'disconnected') {
        // Detecta se foi desconexão involuntária (não iniciada pelo usuário)
        const isUserInitiated = details && details.includes('usuário');

        state.bluetooth.connected = false;
        state.bluetooth.isSyncing = false;
        if (active) active.online = false;

        updateBluetoothUI('disconnected');
        renderGreenhousesList();
        if (active) updateDetailViewUI(active.telemetria, false);

        // Dispara alerta push nativo para desconexão involuntária
        if (!isUserInitiated && active) {
          addNotification(active.nome, 'Conexão Bluetooth perdida com a estufa! Dados sendo gravados offline.', 'warning');
          triggerNativePush(active, 'bt_lost', 'Conexão Bluetooth perdida - Dados sendo gravados offline');
        }
      }
      else if (status === 'connecting') {
        updateBluetoothUI('connecting');
      }
      else if (status === 'error') {
        showToast(details || 'Falha na conexão Bluetooth.', 'error');
        this.handleStatusChanged('disconnected', details);
      }
    },

    handleDataReceived(line) {
      if (!line) return;
      line = line.trim();

      try {
        const data = JSON.parse(line);
        const active = getActiveGreenhouse();

        // CASO 1: Início de descarregamento de Lote Offline (Estilo Smartwatch)
        if (data.sync_start !== undefined) {
          state.bluetooth.isSyncing = true;
          state.bluetooth.syncTotal = data.sync_start;
          state.bluetooth.syncCount = 0;

          updateBluetoothUI('syncing');
          if (dom.syncBanner) dom.syncBanner.classList.remove('hidden');
          if (dom.syncProgressText) dom.syncProgressText.textContent = `Recebendo 0 de ${data.sync_start} leituras acumuladas...`;
          showToast(`Sincronizando ${data.sync_start} leituras históricas gravadas offline...`, 'info');
          return;
        }

        // CASO 2: Item individual do lote offline recebido
        if (data.sync_item) {
          const item = data.sync_item;
          state.bluetooth.syncCount++;

          const realTime = Date.now() - (item.t_offset * 1000);

          if (active) {
            AgroLinkDB.saveReading(active.id, {
              temp: item.temp,
              umidade_ar: item.umidade_ar,
              umidade_solo: item.umidade_solo,
              nivel_agua: item.nivel_agua,
              bomba: item.bomba,
              ventoinha: item.ventoinha,
              timestamp: realTime
            });
          }

          if (dom.syncProgressText) dom.syncProgressText.textContent = `Recebendo ${state.bluetooth.syncCount} de ${state.bluetooth.syncTotal} leituras acumuladas...`;
          return;
        }

        // CASO 3: Término da sincronização offline
        if (data.sync_end) {
          state.bluetooth.isSyncing = false;
          if (dom.syncBanner) dom.syncBanner.classList.add('hidden');
          updateBluetoothUI('connected', state.bluetooth.connectedDeviceName);

          showToast(`Sincronização offline concluída! ${data.count || state.bluetooth.syncCount} leituras recuperadas.`, 'success');

          if (active && active.telemetria) {
            updateDetailViewUI(active.telemetria, true);
          }
          if (dom.modalHistoricalGraph && !dom.modalHistoricalGraph.classList.contains('hidden')) {
            renderHistoricalChart();
          }
          return;
        }

        // CASO 4: Confirmação de Ação (ACK)
        if (data.ack) {
          handleActionAck(data);
          return;
        }

        // CASO 5: Pacote de Telemetria em Tempo Real
        if (data.temp !== undefined && data.umidade_solo !== undefined) {
          if (active) {
            active.online = true;
            active.telemetria = data;

            // Se havia comando pendente e a telemetria já reflete o novo estado, conclui o ACK
            ['bomba', 'ventoinha'].forEach(act => {
              if (state.pendingAck[act] && state.pendingAck[act].waiting) {
                const actVal = (data[act] === 1 || data[act] === true || data[act] === '1') ? 1 : 0;
                if (actVal === state.pendingAck[act].targetState) {
                  state.pendingAck[act].waiting = false;
                  if (state.pendingAck[act].timer) {
                    clearTimeout(state.pendingAck[act].timer);
                    state.pendingAck[act].timer = null;
                  }
                  const el = (act === 'bomba') ? dom.blockPump : dom.blockFan;
                  if (el) el.classList.remove('waiting');
                }
              }
            });

            AgroLinkDB.saveReading(active.id, data);
            checkIntelligentTriggers(active, data);
            updateDetailViewUI(data, true);

            if (dom.modalHistoricalGraph && !dom.modalHistoricalGraph.classList.contains('hidden')) {
              renderHistoricalChart();
            }
          }
          renderGreenhousesList();
        }

      } catch (e) {
        console.warn('[Bluetooth Raw]:', line);
      }
    },

    // --- MODO SIMULADOR INTERATIVO (TESTES NO NAVEGADOR) ---
    startSimulatedConnection(deviceName) {
      this.isSimulator = true;
      this.handleStatusChanged('connecting');

      setTimeout(() => {
        this.handleStatusChanged('connected', deviceName || 'Estufa Simulada');

        // Simula recebimento de lote offline (3 leituras acumuladas) para demonstrar a sincronização
        setTimeout(() => {
          this.handleDataReceived('{"sync_start":4}');
          let count = 0;
          const syncInterval = setInterval(() => {
            count++;
            const tOffset = (5 - count) * 30; // 120s, 90s, 60s, 30s atrás
            this.handleDataReceived(JSON.stringify({
              sync_item: {
                t_offset: tOffset,
                temp: +(23.8 + count * 0.2).toFixed(1),
                umidade_ar: 68 - count,
                umidade_solo: 70 - count,
                nivel_agua: 84,
                bomba: 0,
                ventoinha: 0
              }
            }));

            if (count >= 4) {
              clearInterval(syncInterval);
              this.handleDataReceived('{"sync_end":true,"count":4}');
            }
          }, 350);
        }, 1200);

        // Ciclo de telemetria contínua via Bluetooth simulado a cada 1.5s
        if (this.simTimer) clearInterval(this.simTimer);
        this.simTimer = setInterval(() => {
          if (!state.bluetooth.connected) return;
          const active = getActiveGreenhouse();
          if (!active) return;

          const tel = active.telemetria || {};
          const nextTemp = +(24.2 + (Math.random() - 0.5) * 0.8).toFixed(1);
          const nextHum = Math.min(85, Math.max(50, Math.round(68 + (Math.random() - 0.5) * 2)));

          // Comportamento dinâmico da água e bomba
          let nextSoil = tel.umidade_solo || 70;
          let nextWater = tel.nivel_agua || 85;
          let distCm = Math.round(mapRange(nextWater, 0, 100, 25, 4));

          if (tel.bomba) {
            nextSoil = Math.min(82, nextSoil + 2);
            nextWater = Math.max(10, nextWater - 0.2); // Consome água ao regar
            if (nextSoil >= 78) tel.bomba = 0;
          } else {
            nextSoil = Math.max(32, nextSoil - 0.2);
            if (tel.auto_bomba && nextSoil < 40 && nextWater > 15) {
              tel.bomba = 1;
            }
          }

          if (tel.auto_ventoinha && nextTemp > 30.0) tel.ventoinha = 1;
          if (nextTemp < 27.0) tel.ventoinha = 0;

          const packet = {
            temp: nextTemp,
            umidade_ar: nextHum,
            umidade_solo: Math.round(nextSoil),
            nivel_agua: Math.round(nextWater),
            dist_cm: distCm,
            status_agua: nextWater <= 15 ? 'BAIXO' : 'OK',
            bomba: tel.bomba ? 1 : 0,
            ventoinha: tel.ventoinha ? 1 : 0,
            auto_bomba: tel.auto_bomba ? 1 : 0,
            auto_ventoinha: tel.auto_ventoinha ? 1 : 0,
            bt_online: 1
          };

          this.handleDataReceived(JSON.stringify(packet));
        }, 1800);

      }, 600);
    },

    stopSimulatedConnection() {
      this.isSimulator = false;
      if (this.simTimer) {
        clearInterval(this.simTimer);
        this.simTimer = null;
      }
    },

    handleSimulatedCommand(cmdObj) {
      const active = getActiveGreenhouse();
      if (!active || !active.telemetria) return;

      setTimeout(() => {
        if (cmdObj.cmd === 'bomba') {
          // Trava de segurança no simulador se não houver água
          if (cmdObj.val === 1 && active.telemetria.nivel_agua <= 15) {
            this.handleDataReceived(JSON.stringify({ ack: 'bomba', estado: 0, status: 'bloqueado_sem_agua' }));
            return;
          }
          active.telemetria.bomba = cmdObj.val;
          this.handleDataReceived(JSON.stringify({ ack: 'bomba', estado: cmdObj.val, status: 'ok' }));
        }
        else if (cmdObj.cmd === 'ventoinha') {
          active.telemetria.ventoinha = cmdObj.val;
          this.handleDataReceived(JSON.stringify({ ack: 'ventoinha', estado: cmdObj.val, status: 'ok' }));
        }
        else if (cmdObj.cmd === 'auto_bomba') {
          active.telemetria.auto_bomba = cmdObj.val;
          this.handleDataReceived(JSON.stringify({ ack: 'auto_bomba', estado: cmdObj.val, status: 'ok' }));
        }
        else if (cmdObj.cmd === 'auto_ventoinha') {
          active.telemetria.auto_ventoinha = cmdObj.val;
          this.handleDataReceived(JSON.stringify({ ack: 'auto_ventoinha', estado: cmdObj.val, status: 'ok' }));
        }
        else if (cmdObj.cmd === 'sync') {
          showToast('Buffer offline vazio no momento.', 'info');
        }
      }, 150);
    }
  };

  function mapRange(value, inMin, inMax, outMin, outMax) {
    return (value - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;
  }

  // =========================================================================================
  // ATUALIZAÇÃO DA INTERFACE VISUAL DE BLUETOOTH E DETALHES
  // =========================================================================================

  function updateBluetoothUI(status, deviceName) {
    if (status === 'connected') {
      // 1. Indicador na BT Status Bar (Verde)
      dom.headerBtFloating.className = 'bt-status-indicator connected';
      dom.headerBtFloatingText.textContent = 'Conectado';

      // 2. Status Pill da Barra de Detalhe (antigo)
      dom.detailStatusDot.className = 'status-indicator-dot connected';
      dom.detailStatusText.textContent = 'Bluetooth Conectado';

      // 2b. Novo Status BT Vertical na Detail View
      if (dom.detailBtStatus) {
        dom.detailBtStatus.className = 'detail-bt-status connected';
        dom.detailStatusDot.className = 'status-indicator-dot connected';
        dom.detailStatusText.textContent = 'Bluetooth Conectado';
      }

      // 3. Card de Ação Principal
      dom.btIconBadge.className = 'bt-icon-badge connected';
      dom.btCardTitle.textContent = `Conectado à ${deviceName || 'Estufa Inteligente'}`;
      dom.btCardSubtitle.textContent = 'Comunicação serial ativa e dados em tempo real';
      dom.btnConnectionLabel.textContent = 'Desconectar';
      dom.btnManualSync.classList.remove('hidden');
    }
    else if (status === 'syncing') {
      // 1. Indicador na BT Status Bar (Azul Pulsante)
      dom.headerBtFloating.className = 'bt-status-indicator syncing';
      dom.headerBtFloatingText.textContent = 'Sincronizando';

      // 2. Status Pill da Barra de Detalhe
      dom.detailStatusDot.className = 'status-indicator-dot syncing';
      dom.detailStatusText.textContent = 'Sincronizando Dados...';

      // 2b. Novo Status BT Vertical na Detail View
      if (dom.detailBtStatus) {
        dom.detailBtStatus.className = 'detail-bt-status syncing';
        dom.detailStatusDot.className = 'status-indicator-dot syncing';
        dom.detailStatusText.textContent = 'Sincronizando Dados...';
      }

      // 3. Card de Ação Principal
      dom.btIconBadge.className = 'bt-icon-badge syncing';
      dom.btCardTitle.textContent = 'Sincronizando Dados Offline';
      dom.btCardSubtitle.textContent = 'Descarregando histórico acumulado da memória interna...';
      dom.btnConnectionLabel.textContent = 'Sincronizando...';
      dom.btnManualSync.classList.add('hidden');
    }
    else if (status === 'connecting') {
      dom.headerBtFloating.className = 'bt-status-indicator disconnected';
      dom.headerBtFloatingText.textContent = 'Conectando...';

      dom.detailStatusDot.className = 'status-indicator-dot disconnected';
      dom.detailStatusText.textContent = 'Pareando...';

      // 2b. Novo Status BT Vertical na Detail View
      if (dom.detailBtStatus) {
        dom.detailBtStatus.className = 'detail-bt-status disconnected';
        dom.detailStatusDot.className = 'status-indicator-dot disconnected';
        dom.detailStatusText.textContent = 'Pareando...';
      }

      dom.btIconBadge.className = 'bt-icon-badge disconnected';
      dom.btCardTitle.textContent = 'Conectando ao Bluetooth...';
      dom.btCardSubtitle.textContent = 'Aguarde o pareamento serial com o módulo da Estufa';
      dom.btnConnectionLabel.textContent = 'Conectando...';
      dom.btnManualSync.classList.add('hidden');
    }
    else {
      // Desconectado (Cinza)
      dom.headerBtFloating.className = 'bt-status-indicator disconnected';
      dom.headerBtFloatingText.textContent = 'Bluetooth Desconectado';

      dom.detailStatusDot.className = 'status-indicator-dot disconnected';
      dom.detailStatusText.textContent = 'Bluetooth Desconectado';

      // 2b. Novo Status BT Vertical na Detail View
      if (dom.detailBtStatus) {
        dom.detailBtStatus.className = 'detail-bt-status disconnected';
        dom.detailStatusDot.className = 'status-indicator-dot disconnected';
        dom.detailStatusText.textContent = 'Bluetooth Desconectado';
      }

      dom.btIconBadge.className = 'bt-icon-badge disconnected';
      dom.btCardTitle.textContent = 'Bluetooth Desconectado';
      dom.btCardSubtitle.textContent = 'Toque em Conectar para parear com a Estufa Inteligente';
      dom.btnConnectionLabel.textContent = 'Conectar Estufa';
      dom.btnManualSync.classList.add('hidden');
    }
  }

  // Helpers para status/ideal (usados no card, detalhe e gráfico)
  // Faixas ideais numéricas (usadas para sombreamento do gráfico)
  const IDEAL_RANGES = {
    soil: { min: 60, max: 80, unit: '%' },
    temp: { min: 20, max: 30, unit: '°C' },
    hum: { min: 60, max: 80, unit: '%' },
    water: { min: 30, max: 100, unit: '%' }
  };

  function getSoilStatus(soil) {
    const v = Math.max(0, Math.min(100, parseInt(soil, 10) || 0));
    if (v < 40) return { text: 'Solo Seco', class: 'badge status-danger' };
    if (v < IDEAL_RANGES.soil.min) return { text: `Abaixo do Ideal (${IDEAL_RANGES.soil.min}% - ${IDEAL_RANGES.soil.max}%)`, class: 'badge status-warning' };
    if (v <= IDEAL_RANGES.soil.max) return { text: `Ideal (${IDEAL_RANGES.soil.min}% - ${IDEAL_RANGES.soil.max}%)`, class: 'badge status-good' };
    return { text: `Encharcado (>${IDEAL_RANGES.soil.max}%)`, class: 'badge status-danger' };
  }

  function getTempStatus(temp) {
    const v = parseFloat(temp);
    if (isNaN(v)) return { text: '--', class: 'badge' };
    if (v < 18) return { text: 'Frio (<18°C)', class: 'badge status-warning' };
    if (v < IDEAL_RANGES.temp.min) return { text: `Levemente Frio (18°C - ${IDEAL_RANGES.temp.min}°C)`, class: 'badge status-warning' };
    if (v <= IDEAL_RANGES.temp.max) return { text: `Ideal (${IDEAL_RANGES.temp.min}°C - ${IDEAL_RANGES.temp.max}°C)`, class: 'badge status-good' };
    return { text: `Elevada (>${IDEAL_RANGES.temp.max}°C)`, class: 'badge status-danger' };
  }

  function getHumStatus(hum) {
    const v = parseInt(hum, 10);
    if (isNaN(v)) return { text: '--', class: 'badge' };
    if (v < 50) return { text: 'Ar Seco (<50%)', class: 'badge status-warning' };
    if (v < IDEAL_RANGES.hum.min) return { text: `Levemente Seco (50% - ${IDEAL_RANGES.hum.min}%)`, class: 'badge status-warning' };
    if (v <= IDEAL_RANGES.hum.max) return { text: `Ideal (${IDEAL_RANGES.hum.min}% - ${IDEAL_RANGES.hum.max}%)`, class: 'badge status-good' };
    return { text: `Alta Umidade (>${IDEAL_RANGES.hum.max}%)`, class: 'badge status-warning' };
  }

  function getWaterStatus(water) {
    const v = Math.max(0, Math.min(100, parseInt(water, 10) || 0));
    if (v <= 15) return { text: 'NÍVEL CRÍTICO (≤15%)', class: 'badge status-danger' };
    if (v < IDEAL_RANGES.water.min) return { text: `Abaixo do Ideal (${IDEAL_RANGES.water.min}% - ${IDEAL_RANGES.water.max}%)`, class: 'badge status-warning' };
    return { text: `Ideal (${IDEAL_RANGES.water.min}% - ${IDEAL_RANGES.water.max}%)`, class: 'badge status-good' };
  }

  function updateDetailViewUI(data, isOnline) {
    const greenhouse = getActiveGreenhouse();
    if (!greenhouse) return;

    greenhouse.online = !!isOnline;
    if (data) greenhouse.telemetria = data;

    // Atualiza estado do Bluetooth na interface
    if (state.bluetooth.isSyncing) {
      updateBluetoothUI('syncing');
    } else {
      updateBluetoothUI(isOnline ? 'connected' : 'disconnected', state.bluetooth.connectedDeviceName);
    }

    if (!data) return;

    // 1. Umidade do Solo (Faixa Agronômica Ideal: 60% a 80%)
    const soil = Math.max(0, Math.min(100, parseInt(data.umidade_solo, 10) || 0));
    dom.valSoil.textContent = soil;
    dom.soilBarFill.style.width = `${soil}%`;
    const soilStatus = getSoilStatus(soil);
    dom.badgeSoil.textContent = soilStatus.text;
    dom.badgeSoil.className = soilStatus.class;
    // Background da barra baseado no status
    if (soil < 40) dom.soilBarFill.style.background = 'linear-gradient(90deg, #ef4444, #f97316)';
    else if (soil < 60) dom.soilBarFill.style.background = 'linear-gradient(90deg, #f59e0b, #f97316)';
    else if (soil <= 80) dom.soilBarFill.style.background = 'linear-gradient(90deg, #10b981, #059669)';
    else dom.soilBarFill.style.background = 'linear-gradient(90deg, #06b6d4, #0284c7)';

    // 2. Temperatura do Ar (Ideal Agronômico: 20°C a 30°C)
    const temp = parseFloat(data.temp);
    if (!isNaN(temp)) {
      dom.valTemp.textContent = temp.toFixed(1);
      const tempStatus = getTempStatus(temp);
      dom.badgeTemp.textContent = tempStatus.text;
      dom.badgeTemp.className = tempStatus.class;
    }

    // 3. Umidade do Ar (Ideal Agronômico: 60% a 80%)
    const hum = parseInt(data.umidade_ar, 10);
    if (!isNaN(hum)) {
      dom.valHum.textContent = hum;
      const humStatus = getHumStatus(hum);
      dom.badgeHum.textContent = humStatus.text;
      dom.badgeHum.className = humStatus.class;
    }

    // 4. Reservatório de Água (Sensor Ultrassônico HC-SR04)
    const waterPct = Math.max(0, Math.min(100, parseInt(data.nivel_agua, 10) || 0));
    dom.valWaterPercent.textContent = `${waterPct}%`;
    dom.waterTankLiquid.style.height = `${waterPct}%`;

    const distCm = data.dist_cm !== undefined ? data.dist_cm : Math.round(mapRange(waterPct, 0, 100, 25, 4));
    dom.valWaterDist.textContent = `${distCm} cm`;

    const isWaterLow = (waterPct <= 15 || data.status_agua === 'BAIXO' || data.falta_agua === 1);
    const waterStatus = getWaterStatus(waterPct);

    dom.valWaterPercent.textContent = `${waterPct}%`;
    dom.valWaterLevel.textContent = isWaterLow ? 'NÍVEL CRÍTICO' : 'Nível Seguro';
    dom.valWaterLevel.className = `water-status-pill ${isWaterLow ? 'critical' : ''}`;

    // Badge de faixa ideal da água
    if (dom.valWaterIdeal) {
      dom.valWaterIdeal.textContent = waterStatus.text;
      dom.valWaterIdeal.className = `water-ideal-badge ${waterStatus.class}`;
    }

    if (isWaterLow) {
      dom.waterLevelDesc.textContent = 'Atenção: Nível abaixo do mínimo seguro! Bomba bloqueada.';
      dom.waterVisualTank.className = 'water-visual-tank critical';
      dom.pumpSafetyBanner.classList.remove('hidden');
    } else {
      dom.waterLevelDesc.textContent = `Distância da lâmina d'água: ${distCm} cm. Abastecimento seguro.`;
      dom.waterVisualTank.className = 'water-visual-tank ok';
      dom.pumpSafetyBanner.classList.add('hidden');
    }

    // 5. Atuador: Bomba d'Água (Se não estiver aguardando confirmação)
    if (!state.pendingAck.bomba.waiting) {
      const isPumpOn = (data.bomba === 1 || data.bomba === true || data.bomba === '1');
      dom.blockPump.setAttribute('aria-pressed', isPumpOn);
      if (isPumpOn) {
        dom.blockPump.className = 'actuator-cube-block active';
        dom.pumpStateBadge.textContent = 'LIGADA';
      } else {
        dom.blockPump.className = 'actuator-cube-block';
        dom.pumpStateBadge.textContent = 'DESLIGADA';
      }
    }

    // 6. Atuador: Ventoinha (Se não estiver aguardando confirmação)
    if (!state.pendingAck.ventoinha.waiting) {
      const isFanOn = (data.ventoinha === 1 || data.ventoinha === true || data.ventoinha === '1');
      dom.blockFan.setAttribute('aria-pressed', isFanOn);
      if (isFanOn) {
        dom.blockFan.className = 'actuator-cube-block fan-cube active';
        dom.fanStateBadge.textContent = 'LIGADA';
      } else {
        dom.blockFan.className = 'actuator-cube-block fan-cube';
        dom.fanStateBadge.textContent = 'DESLIGADA';
      }
    }

    // 7. Chaves de Automático
    if (data.auto_bomba !== undefined) {
      dom.switchAutoPump.checked = (data.auto_bomba === 1 || data.auto_bomba === true);
    }
    if (data.auto_ventoinha !== undefined) {
      dom.switchAutoFan.checked = (data.auto_ventoinha === 1 || data.auto_ventoinha === true);
    }
  }

  function checkIntelligentTriggers(greenhouse, data) {
    const soil = parseInt(data.umidade_solo, 10);
    const waterPct = parseInt(data.nivel_agua, 10);
    const temp = parseFloat(data.temp);
    const isWaterLow = (waterPct <= 15 || data.status_agua === 'BAIXO');
    const now = Date.now();

    // 1. Solo seco crítico (abaixo de 40%) com bomba ligando
    if (soil < 40 && data.bomba === 1 && (!greenhouse._lastAlertSolo || now - greenhouse._lastAlertSolo > 60000)) {
      greenhouse._lastAlertSolo = now;
      addNotification(greenhouse.nome, 'Solo seco detectado. Irrigação ligada automaticamente.', 'info');
      triggerNativePush(greenhouse, 'soil_dry', `Umidade do solo crítica (${soil}%) - Irrigação ativada`);
    }

    // 2. Nível de água crítico (≤15%)
    if (isWaterLow && (!greenhouse._lastAlertAgua || now - greenhouse._lastAlertAgua > 90000)) {
      greenhouse._lastAlertAgua = now;
      addNotification(greenhouse.nome, 'Atenção: Nível de água crítico no reservatório!', 'warning');
      triggerNativePush(greenhouse, 'water_low', `Nível de água crítico (${waterPct}%) - Bomba bloqueada por segurança`);
    }

    // 3. Temperatura excessiva (>30°C)
    if (temp > 30 && (!greenhouse._lastAlertTemp || now - greenhouse._lastAlertTemp > 120000)) {
      greenhouse._lastAlertTemp = now;
      addNotification(greenhouse.nome, 'Temperatura excessiva na estufa! Ventilação necessária.', 'warning');
      triggerNativePush(greenhouse, 'temp_high', `Temperatura excessiva (${temp.toFixed(1)}°C) - Ventilação necessária`);
    }

    // 4. Falha na bomba (tentativa de ligar mas bloqueada por falta d'água)
    if (data.bomba === 0 && greenhouse._lastPumpAttempt && data.falta_agua === 1) {
      if (!greenhouse._lastAlertPumpFail || now - greenhouse._lastAlertPumpFail > 90000) {
        greenhouse._lastAlertPumpFail = now;
        addNotification(greenhouse.nome, 'Falha ao acionar bomba: reservatório vazio!', 'danger');
        triggerNativePush(greenhouse, 'pump_failed', 'Falha ao acionar bomba - Reservatório sem água');
      }
    }
  }

  /**
   * Dispara notificação push nativa Android via bridge JavaScript
   */
  function triggerNativePush(greenhouse, alertType, message) {
    if (window.AndroidBluetooth && window.AndroidBluetooth.triggerCriticalAlert) {
      try {
        window.AndroidBluetooth.triggerCriticalAlert(
          greenhouse.nome,
          greenhouse.id,
          alertType,
          message
        );
      } catch (e) {
        console.warn('[AgroLink] Erro ao disparar push nativo:', e);
      }
    }
  }

  // =========================================================================================
  // ENVIO DE COMANDOS DE ATUADORES VIA BLUETOOTH COM FEEDBACK VISUAL
  // =========================================================================================

  function sendActuatorCommand(atuador, novoEstado) {
    const greenhouse = getActiveGreenhouse();
    if (!greenhouse) return;

    // TRAVA 1: SE O BLUETOOTH ESTIVER DESCONECTADO
    if (!state.bluetooth.connected) {
      showToast('Estufa desconectada. Selecione a Estufa Inteligente para conectar.', 'warning');
      BluetoothManager.openDevicePicker();
      return;
    }

    // TRAVA 2: TRAVA DE SEGURANÇA CRÍTICA - RESERVATÓRIO SEM ÁGUA
    if (atuador === 'bomba' && novoEstado === 1) {
      const isWaterLow = (greenhouse.telemetria && (greenhouse.telemetria.nivel_agua <= 15 || greenhouse.telemetria.status_agua === 'BAIXO'));
      if (isWaterLow) {
        showToast('Trava de segurança: Reservatório vazio! A bomba não pode ser ligada para evitar queima a seco.', 'error');
        return;
      }
    }

    // Se já estiver aguardando confirmação do mesmo atuador, não sobrescreve
    if (state.pendingAck[atuador] && state.pendingAck[atuador].waiting) {
      showToast(`Aguardando confirmação da ${atuador === 'bomba' ? 'Bomba' : 'Ventoinha'}...`, 'info');
      return;
    }

    // Registra tentativa de bomba para detectar falhas posteriores
    if (atuador === 'bomba' && novoEstado === 1) {
      greenhouse._lastPumpAttempt = Date.now();
    }

    // Ativa estado intermediário piscando
    const blockEl = (atuador === 'bomba') ? dom.blockPump : dom.blockFan;
    blockEl.classList.add('waiting');

    state.pendingAck[atuador].waiting = true;
    state.pendingAck[atuador].targetState = novoEstado;

    if (state.pendingAck[atuador].timer) {
      clearTimeout(state.pendingAck[atuador].timer);
    }

    state.pendingAck[atuador].timer = setTimeout(() => {
      if (state.pendingAck[atuador].waiting) {
        state.pendingAck[atuador].waiting = false;
        blockEl.classList.remove('waiting');
        showToast(`Tempo esgotado: Sem resposta da estufa para a ${atuador === 'bomba' ? 'Bomba' : 'Ventoinha'}.`, 'error');
        if (greenhouse.telemetria) updateDetailViewUI(greenhouse.telemetria, greenhouse.online);
      }
    }, 4000);

    BluetoothManager.sendCommand({
      cmd: atuador,
      val: novoEstado
    });
  }

  function handleActionAck(data) {
    const atuador = data.ack;
    if (!atuador) return;

    if (state.pendingAck[atuador]) {
      state.pendingAck[atuador].waiting = false;
      if (state.pendingAck[atuador].timer) {
        clearTimeout(state.pendingAck[atuador].timer);
        state.pendingAck[atuador].timer = null;
      }
    }

    if (data.status === 'bloqueado_sem_agua') {
      showToast('Bloqueado: Reservatório sem água! A bomba foi desativada por segurança.', 'error');
      return;
    }

    const greenhouse = getActiveGreenhouse();

    // ACK de modo automático (auto_bomba / auto_ventoinha): atualiza a chave correspondente
    if (atuador === 'auto_bomba' || atuador === 'auto_ventoinha') {
      const isOn = (data.estado === 1 || data.estado === true);
      if (greenhouse && greenhouse.telemetria) {
        greenhouse.telemetria[atuador] = isOn ? 1 : 0;
      }
      if (atuador === 'auto_bomba' && dom.switchAutoPump) dom.switchAutoPump.checked = isOn;
      if (atuador === 'auto_ventoinha' && dom.switchAutoFan) dom.switchAutoFan.checked = isOn;
      showToast(`Confirmação: Modo automático da ${atuador === 'auto_bomba' ? 'Bomba' : 'Ventoinha'} ${isOn ? 'ATIVADO' : 'DESATIVADO'}!`, 'success');
      return;
    }

    const blockEl = (atuador === 'bomba') ? dom.blockPump : dom.blockFan;
    if (blockEl) blockEl.classList.remove('waiting');

    if (greenhouse && greenhouse.telemetria) {
      greenhouse.telemetria[atuador] = data.estado;
      updateDetailViewUI(greenhouse.telemetria, greenhouse.online);
    }

    showToast(`Confirmação recebida: ${atuador === 'bomba' ? 'Bomba de Água' : 'Ventoinha'} ${data.estado === 1 ? 'LIGADA' : 'DESLIGADA'}!`, 'success');
  }

  function sendAutoModeToggle(atuador, ativado) {
    const greenhouse = getActiveGreenhouse();
    if (!greenhouse) return;

    if (!state.bluetooth.connected) {
      showToast('Estufa desconectada. Conecte o Bluetooth para alterar configurações.', 'warning');
      BluetoothManager.openDevicePicker();
      if (greenhouse.telemetria) {
        if (atuador === 'bomba' && greenhouse.telemetria.auto_bomba !== undefined) {
          dom.switchAutoPump.checked = !!greenhouse.telemetria.auto_bomba;
        } else if (atuador === 'ventoinha' && greenhouse.telemetria.auto_ventoinha !== undefined) {
          dom.switchAutoFan.checked = !!greenhouse.telemetria.auto_ventoinha;
        }
      }
      return;
    }

    BluetoothManager.sendCommand({
      cmd: `auto_${atuador}`,
      val: ativado ? 1 : 0
    });

    showToast(`Modo automático da ${atuador === 'bomba' ? 'Bomba' : 'Ventoinha'} ${ativado ? 'ativado' : 'desativado'}.`, 'info');
  }

  // =========================================================================================
  // RENDERIZAÇÃO DO GERENCIADOR DE ESTUFAS (MULTI-ESTUFA)
  // =========================================================================================

  function renderGreenhousesList() {
    dom.greenhousesGrid.innerHTML = '';
    let onlineCount = 0;

    state.greenhouses.forEach(greenhouse => {
      if (greenhouse.online) onlineCount++;
      const card = document.createElement('div');
      card.className = 'greenhouse-card-unit';
      card.setAttribute('data-id', greenhouse.id);

      const tel = greenhouse.telemetria || {};
      const tempDisplay = tel.temp ? `${parseFloat(tel.temp).toFixed(0)}°C` : '--';
      const humDisplay = tel.umidade_ar ? `${tel.umidade_ar}%` : '--';
      const soilDisplay = tel.umidade_solo ? `${tel.umidade_solo}%` : '--';
      const waterDisplay = tel.nivel_agua ? `${tel.nivel_agua}%` : '--';

      // Status badges para consistência com detail view
      const soilStatus = getSoilStatus(tel.umidade_solo);
      const tempStatus = getTempStatus(tel.temp);
      const humStatus = getHumStatus(tel.umidade_ar);

      card.innerHTML = `
        <div class="unit-top-row">
          <div class="unit-avatar-box" style="background: var(--primary); color: white;">
            ${GREENHOUSE_ICON}
          </div>
          <div class="unit-top-actions">
            <span class="unit-status-pill ${greenhouse.online ? 'online' : 'offline'}">
              ${greenhouse.online ? '● Conectada' : '○ Desconectada'}
            </span>
            <button class="btn-card-more" aria-label="Opções da Estufa" title="Opções">⋮</button>
          </div>
        </div>

        <div class="unit-info">
          <h3>${greenhouse.nome}</h3>
          <span class="unit-code-badge">ID: ${greenhouse.id}</span>
          ${greenhouse.btName ? `<span class="unit-bt-badge"><svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none" style="vertical-align: -2px; margin-right: 4px;"><polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5"></polyline></svg>${greenhouse.btName}</span>` : ''}
        </div>

        <div class="unit-metrics-summary">
          <div class="summary-item">
            <span>Temp</span>
            <strong>${tempDisplay}</strong>
            <span class="${tempStatus.class}">${tempStatus.text}</span>
          </div>
          <div class="summary-item">
            <span>Solo</span>
            <strong>${soilDisplay}</strong>
            <span class="${soilStatus.class}">${soilStatus.text}</span>
          </div>
          <div class="summary-item">
            <span>Água</span>
            <strong>${waterDisplay}</strong>
          </div>
        </div>
      `;

      // Botão ⋮
      const btnMore = card.querySelector('.btn-card-more');
      btnMore.addEventListener('click', (e) => {
        e.stopPropagation();
        openGreenhouseOptionsSheet(greenhouse.id);
      });

      // Long press & clique
      let pressTimer = null;
      let isMoved = false;
      let isLongPressed = false;

      const startPress = () => {
        isMoved = false;
        isLongPressed = false;
        pressTimer = setTimeout(() => {
          isLongPressed = true;
          if (navigator.vibrate) navigator.vibrate(40);
          openGreenhouseOptionsSheet(greenhouse.id);
        }, 550);
      };

      const cancelPress = () => {
        if (pressTimer) {
          clearTimeout(pressTimer);
          pressTimer = null;
        }
      };

      card.addEventListener('touchstart', startPress, { passive: true });
      card.addEventListener('touchmove', () => { isMoved = true; cancelPress(); });
      card.addEventListener('touchend', (e) => {
        cancelPress();
        // Ignora se o toque foi no botão ⋮ ou seus filhos
        if (e.target.closest('.btn-card-more')) return;
        if (!isMoved && !isLongPressed) {
          e.preventDefault();
          openGreenhouseDetail(greenhouse.id);
        }
      });

      card.addEventListener('mousedown', startPress);
      card.addEventListener('mousemove', () => { isMoved = true; cancelPress(); });
      card.addEventListener('mouseup', (e) => {
        cancelPress();
        // Ignora se o clique foi no botão ⋮ ou seus filhos
        if (e.target.closest('.btn-card-more')) return;
        if (!isMoved && !isLongPressed) {
          openGreenhouseDetail(greenhouse.id);
        }
      });
      card.addEventListener('mouseleave', cancelPress);

      dom.greenhousesGrid.appendChild(card);
    });

    if (dom.onlineCountBadge) {
      dom.onlineCountBadge.textContent = `${onlineCount} Conectada${onlineCount !== 1 ? 's' : ''}`;
    }
  }

  function openGreenhouseOptionsSheet(greenhouseId) {
    state.selectedOptionGreenhouseId = greenhouseId;
    const greenhouse = getGreenhouseById(greenhouseId);
    if (!greenhouse) return;

    dom.optionsSheetTitle.textContent = greenhouse.nome;
    dom.optionsSheetSubtitle.textContent = `Identificador: ${greenhouse.id}`;
    dom.modalGreenhouseOptions.classList.remove('hidden');
  }

  function closeGreenhouseOptionsSheet() {
    dom.modalGreenhouseOptions.classList.add('hidden');
    state.selectedOptionGreenhouseId = null;
  }

  function handleOptionOpen() {
    const id = state.selectedOptionGreenhouseId;
    closeGreenhouseOptionsSheet();
    if (id) openGreenhouseDetail(id);
  }

  function handleOptionEdit() {
    const id = state.selectedOptionGreenhouseId;
    closeGreenhouseOptionsSheet();
    const greenhouse = getGreenhouseById(id);
    if (!greenhouse) return;

    dom.inputEditGreenhouseName.value = greenhouse.nome;
    // Configura o seletor de Estufa Inteligente
    const btName = greenhouse.btName || '';
    const btAddress = greenhouse.btAddress || '';
    dom.btDeviceSelectedEdit.textContent = btName ? btName : 'Selecionar Estufa pareada...';
    dom.btDeviceSelectedEdit.dataset.address = btAddress;
    dom.btDeviceSelectedEdit.dataset.name = btName;
    dom.modalEditGreenhouse.classList.remove('hidden');
    dom.inputEditGreenhouseName.focus();
  }

  function handleOptionDelete() {
    const id = state.selectedOptionGreenhouseId;
    closeGreenhouseOptionsSheet();
    const greenhouse = getGreenhouseById(id);
    if (!greenhouse) return;

    if (state.greenhouses.length <= 1) {
      showToast('Você deve manter pelo menos uma estufa cadastrada no aplicativo.', 'warning');
      return;
    }

    dom.deleteConfirmText.textContent = `Tem certeza que deseja remover a "${greenhouse.nome}"?`;
    state.selectedOptionGreenhouseId = id;
    dom.modalConfirmDelete.classList.remove('hidden');
  }

  function confirmDeleteGreenhouse() {
    const id = state.selectedOptionGreenhouseId;
    dom.modalConfirmDelete.classList.add('hidden');
    if (!id) return;

    state.greenhouses = state.greenhouses.filter(g => g.id !== id);
    saveGreenhouses();

    if (state.activeGreenhouseId === id) {
      state.activeGreenhouseId = state.greenhouses[0] ? state.greenhouses[0].id : null;
    }

    renderGreenhousesList();
    showToast('Estufa excluída com sucesso.', 'info');
  }

  function saveEditedGreenhouseName() {
    const id = state.activeGreenhouseId || state.selectedOptionGreenhouseId;
    const newName = dom.inputEditGreenhouseName.value.trim();
    const btAddress = dom.btDeviceSelectedEdit.dataset.address || '';
    const btName = dom.btDeviceSelectedEdit.dataset.name || '';

    if (!newName) {
      showToast('O nome da estufa não pode ficar em branco.', 'error');
      return;
    }

    const greenhouse = state.greenhouses.find(g => g.id === (state.selectedOptionGreenhouseId || state.activeGreenhouseId));
    if (greenhouse) {
      greenhouse.nome = newName;
      greenhouse.btAddress = btAddress;
      greenhouse.btName = btName;
      saveGreenhouses();
      dom.modalEditGreenhouse.classList.add('hidden');
      renderGreenhousesList();
      if (greenhouse.id === state.activeGreenhouseId) {
        dom.activeGreenhouseName.textContent = newName;
      }
      showToast(`Alterações salvas para "${newName}"!`, 'success');
    }
  }

  function showView(viewName) {
    if (viewName === 'detail') {
      dom.viewGreenhousesList.classList.remove('active');
      dom.viewGreenhouseDetail.classList.add('active');
    } else {
      dom.viewGreenhouseDetail.classList.remove('active');
      dom.viewGreenhousesList.classList.add('active');
    }
  }

  // Handler para botão Voltar do Android (navegação SPA)
  window.handleAndroidBackPress = function() {
    // 1. Fechar qualquer modal aberto
    const openModal = document.querySelector('.modal-backdrop:not(.hidden)');
    if (openModal) {
      openModal.classList.add('hidden');
      // Fechar bottom sheet específico se estiver aberto
      if (openModal.id === 'modalGreenhouseOptions') {
        closeGreenhouseOptionsSheet();
      }
      return true;
    }

    // 2. Se estiver na visualização de detalhe, voltar para lista
    if (dom.viewGreenhouseDetail && dom.viewGreenhouseDetail.classList.contains('active')) {
      showView('list');
      return true;
    }

    // 3. Não tratado - deixar o Android decidir (sair do app)
    return false;
  };

  function openGreenhouseDetail(greenhouseId) {
    const greenhouse = getGreenhouseById(greenhouseId);
    if (!greenhouse) return;

    state.activeGreenhouseId = greenhouseId;
    localStorage.setItem(STORAGE_KEYS.ACTIVE_GREENHOUSE, greenhouseId);

    dom.activeGreenhouseName.textContent = greenhouse.nome;
    dom.activeGreenhouseId.textContent = `ID: ${greenhouse.id}`;

    // Ícone genérico de estufa no detail view
    const avatarBox = document.getElementById('detailAvatarBox');
    if (avatarBox) {
      avatarBox.innerHTML = GREENHOUSE_ICON;
      avatarBox.style.background = 'var(--primary)';
    }

    showView('detail');
    updateDetailViewUI(greenhouse.telemetria, greenhouse.online);
  }

  // =========================================================================================
  // GRÁFICOS HISTÓRICOS INTERATIVOS COM TRATAMENTO DE PERÍODOS OFFLINE
  // =========================================================================================

  async function openHistoricalGraph(metricType) {
    state.currentGraphMetric = metricType;
    const greenhouse = getActiveGreenhouse();
    if (!greenhouse) return;

    const titles = {
      temp: { label: 'Histórico de Temperatura do Ar', icon: '🌡️' },
      hum: { label: 'Histórico de Umidade do Ar', icon: '💧' },
      soil: { label: 'Histórico de Umidade do Solo', icon: '🌱' }
    };

    const config = titles[metricType] || titles.temp;
    dom.graphModalTitle.textContent = config.label;
    dom.graphHeaderIcon.textContent = config.icon;

    // Atualiza indicador "Tempo Real"
    const liveBadge = document.querySelector('.graph-live-badge');
    if (liveBadge) {
      liveBadge.style.display = greenhouse.online ? 'inline-flex' : 'none';
    }

    await ensureSeedHistory(greenhouse.id);
    
    // IMPORTANTE: Mostrar o modal PRIMEIRO para que o container tenha dimensões válidas
    dom.modalHistoricalGraph.classList.remove('hidden');
    
    // Aguardar o próximo frame para garantir que o layout foi calculado
    await new Promise(r => requestAnimationFrame(r));
    
    // Agora renderizar o gráfico com dimensões corretas
    await renderHistoricalChart();
  }

  async function renderHistoricalChart() {
    const canvas = dom.historicalChartCanvas;
    if (!canvas) return;
    const greenhouse = getActiveGreenhouse();
    if (!greenhouse) return;

    const now = Date.now();
    const isDay = (state.currentGraphFilter === 'day');
    const periodMs = isDay ? (24 * 60 * 60 * 1000) : (30 * 24 * 60 * 60 * 1000);
    const startTime = now - periodMs;
    const endTime = now;

    let rawReadings = await AgroLinkDB.getHistory(greenhouse.id, startTime, endTime);

    // Para visão mensal: agrega por dia com médias ponderadas
    let readings;
    if (!isDay && rawReadings.length > 200) {
      const dayBuckets = {};
      rawReadings.forEach(r => {
        const dayKey = new Date(r.t).toISOString().slice(0, 10);
        if (!dayBuckets[dayKey]) dayBuckets[dayKey] = [];
        dayBuckets[dayKey].push(r);
      });

      readings = Object.entries(dayBuckets)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([dayKey, points]) => {
          const count = points.length;
          const midTimestamp = points[Math.floor(count / 2)].t;
          return {
            t: midTimestamp,
            temp: +(points.reduce((s, p) => s + p.temp, 0) / count).toFixed(1),
            hum: Math.round(points.reduce((s, p) => s + p.hum, 0) / count),
            soil: Math.round(points.reduce((s, p) => s + p.soil, 0) / count),
            _dayPoints: count,
            _dayMinTemp: Math.min(...points.map(p => p.temp)),
            _dayMaxTemp: Math.max(...points.map(p => p.temp)),
            _dayMinHum: Math.min(...points.map(p => p.hum)),
            _dayMaxHum: Math.max(...points.map(p => p.hum)),
            _dayMinSoil: Math.min(...points.map(p => p.soil)),
            _dayMaxSoil: Math.max(...points.map(p => p.soil))
          };
        });
    } else {
      readings = rawReadings;
    }

    // Ajuste DPR para telas OLED/Retina - Responsivo baseado no container
    const dpr = window.devicePixelRatio || 1;
    const container = canvas.parentElement;
    const containerWidth = container ? container.clientWidth : 520;
    const containerHeight = container ? container.clientHeight : 360;
    const displayWidth = Math.min(containerWidth - 2, 520);
    const displayHeight = Math.min(containerHeight - 2, 340);
    canvas.width = displayWidth * dpr;
    canvas.height = displayHeight * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    canvas.style.width = displayWidth + 'px';
    canvas.style.height = displayHeight + 'px';

    ctx.clearRect(0, 0, displayWidth, displayHeight);

    if (!readings || readings.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Nenhum dado registrado para o período.', displayWidth / 2, displayHeight / 2);
      dom.graphStatMin.textContent = '--';
      dom.graphStatAvg.textContent = '--';
      dom.graphStatMax.textContent = '--';
      if (dom.graphStatIdealRange) dom.graphStatIdealRange.textContent = '--';
      state.chartRenderedPoints = [];
      state.chartGaps = [];
      return;
    }

    const metric = state.currentGraphMetric;
    const unit = (metric === 'temp') ? '°C' : '%';

    // Faixas Ideais Agronômicas (usando constantes unificadas)
    const idealRange = IDEAL_RANGES[metric] || IDEAL_RANGES.temp;
    const idealMin = idealRange.min;
    const idealMax = idealRange.max;

    // Estatísticas usando TODAS as leituras brutas (não agregadas)
    const rawValues = rawReadings.map(r => r[metric]);
    const minVal = Math.min(...rawValues);
    const maxVal = Math.max(...rawValues);
    const avgVal = rawValues.reduce((acc, v) => acc + v, 0) / rawValues.length;

    const inIdealCount = rawValues.filter(v => v >= idealMin && v <= idealMax).length;
    const complianceRate = Math.round((inIdealCount / rawValues.length) * 100);

    // Valor atual (última leitura) para o header do gráfico
    const latestReading = rawReadings[rawReadings.length - 1];
    const currentVal = latestReading ? latestReading[metric] : null;
    const currentTime = latestReading ? new Date(latestReading.t) : null;

    // Atualiza header do gráfico: valor atual grande + timestamp
    if (dom.graphCurrentNumber && currentVal !== null) {
      dom.graphCurrentNumber.textContent = (metric === 'temp') ? currentVal.toFixed(1) : Math.round(currentVal);
      dom.graphCurrentUnit.textContent = unit;
    }
    if (dom.graphCurrentTime && currentTime) {
      dom.graphCurrentTime.textContent = currentTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' - ' + currentTime.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    }

    // Atualiza stat boxes
    dom.graphStatMin.textContent = `${minVal.toFixed(1)}${unit}`;
    dom.graphStatAvg.textContent = `${avgVal.toFixed(1)}${unit}`;
    dom.graphStatMax.textContent = `${maxVal.toFixed(1)}${unit}`;
    if (dom.graphStatIdealRange) {
      dom.graphStatIdealRange.textContent = `${idealMin}–${idealMax}${unit}`;
      dom.graphStatIdealRange.style.color = '#10b981';
    }

    // Padding generoso para não cortar nada nas bordas
    const padding = { top: 50, right: 35, bottom: 70, left: 70 };
    const chartW = displayWidth - padding.left - padding.right;
    const chartH = displayHeight - padding.top - padding.bottom;

    // Escala Y com headroom adequado para não cortar pontos no topo
    let chartMin, chartMax;
    if (metric === 'temp') {
      // Temperatura: múltiplos de 5°C, com margem de 5°C acima/abaixo
      chartMin = Math.floor(Math.min(idealMin - 5, minVal - 3) / 5) * 5;
      chartMax = Math.ceil(Math.max(idealMax + 5, maxVal + 3) / 5) * 5;
    } else {
      // Umidade (%): escala fixa 0-100 para referência agronômica padrão
      chartMin = 0;
      chartMax = 100;
    }

    const getY = (val) => padding.top + chartH - ((val - chartMin) / (chartMax - chartMin)) * chartH;
    const getX = (t) => padding.left + ((t - startTime) / (endTime - startTime)) * chartW;

    // ============ 1. FAIXA AGRONÔMICA IDEAL (BANDA HORIZONTAL LIMPA) ============
    const yIdealTop = getY(idealMax);
    const yIdealBottom = getY(idealMin);

    // Gradiente suave para a faixa ideal
    const idealGrad = ctx.createLinearGradient(0, yIdealTop, 0, yIdealBottom);
    idealGrad.addColorStop(0, 'rgba(16, 185, 129, 0.16)');
    idealGrad.addColorStop(1, 'rgba(16, 185, 129, 0.04)');
    ctx.fillStyle = idealGrad;
    ctx.fillRect(padding.left, yIdealTop, chartW, yIdealBottom - yIdealTop);

    // Linhas tracejadas delimitando a faixa ideal (finas e discretas)
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.4)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(padding.left, yIdealTop);
    ctx.lineTo(padding.left + chartW, yIdealTop);
    ctx.moveTo(padding.left, yIdealBottom);
    ctx.lineTo(padding.left + chartW, yIdealBottom);
    ctx.stroke();
    ctx.setLineDash([]);

    // Label "Ideal: X–Y unid" no canto direito da faixa
    ctx.fillStyle = 'rgba(16, 185, 129, 0.85)';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Ideal: ${idealMin}–${idealMax}${unit}`, padding.left + chartW - 6, yIdealTop - 10);

    // ============ 2. GRADE E ESCALA DO EIXO Y (VALORES DE REFERÊNCIA LIMPOS) ============
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;

    // Linhas horizontais de grade + labels Y - valores redondos fixos
    let yTicks;
    if (metric === 'temp') {
      // Temperatura: ticks de 5 em 5°C
      const startTick = Math.ceil(chartMin / 5) * 5;
      const endTick = Math.floor(chartMax / 5) * 5;
      yTicks = [];
      for (let v = startTick; v <= endTick; v += 5) yTicks.push(v);
    } else {
      // Umidade: ticks fixos 0, 25, 50, 75, 100
      yTicks = [0, 25, 50, 75, 100].filter(v => v >= chartMin && v <= chartMax);
    }

    ctx.font = '11px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    yTicks.forEach(yVal => {
      const yPos = getY(yVal);

      // Linha de grade horizontal
      ctx.beginPath();
      ctx.moveTo(padding.left, yPos);
      ctx.lineTo(padding.left + chartW, yPos);
      ctx.stroke();

      // Label Y
      ctx.fillText(`${yVal}${unit}`, padding.left - 12, yPos);
    });

    // Eixo Y (linha vertical esquerda)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padding.left, padding.top);
    ctx.lineTo(padding.left, padding.top + chartH);
    ctx.stroke();

    // ============ 3. EIXO X COM TIMESTAMPS LEGÍVEIS ============
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    if (isDay) {
      // Visão diária: a cada 3 horas (00h, 03h, 06h, 09h, 12h, 15h, 18h, 21h, 24h)
      for (let h = 0; h <= 24; h += 3) {
        const stepTime = startTime + (h * 60 * 60 * 1000);
        const xPos = getX(stepTime);

        let label = h === 0 ? '00:00' : (h === 24 ? '24:00' : `${String(h).padStart(2, '0')}:00`);

        // Linha de grade vertical
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.02)';
        ctx.beginPath();
        ctx.moveTo(xPos, padding.top);
        ctx.lineTo(xPos, padding.top + chartH);
        ctx.stroke();

        ctx.fillText(label, xPos, padding.top + chartH + 10);
      }
    } else {
      // Visão mensal: 6 divisões (início, 5 dias intercalados, hoje)
      const steps = 6;
      for (let s = 0; s <= steps; s++) {
        const stepTime = startTime + (periodMs / steps) * s;
        const xPos = getX(stepTime);
        const d = new Date(stepTime);
        const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.02)';
        ctx.beginPath();
        ctx.moveTo(xPos, padding.top);
        ctx.lineTo(xPos, padding.top + chartH);
        ctx.stroke();

        ctx.fillText(label, xPos, padding.top + chartH + 10);
      }
    }

    // Eixo X (linha horizontal inferior)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padding.left, padding.top + chartH);
    ctx.lineTo(padding.left + chartW, padding.top + chartH);
    ctx.stroke();

    // ============ 4. PLOTAGEM DA LINHA REAL + GAPS OFFLINE LIMPOS ============
    const MAX_GAP_MS = isDay ? (15 * 60 * 1000) : (36 * 60 * 60 * 1000);

    const renderedPoints = [];
    const detectedGaps = [];

    // Prepara pontos com clamping Y para nunca sair da área do gráfico
    readings.forEach(r => {
      const clampedVal = Math.max(chartMin, Math.min(chartMax, r[metric]));
      const pt = {
        t: r.t,
        val: r[metric],
        valClamped: clampedVal,
        x: getX(r.t),
        y: getY(clampedVal)
      };
      if (r._dayPoints) {
        pt.dayPoints = r._dayPoints;
        const metricCap = metric.charAt(0).toUpperCase() + metric.slice(1);
        pt.dayMin = r['_dayMin' + metricCap] || r[metric];
        pt.dayMax = r['_dayMax' + metricCap] || r[metric];
      }
      renderedPoints.push(pt);
    });

    state.chartRenderedPoints = renderedPoints;

    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#10b981';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    let isDrawing = false;

    for (let i = 0; i < renderedPoints.length; i++) {
      const pt = renderedPoints[i];

      if (i > 0) {
        const timeGap = pt.t - renderedPoints[i - 1].t;
        if (timeGap > MAX_GAP_MS) {
          if (isDrawing) {
            ctx.stroke();
            isDrawing = false;
          }

          const prev = renderedPoints[i - 1];
          detectedGaps.push({
            startT: prev.t,
            endT: pt.t,
            startX: prev.x,
            endX: pt.x,
            durationMs: timeGap
          });

          // GAP OFFLINE: faixa horizontal limpa (não pontos nos valores dos dados)
          const gapLeft = prev.x;
          const gapRight = pt.x;
          const gapWidth = Math.max(2, gapRight - gapLeft);

          // A. Faixa sombreada horizontal no meio do gráfico (não no topo)
          const gapYCenter = padding.top + chartH * 0.5;
          const gapHeight = Math.min(chartH * 0.6, 80);
          ctx.fillStyle = 'rgba(239, 68, 68, 0.06)';
          ctx.fillRect(gapLeft, gapYCenter - gapHeight / 2, gapWidth, gapHeight);

          // B. Linha tracejada horizontal no centro da faixa (indica gap)
          ctx.beginPath();
          ctx.setLineDash([8, 8]);
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.3)';
          ctx.lineWidth = 1.5;
          ctx.moveTo(gapLeft, gapYCenter);
          ctx.lineTo(gapRight, gapYCenter);
          ctx.stroke();
          ctx.setLineDash([]);

          // C. Marcadores discretos apenas nas extremidades (pequenos losangos)
          ctx.fillStyle = '#ef4444';
          const markerSize = 5;
          // Marcador esquerdo
          ctx.beginPath();
          ctx.moveTo(gapLeft, gapYCenter - markerSize);
          ctx.lineTo(gapLeft + markerSize, gapYCenter);
          ctx.lineTo(gapLeft, gapYCenter + markerSize);
          ctx.lineTo(gapLeft - markerSize, gapYCenter);
          ctx.closePath();
          ctx.fill();
          // Marcador direito
          ctx.beginPath();
          ctx.moveTo(gapRight, gapYCenter - markerSize);
          ctx.lineTo(gapRight + markerSize, gapYCenter);
          ctx.lineTo(gapRight, gapYCenter + markerSize);
          ctx.lineTo(gapRight - markerSize, gapYCenter);
          ctx.closePath();
          ctx.fill();

          // D. Label "OFFLINE" centralizado na faixa
          if (gapWidth > 80) {
            ctx.fillStyle = '#f87171';
            ctx.font = '9px monospace';
            ctx.textAlign = 'center';
            ctx.fillText('⚡ OFFLINE', (gapLeft + gapRight) / 2, gapYCenter + 3);
          }

          ctx.lineWidth = 2.5;
          ctx.strokeStyle = '#10b981';
        }
      }

      // Desenha a linha real (com valor clamped para nunca sair da área)
      if (!isDrawing) {
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        isDrawing = true;
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    }
    if (isDrawing) ctx.stroke();

    state.chartGaps = detectedGaps;

    // Marcador pulsante no ponto mais recente (clamped)
    if (renderedPoints.length > 0) {
      const last = renderedPoints[renderedPoints.length - 1];
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(last.x, last.y, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(52, 211, 153, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 7.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function setupChartInteractivity() {
    const canvas = dom.historicalChartCanvas;
    const tooltip = dom.chartTooltip;
    if (!canvas || !tooltip) return;

    function handlePointer(e) {
      if (!state.chartRenderedPoints || state.chartRenderedPoints.length === 0) return;
      const rect = canvas.getBoundingClientRect();
      const clientX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : null);
      const clientY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : null);
      if (clientX === null || clientY === null) return;

      const mouseX = clientX - rect.left;
      const mouseY = clientY - rect.top;

      // Usar displayWidth armazenado no state ou calcular dinamicamente
      const container = canvas.parentElement;
      const containerWidth = container ? container.clientWidth : 520;
      const displayWidth = Math.min(containerWidth - 2, 520);
      const scaleX = displayWidth / rect.width;
      const logicalX = mouseX * scaleX;

      // 1. Verifica se o toque está sobre uma lacuna offline
      const inGap = (state.chartGaps || []).find(g => logicalX >= g.startX && logicalX <= g.endX);
      if (inGap) {
        const hours = Math.floor(inGap.durationMs / 3600000);
        const mins = Math.floor((inGap.durationMs % 3600000) / 60000);
        const durStr = hours > 0 ? `${hours}h ${mins}min` : `${mins} min`;

        tooltip.innerHTML = `
          <strong style="color: #f87171;">🔴 Estufa Desconectada</strong><br/>
          <small style="color: #94a3b8;">Duração: ${durStr} sem telemetria</small>
        `;
        tooltip.style.left = `${mouseX}px`;
        tooltip.style.top = `${mouseY}px`;
        tooltip.classList.remove('hidden');
        return;
      }

      // 2. Busca o ponto mais próximo
      let closest = null;
      let minDistance = Infinity;

      for (const pt of state.chartRenderedPoints) {
        const dist = Math.abs(pt.x - logicalX);
        if (dist < minDistance) {
          minDistance = dist;
          closest = pt;
        }
      }

      if (closest && minDistance < 50) {
        const metric = state.currentGraphMetric;
        const unit = (metric === 'temp') ? '°C' : '%';
        const idealRange = IDEAL_RANGES[metric] || IDEAL_RANGES.temp;
        const idealMin = idealRange.min;
        const idealMax = idealRange.max;

        const isIdeal = (closest.val >= idealMin && closest.val <= idealMax);
        const statusColor = isIdeal ? '#34d399' : '#f59e0b';
        const statusText = isIdeal ? '● Faixa Ideal' : (closest.val > idealMax ? '▲ Acima do Ideal' : '▼ Abaixo do Ideal');

        const d = new Date(closest.t);
        const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        const dateStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

        const isDayAggregate = closest.dayPoints && closest.dayPoints > 1;
        let tooltipBody;

        if (isDayAggregate) {
          tooltipBody = `
            <div style="font-size: 0.7rem; color: #94a3b8;">${dateStr} · Média do Dia (${closest.dayPoints} leituras)</div>
            <div style="font-size: 1.05rem; font-weight: 800; color: #ffffff;">${closest.val.toFixed(1)} ${unit}</div>
            <div style="font-size: 0.65rem; color: #94a3b8;">Mín: ${closest.dayMin.toFixed(1)}${unit} · Máx: ${closest.dayMax.toFixed(1)}${unit}</div>
            <div style="font-size: 0.7rem; font-weight: 700; color: ${statusColor};">${statusText}</div>
          `;
        } else {
          tooltipBody = `
            <div style="font-size: 0.7rem; color: #94a3b8;">${dateStr} às ${timeStr}</div>
            <div style="font-size: 1.05rem; font-weight: 800; color: #ffffff;">${closest.val.toFixed(1)} ${unit}</div>
            <div style="font-size: 0.7rem; font-weight: 700; color: ${statusColor};">${statusText}</div>
          `;
        }

        tooltip.innerHTML = tooltipBody;

        // Usar as mesmas dimensões do gráfico renderizado
        const container = canvas.parentElement;
        const containerWidth = container ? container.clientWidth : 520;
        const containerHeight = container ? container.clientHeight : 360;
        const displayWidth = Math.min(containerWidth - 2, 520);
        const displayHeight = Math.min(containerHeight - 2, 340);

        const ptScreenX = (closest.x / displayWidth) * rect.width;
        const ptScreenY = (closest.y / displayHeight) * rect.height;

        tooltip.style.left = `${ptScreenX}px`;
        tooltip.style.top = `${ptScreenY}px`;
        tooltip.classList.remove('hidden');
      } else {
        tooltip.classList.add('hidden');
      }
    }

    function hideTooltip() {
      tooltip.classList.add('hidden');
    }

    canvas.addEventListener('pointermove', handlePointer);
    canvas.addEventListener('pointerdown', handlePointer);
    canvas.addEventListener('pointerleave', hideTooltip);
    canvas.addEventListener('pointerup', hideTooltip);
    canvas.addEventListener('touchstart', handlePointer, { passive: true });
    canvas.addEventListener('touchmove', handlePointer, { passive: true });
    canvas.addEventListener('touchend', hideTooltip);
  }

  // =========================================================================================
  // CONFIGURAÇÃO DOS EVENT LISTENERS E INICIALIZAÇÃO
  // =========================================================================================

  // Helper: registra listener apenas se o elemento existir (evita null crash que
  // derrubava TODO o setupEventListeners e deixava todos os botões mortos)
  function on(el, event, handler, opts) {
    if (el) el.addEventListener(event, handler, opts);
    else console.warn('[AgroLink] Elemento não encontrado para evento "' + event + '"');
  }

  function setupEventListeners() {
    // Navegação
    on(dom.btnBrandHome, 'click', () => showView('list'));
    on(dom.btnBackToList, 'click', () => showView('list'));

    // Botão Conectar Estufa Inteligente / Desconectar
    on(dom.btnToggleConnection, 'click', () => {
      if (state.bluetooth.connected) {
        BluetoothManager.disconnect();
      } else {
        const active = getActiveGreenhouse();
        if (active && active.btAddress) {
          // Conecta à Estufa Inteligente específica
          BluetoothManager.connectToDevice(active.btAddress, active.btName || 'Estufa Inteligente');
        } else {
          // Fallback: abre seletor genérico se não houver estufa configurada
          BluetoothManager.openDevicePicker();
        }
      }
    });

    // Botão de Sincronização Manual de Dados Offline
    on(dom.btnManualSync, 'click', () => {
      BluetoothManager.requestOfflineSync();
    });

    // Modal de Dispositivos Bluetooth
    on(dom.btnCloseBtModal, 'click', () => BluetoothManager.closeDevicePicker());
    on(dom.btnCancelBtModal, 'click', () => BluetoothManager.closeDevicePicker());
    on(dom.btnRefreshBtDevices, 'click', () => BluetoothManager.refreshDeviceList());

    // Botão Adicionar Estufa (+)
    on(dom.btnAddGreenhouse, 'click', () => {
      dom.inputGreenhouseName.value = '';
      dom.inputGreenhouseId.value = `estufa_${state.greenhouses.length + 1}`;
      dom.btDeviceSelectedAdd.textContent = 'Selecionar Estufa pareada...';
      dom.btDeviceSelectedAdd.dataset.address = '';
      dom.btDeviceSelectedAdd.dataset.name = '';
      dom.modalAddGreenhouse.classList.remove('hidden');
    });

    on(dom.btnCloseAddModal, 'click', () => dom.modalAddGreenhouse.classList.add('hidden'));
    on(dom.btnCancelAddModal, 'click', () => dom.modalAddGreenhouse.classList.add('hidden'));

    // Botão para selecionar Estufa na criação de estufa
    on(dom.btnPickBtDeviceAdd, 'click', () => {
      BluetoothManager.openDevicePickerForGreenhouse((device) => {
        dom.btDeviceSelectedAdd.textContent = device.name || 'Estufa Inteligente';
        dom.btDeviceSelectedAdd.dataset.address = device.address;
        dom.btDeviceSelectedAdd.dataset.name = device.name;
        showToast(`Estufa "${device.name || 'Estufa Inteligente'}" selecionada!`, 'success');
      });
    });

    on(dom.btnSaveGreenhouse, 'click', () => {
      const name = dom.inputGreenhouseName.value.trim();
      const id = dom.inputGreenhouseId.value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
      const btAddress = dom.btDeviceSelectedAdd.dataset.address || '';
      const btName = dom.btDeviceSelectedAdd.dataset.name || '';

      if (!name || !id) {
        showToast('Preencha o nome e o código da estufa.', 'error');
        return;
      }

      if (state.greenhouses.some(g => g.id === id)) {
        showToast('Já existe uma estufa com esse código!', 'error');
        return;
      }

      const newGreenhouse = {
        id,
        nome: name,
        online: false,
        btAddress: btAddress,
        btName: btName,
        telemetria: {
          temp: 24.0,
          umidade_ar: 65,
          umidade_solo: 70,
          nivel_agua: 80,
          dist_cm: 8,
          status_agua: 'OK',
          bomba: 0,
          ventoinha: 0,
          auto_bomba: 1,
          auto_ventoinha: 1
        }
      };

      state.greenhouses.push(newGreenhouse);

      saveGreenhouses();
      dom.modalAddGreenhouse.classList.add('hidden');
      renderGreenhousesList();
      showToast(`Estufa "${name}" cadastrada!`, 'success');
    });

    // Opções do Bottom Sheet
    on(dom.btnSheetOpen, 'click', handleOptionOpen);
    on(dom.btnSheetEdit, 'click', handleOptionEdit);
    on(dom.btnSheetDelete, 'click', handleOptionDelete);
    on(dom.btnSheetCancel, 'click', closeGreenhouseOptionsSheet);

    // Modal de Edição de Nome
    on(dom.btnCloseEditModal, 'click', () => dom.modalEditGreenhouse.classList.add('hidden'));
    on(dom.btnCancelEditModal, 'click', () => dom.modalEditGreenhouse.classList.add('hidden'));
    on(dom.btnSaveEditModal, 'click', saveEditedGreenhouseName);

    // Botão para selecionar Estufa na edição de estufa
    on(dom.btnPickBtDeviceEdit, 'click', () => {
      BluetoothManager.openDevicePickerForGreenhouse((device) => {
        dom.btDeviceSelectedEdit.textContent = device.name || 'Estufa Inteligente';
        dom.btDeviceSelectedEdit.dataset.address = device.address;
        dom.btDeviceSelectedEdit.dataset.name = device.name;
        showToast(`Estufa "${device.name || 'Estufa Inteligente'}" selecionada!`, 'success');
      });
    });

    // Modal de Confirmação de Exclusão
    on(dom.btnCloseDeleteModal, 'click', () => dom.modalConfirmDelete.classList.add('hidden'));
    on(dom.btnCancelDeleteModal, 'click', () => dom.modalConfirmDelete.classList.add('hidden'));
    on(dom.btnConfirmDeleteModal, 'click', confirmDeleteGreenhouse);

    // Tutorial de Conexão (botão ? no header)
    on(dom.btnOpenTutorial, 'click', () => dom.modalTutorial.classList.remove('hidden'));
    on(dom.btnCloseTutorial, 'click', () => dom.modalTutorial.classList.add('hidden'));
    on(dom.btnGotItTutorial, 'click', () => dom.modalTutorial.classList.add('hidden'));

    // Notificações
    on(dom.btnOpenNotifications, 'click', () => {
      renderNotificationsList();
      dom.modalNotifications.classList.remove('hidden');
    });
    on(dom.btnCloseNotifications, 'click', () => dom.modalNotifications.classList.add('hidden'));
    on(dom.btnClearNotifications, 'click', () => {
      state.notifications = [];
      localStorage.removeItem(STORAGE_KEYS.NOTIFICATIONS);
      renderNotificationsBadge();
      renderNotificationsList();
      showToast('Avisos limpos.', 'info');
    });

    // Atuadores: Bomba e Ventoinha com debounce e proteção contra duplo clique
    let lastTapActuator = 0;
    function triggerActuatorToggle(atuador) {
      const now = Date.now();
      if (now - lastTapActuator < 350) return;
      lastTapActuator = now;

      const greenhouse = getActiveGreenhouse();
      if (!greenhouse) return;

      if (!state.bluetooth.connected) {
        showToast('Estufa desconectada. Selecione a Estufa Inteligente para conectar.', 'warning');
        BluetoothManager.openDevicePicker();
        return;
      }

      if (state.pendingAck[atuador] && state.pendingAck[atuador].waiting) {
        showToast(`Aguardando confirmação da ${atuador === 'bomba' ? 'Bomba' : 'Ventoinha'}...`, 'info');
        return;
      }

      const current = greenhouse.telemetria ? (greenhouse.telemetria[atuador] === 1 || greenhouse.telemetria[atuador] === true || greenhouse.telemetria[atuador] === '1') : false;
      sendActuatorCommand(atuador, current ? 0 : 1);
    }

    // Ventoinha continua como toggle (click)
    on(dom.blockFan, 'click', (e) => {
      e.preventDefault();
      triggerActuatorToggle('ventoinha');
    });

    // Bomba d'Água: modo HOLD-TO-RUN (pressionar e segurar)
    // Pointer events funcionam tanto para touch quanto mouse
    let pumpHoldTimer = null;

    function sendPumpCommand(cmd) {
      const greenhouse = getActiveGreenhouse();
      if (!greenhouse) return false;

      if (!state.bluetooth.connected) {
        showToast('Estufa desconectada. Selecione a Estufa Inteligente para conectar.', 'warning');
        BluetoothManager.openDevicePicker();
        return false;
      }

      // Trava de segurança: reservatório crítico
      if (cmd === 'B1') {
        const isWaterLow = (greenhouse.telemetria && (greenhouse.telemetria.nivel_agua <= 15 || greenhouse.telemetria.status_agua === 'BAIXO'));
        if (isWaterLow) {
          showToast('Trava de segurança: Reservatório vazio! A bomba não pode ser ligada.', 'error');
          return false;
        }
      }

      return BluetoothManager.sendCommand(cmd);
    }

    function startPumpIrrigation() {
      if (dom.blockPump.classList.contains('active')) return; // já ligada
      if (sendPumpCommand('B1')) {
        dom.blockPump.classList.add('active');
        dom.pumpStateBadge.textContent = 'IRRIGANDO';
        dom.pumpStateBadge.style.color = 'var(--pump-blue)';
      }
    }

    function stopPumpIrrigation() {
      if (!dom.blockPump.classList.contains('active')) return; // já desligada
      sendPumpCommand('B0');
      dom.blockPump.classList.remove('active');
      dom.pumpStateBadge.textContent = 'DESLIGADA';
      dom.pumpStateBadge.style.color = '';
    }

    // Pointer events (funcionam para touch + mouse + pen)
    // Usamos APENAS pointer events para evitar double-firing com touch events
    let pumpPointerId = null;
    let pumpPointerDownTime = 0;
    const PUMP_MIN_HOLD_MS = 80; // tempo mínimo de hold para considerar válido (ms)

    // Bloqueia click nativo do botão (evita toggle acidental no WebView)
    dom.blockPump.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      console.log('[Pump] Click bloqueado (hold-to-run ativo)');
    }, true); // capture phase

    // Também bloqueia mousedown/mouseup para mouse (desktop debug)
    dom.blockPump.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
    dom.blockPump.addEventListener('mouseup', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);

    dom.blockPump.addEventListener('pointerdown', (e) => {
      // Ignora botão direito do mouse, só botão principal/touch
      if (e.button !== 0 && e.pointerType !== 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      pumpPointerId = e.pointerId;
      pumpPointerDownTime = Date.now();
      dom.blockPump.setPointerCapture(pumpPointerId);
      console.log('[Pump] pointerdown', e.pointerType, e.pointerId, 'time', pumpPointerDownTime);
      startPumpIrrigation();
    });

    dom.blockPump.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pumpPointerId) return;
      const holdDuration = Date.now() - pumpPointerDownTime;
      console.log('[Pump] pointerup', 'holdDuration=', holdDuration, 'ms');
      dom.blockPump.releasePointerCapture(pumpPointerId);
      pumpPointerId = null;
      // Só desliga se segurou pelo tempo mínimo (evita tap acidental)
      if (holdDuration >= PUMP_MIN_HOLD_MS) {
        stopPumpIrrigation();
      } else {
        console.log('[Pump] Tap muito curto ignorado');
        // Reverte UI se ligou por engano
        if (dom.blockPump.classList.contains('active')) {
          dom.blockPump.classList.remove('active');
          dom.pumpStateBadge.textContent = 'DESLIGADA';
          dom.pumpStateBadge.style.color = '';
        }
      }
    });

    dom.blockPump.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== pumpPointerId) return;
      console.log('[Pump] pointercancel');
      dom.blockPump.releasePointerCapture(pumpPointerId);
      pumpPointerId = null;
      stopPumpIrrigation();
    });

    // pointerleave: só desliga se o pointer AINDA estiver capturado (dedo saiu da área)
    // Em touch, pointerleave pode disparar espuriosamente, por isso checamos capture
    dom.blockPump.addEventListener('pointerleave', (e) => {
      if (e.pointerId !== pumpPointerId) return;
      if (dom.blockPump.hasPointerCapture(pumpPointerId)) {
        console.log('[Pump] pointerleave (com capture)');
        stopPumpIrrigation();
      }
    });

    // Chaves de Modo Automático
    on(dom.switchAutoPump, 'change', () => {
      sendAutoModeToggle('bomba', dom.switchAutoPump.checked);
    });

    on(dom.switchAutoFan, 'change', () => {
      sendAutoModeToggle('ventoinha', dom.switchAutoFan.checked);
    });

    // Abertura de Gráficos ao Tocar nos Cards
    on(dom.cardTempMetric, 'click', () => openHistoricalGraph('temp'));
    on(dom.cardHumMetric, 'click', () => openHistoricalGraph('hum'));
    on(dom.cardSoilMetric, 'click', () => openHistoricalGraph('soil'));

    // Controles do Gráfico
    on(dom.btnCloseGraph, 'click', () => dom.modalHistoricalGraph.classList.add('hidden'));
    on(dom.btnFilterDay, 'click', () => {
      state.currentGraphFilter = 'day';
      dom.btnFilterDay.classList.add('active');
      dom.btnFilterMonth.classList.remove('active');
      renderHistoricalChart();
    });
    on(dom.btnFilterMonth, 'click', () => {
      state.currentGraphFilter = 'month';
      dom.btnFilterMonth.classList.add('active');
      dom.btnFilterDay.classList.remove('active');
      renderHistoricalChart();
    });

    // Fechar modais ao clicar no backdrop escuro
    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // Ativa a Interatividade Touch / Pointer e Tooltips no Gráfico
    setupChartInteractivity();
  }

  async function init() {
    loadGreenhouses();

    // Inicializa o Banco de Dados Local IndexedDB (resiliente e persistente)
    await AgroLinkDB.init();

    try {
      const notifs = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
      if (notifs) state.notifications = JSON.parse(notifs);
    } catch (e) {}
    renderNotificationsBadge();

    // Inicializa o Gerenciador de Bluetooth (Estufa Inteligente)
    BluetoothManager.init();

    setupEventListeners();
    showView('list');
    renderGreenhousesList();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
