const express = require('express');
const { WebSocketServer } = require('ws');
const { createServer } = require('http');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const os = require('os');

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, 'public')));

// Game state
const games = {};

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

function broadcast(gameCode, message, excludeWs = null) {
  const game = games[gameCode];
  if (!game) return;
  const data = JSON.stringify(message);
  game.clients.forEach(client => {
    if (client.ws !== excludeWs && client.ws.readyState === 1) {
      client.ws.send(data);
    }
  });
}

function broadcastAll(gameCode, message) {
  broadcast(gameCode, message, null);
}

function getGameState(gameCode) {
  const game = games[gameCode];
  if (!game) return null;
  return {
    type: 'state',
    gameCode,
    players: game.players,
    history: game.history.slice(-50),
    bankBalance: game.bankBalance
  };
}

function addHistory(game, text, type = 'transfer') {
  const entry = {
    id: uuidv4(),
    text,
    type,
    time: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
  };
  game.history.push(entry);
  if (game.history.length > 200) game.history.shift();
  return entry;
}

wss.on('connection', (ws) => {
  let playerGameCode = null;
  let playerId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    // CREATE GAME (banker)
    if (msg.type === 'create_game') {
      const gameCode = Math.random().toString(36).substring(2, 7).toUpperCase();
      const bankerId = uuidv4();
      games[gameCode] = {
        code: gameCode,
        bankerId,
        bankBalance: 20580, // Monopoly total money
        players: [],
        clients: [],
        history: []
      };
      playerGameCode = gameCode;
      playerId = bankerId;
      games[gameCode].clients.push({ ws, id: bankerId, isBanker: true });

      addHistory(games[gameCode], 'Partida creada. El banco está listo.', 'system');
      ws.send(JSON.stringify({
        type: 'joined',
        role: 'banker',
        playerId: bankerId,
        gameCode,
        gameState: getGameState(gameCode)
      }));
      return;
    }

    // JOIN GAME (player)
    if (msg.type === 'join_game') {
      const code = msg.gameCode?.toUpperCase();
      const game = games[code];
      if (!game) {
        ws.send(JSON.stringify({ type: 'error', message: 'Partida no encontrada. Verificá el código.' }));
        return;
      }
      const existing = game.players.find(p => p.name.toLowerCase() === msg.playerName?.toLowerCase());
      if (existing) {
        ws.send(JSON.stringify({ type: 'error', message: 'Ya existe un jugador con ese nombre.' }));
        return;
      }
      const pid = uuidv4();
      const colors = ['#e74c3c','#3498db','#2ecc71','#f39c12','#9b59b6','#1abc9c','#e67e22','#e91e63'];
      const usedColors = game.players.map(p => p.color);
      const color = colors.find(c => !usedColors.includes(c)) || colors[game.players.length % colors.length];

      const player = { id: pid, name: msg.playerName || 'Jugador', balance: 1500, color };
      game.players.push(player);
      game.clients.push({ ws, id: pid, isBanker: false });
      playerGameCode = code;
      playerId = pid;

      addHistory(game, `${player.name} se unió a la partida.`, 'system');
      ws.send(JSON.stringify({
        type: 'joined',
        role: 'player',
        playerId: pid,
        gameCode: code,
        gameState: getGameState(code)
      }));
      broadcastAll(code, getGameState(code));
      return;
    }

    // BANK → PLAYER (banker gives/takes money)
    if (msg.type === 'bank_transfer') {
      const game = games[playerGameCode];
      if (!game) return;
      const client = game.clients.find(c => c.id === playerId);
      if (!client?.isBanker) return;

      const player = game.players.find(p => p.id === msg.playerId);
      if (!player) return;
      const amount = parseInt(msg.amount);
      if (isNaN(amount) || amount === 0) return;

      if (msg.direction === 'give') {
        player.balance += amount;
        game.bankBalance -= amount;
        addHistory(game, `Banco → ${player.name}: +$${amount.toLocaleString()}`, 'bank_give');
      } else {
        player.balance -= amount;
        game.bankBalance += amount;
        addHistory(game, `${player.name} → Banco: -$${amount.toLocaleString()}`, 'bank_take');
      }
      broadcastAll(playerGameCode, getGameState(playerGameCode));
      return;
    }

    // PLAYER → PLAYER transfer
    if (msg.type === 'player_transfer') {
      const game = games[playerGameCode];
      if (!game) return;
      const from = game.players.find(p => p.id === msg.fromId);
      const to = game.players.find(p => p.id === msg.toId);
      if (!from || !to) return;
      const amount = parseInt(msg.amount);
      if (isNaN(amount) || amount <= 0) return;
      if (from.balance < amount) {
        ws.send(JSON.stringify({ type: 'error', message: 'Saldo insuficiente.' }));
        return;
      }
      from.balance -= amount;
      to.balance += amount;
      addHistory(game, `${from.name} → ${to.name}: $${amount.toLocaleString()}`, 'transfer');
      broadcastAll(playerGameCode, getGameState(playerGameCode));
      return;
    }

    // BANKER: set balance manually
    if (msg.type === 'set_balance') {
      const game = games[playerGameCode];
      if (!game) return;
      const client = game.clients.find(c => c.id === playerId);
      if (!client?.isBanker) return;
      const player = game.players.find(p => p.id === msg.playerId);
      if (!player) return;
      const newBal = parseInt(msg.balance);
      if (isNaN(newBal)) return;
      const diff = newBal - player.balance;
      player.balance = newBal;
      game.bankBalance -= diff;
      addHistory(game, `Banco ajustó saldo de ${player.name} a $${newBal.toLocaleString()}`, 'adjust');
      broadcastAll(playerGameCode, getGameState(playerGameCode));
      return;
    }

    // BANKER: remove player
    if (msg.type === 'remove_player') {
      const game = games[playerGameCode];
      if (!game) return;
      const client = game.clients.find(c => c.id === playerId);
      if (!client?.isBanker) return;
      const idx = game.players.findIndex(p => p.id === msg.playerId);
      if (idx === -1) return;
      const [removed] = game.players.splice(idx, 1);
      game.bankBalance += removed.balance;
      game.clients = game.clients.filter(c => c.id !== msg.playerId);
      addHistory(game, `${removed.name} fue eliminado de la partida.`, 'system');
      broadcastAll(playerGameCode, getGameState(playerGameCode));
      return;
    }
  });

  ws.on('close', () => {
    if (!playerGameCode || !playerId) return;
    const game = games[playerGameCode];
    if (!game) return;
    game.clients = game.clients.filter(c => c.id !== playerId);
    const player = game.players.find(p => p.id === playerId);
    if (player) {
      addHistory(game, `${player.name} se desconectó.`, 'system');
      broadcastAll(playerGameCode, getGameState(playerGameCode));
    }
  });
});

const PORT = process.env.PORT || 3000;
const IP = getLocalIP();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🎩 Monopoly Bank Server corriendo!`);
  console.log(`\n   Local:   http://localhost:${PORT}`);
  console.log(`   Red:     http://${IP}:${PORT}  ← compartí esta URL\n`);
});
