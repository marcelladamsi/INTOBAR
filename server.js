/*
  Simple WebSocket matchmaking server for the flash card game.

  Usage:
    1) Install dependencies: npm install ws
    2) Run: node server.js

  Clients connect and are paired into 1v1 matches.
  The server relays game actions between paired clients.
*/

const WebSocket = require("ws");
const PORT = process.env.PORT || 8080;

const wss = new WebSocket.Server({ port: PORT });
console.log(`WebSocket server listening on ws://localhost:${PORT}`);

const waitingQueue = [];
const rooms = new Map();
let matchCounter = 1;

wss.on("connection", (ws) => {
  ws.id = Math.random().toString(36).slice(2);
  ws.isAlive = true;

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (data) => {
    try {
      const msg = JSON.parse(data);
      if (msg.type === "join") {
        ws.name = typeof msg.name === "string" ? msg.name.slice(0, 16) : "Player";
        enqueuePlayer(ws);
      } else if (msg.type === "createRoom") {
        ws.name = typeof msg.name === "string" ? msg.name.slice(0, 16) : "Player";
        const maxPlayers = Number(msg.maxPlayers) || 2;
        createRoom(ws, Math.max(2, Math.min(maxPlayers, 6)));
      } else if (msg.type === "joinRoom") {
        ws.name = typeof msg.name === "string" ? msg.name.slice(0, 16) : "Player";
        joinRoom(ws, msg.roomCode);
      } else if (msg.type === "cancel") {
        cancelMatch(ws);
      } else {
        handleMessage(ws, msg);
      }
    } catch (err) {
      console.warn("Invalid message", err);
    }
  });

  ws.on("close", () => {
    removeFromQueue(ws);
    cancelMatch(ws);

    if (ws.match) {
      ws.match.players.forEach((player) => {
        if (player !== ws && player.readyState === WebSocket.OPEN) {
          player.send(JSON.stringify({ type: "opponentDisconnected" }));
        }
      });
    }
  });
});

function enqueuePlayer(ws) {
  if (!waitingQueue.includes(ws)) {
    waitingQueue.push(ws);
  }

  // Try to match when we have 2+ waiting players.
  while (waitingQueue.length >= 2) {
    const p1 = waitingQueue.shift();
    const p2 = waitingQueue.shift();
    createMatch([p1, p2]);
  }

  if (waitingQueue.includes(ws)) {
    ws.send(JSON.stringify({ type: "waiting" }));
  }
}

function generateRoomCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 6 })
      .map(() => chars[Math.floor(Math.random() * chars.length)])
      .join("");
  } while (rooms.has(code));
  return code;
}

function createRoom(ws, maxPlayers = 2) {
  const code = generateRoomCode();
  const room = {
    code,
    players: [ws],
    maxPlayers,
    ready: [false],
  };

  rooms.set(code, room);
  ws.roomCode = code;
  ws.send(JSON.stringify({ type: "matchCreated", roomCode: code, maxPlayers }));
}

function joinRoom(ws, roomCode) {
  const code = String(roomCode || "").trim().toUpperCase();
  const room = rooms.get(code);

  if (!room) {
    ws.send(JSON.stringify({ type: "error", message: "Room not found." }));
    return;
  }

  if (room.players.length >= room.maxPlayers) {
    ws.send(JSON.stringify({ type: "error", message: "Room is full." }));
    return;
  }

  room.players.push(ws);
  room.ready.push(false);
  ws.roomCode = code;

  // Broadcast updated room state to everyone in the room
  room.players.forEach((player) => {
    if (player.readyState === WebSocket.OPEN) {
      player.send(
        JSON.stringify({
          type: "matchJoined",
          roomCode: code,
          players: room.players.map((p) => p.name || "Player"),
          maxPlayers: room.maxPlayers,
        })
      );
    }
  });
}

function cancelMatch(ws) {
  const code = ws.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  if (!room) return;

  rooms.delete(code);

  room.players.forEach((player) => {
    if (player.readyState === WebSocket.OPEN) {
      player.send(JSON.stringify({ type: "matchCanceled" }));
      player.roomCode = null;
    }
  });
}

function removeFromQueue(ws) {
  const idx = waitingQueue.indexOf(ws);
  if (idx !== -1) waitingQueue.splice(idx, 1);
}

function createMatch(players) {
  const matchId = `match-${matchCounter++}`;
  const initialDeck = shuffleDeck();
  const playerNames = players.map((p) => p.name || "Player");

  players.forEach((player, idx) => {
    player.roomCode = null;
    player.match = {
      id: matchId,
      players,
      ready: Array(players.length).fill(false),
      state: { deck: initialDeck, turn: 0 },
    };
    if (player.readyState === WebSocket.OPEN) {
      player.send(
        JSON.stringify({
          type: "matchStart",
          matchId,
          playerIndex: idx,
          playerNames,
          deck: initialDeck,
        })
      );
    }
  });
}

function handleMessage(ws, msg) {
  // Public lobby: list currently joinable rooms
  if (msg.type === "listRooms") {
    const roomList = Array.from(rooms.values())
        .filter((room) => room.players.length < room.maxPlayers)
        .map((room) => ({
          code: room.code,
          creator: room.players[0]?.name || "Player",
          currentPlayers: room.players.length,
          maxPlayers: room.maxPlayers,
    return;
  }

  // If this client is in a room (pre-match) handle ready/cancel there.
  if (ws.roomCode) {
    const room = rooms.get(ws.roomCode);
    if (room) {
      switch (msg.type) {
        case "ready": {
          const idx = room.players.indexOf(ws);
          if (idx !== -1) {
            room.ready[idx] = true;
          }

          const readyStates = room.players.map((_, i) => room.ready[i] === true);
          room.players.forEach((player) => {
            if (player.readyState === WebSocket.OPEN) {
              player.send(
                JSON.stringify({
                  type: "readyState",
                  readyStates,
                  playerNames: room.players.map((p) => p.name || "Player"),
                })
              );
            }
          });

          // When room is full and everyone is ready, start the match
          if (
            room.players.length === room.maxPlayers &&
            room.ready.every(Boolean)
          ) {
            createMatch(room.players);
            rooms.delete(ws.roomCode);
          }
          return;
        }
        case "cancel":
          cancelMatch(ws);
          return;
        default:
          break;
      }
    }
  }

  if (!ws.match) return;

  // Relay actions to all other players in the match.
  const broadcastToOthers = (message) => {
    ws.match.players.forEach((player) => {
      if (player !== ws && player.readyState === WebSocket.OPEN) {
        player.send(JSON.stringify(message));
      }
    });
  };

  switch (msg.type) {
    case "ready":
      if (typeof msg.playerIndex === "number") {
        ws.match.ready[msg.playerIndex] = true;
      } else {
        const idx = ws.match.players.indexOf(ws);
        if (idx !== -1) {
          ws.match.ready[idx] = true;
        }
      }

      const readyStates = ws.match.players.map((_, i) => ws.match.ready[i] === true);
      broadcastToOthers({ type: "readyState", readyStates });

      if (ws.match.ready.every(Boolean)) {
        ws.match.players.forEach((player) => {
          if (player.readyState === WebSocket.OPEN) {
            player.send(JSON.stringify({ type: "matchReady" }));
          }
        });
      }
      break;

    case "flip":
    case "matchResult":
    case "endLevel":
    case "chat":
    case "state":
      broadcastToOthers(msg);
      break;
    default:
      // ignore unknown types
      break;
  }
}

function shuffleDeck() {
  const basePhrases = [
    "space",
    "planet",
    "rocket",
    "galaxy",
    "comet",
    "asteroid",
    "nebula",
    "meteor",
    "satellite",
    "orbit",
    "telescope",
    "cosmos",
    "star",
    "gravity",
    "eclipse",
    "astronaut",
    "launch",
    "lunar",
    "solar",
    "horizon",
  ];

  const pairs = 6; // default pairs for online match
  const selected = shuffle(basePhrases).slice(0, pairs);
  const deck = shuffle([...selected, ...selected]);
  return deck;
}

function shuffle(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Heartbeat to close dead connections.
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);
