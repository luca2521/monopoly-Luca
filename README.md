# 🎩 Monopoly Bank — Banco Digital Multijugador

## Cómo correrlo

### Requisitos
- Node.js instalado (v16+)

### Pasos
```bash
npm install
node server.js
```

Cuando arranque vas a ver algo así:
```
🎩 Monopoly Bank Server corriendo!

   Local:   http://localhost:3000
   Red:     http://192.168.1.X:3000  ← compartí esta URL
```

### Cómo jugar
1. **El banco** entra desde cualquier dispositivo y hace clic en "Crear nueva partida"
2. Aparece un **código de 5 letras** (ej: `AB3X7`) — compartíselo a los jugadores
3. **Los jugadores** entran a `http://192.168.1.X:3000` desde sus celulares en la misma WiFi, ponen su nombre y el código
4. El banco puede:
   - Dar/cobrar dinero a cualquier jugador
   - Ajustar saldos manualmente
   - Eliminar jugadores
   - Ver el historial completo
5. Los jugadores pueden:
   - Ver su saldo en tiempo real
   - Transferirse dinero entre ellos
   - Ver todos los saldos

## Estructura
```
monopoly/
├── server.js        ← backend Node.js + WebSockets
├── public/
│   └── index.html   ← frontend (se abre en el celu)
└── package.json
```
